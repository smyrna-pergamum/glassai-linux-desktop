"""JSON-lines bridge between the Electron shell and the governed agent stack.

The desktop UI is written in HTML/CSS (Electron) but the agent — policy,
approvals, audit, the Linux toolset and the orchestrator — stays in Python.
The shell starts ``python3 -m glassai.agent.bridge`` once and talks to it over
stdin/stdout, one JSON object per line.

Requests (stdin)::

    {"type": "info"}
    {"type": "run", "goal": "...", "mode": "planner"|"runtime", "dry_run": false}
    {"type": "approval", "id": "<request id>", "decision": "allow_once"|"allow_session"|"deny"}
    {"type": "cancel"}
    {"type": "audit", "lines": 20}

Messages (stdout)::

    {"type": "ready", "version": "..."}
    {"type": "info", "policy": "...", "mode": "...", "runtime": "..."}
    {"type": "event", "kind": "plan"|"observation"|..., "payload": ...}
    {"type": "approval_request", "id": "...", "tool": "...", "risk": "...", "summary": "...", "details": "...", "arguments": {...}}
    {"type": "done", "ok": true, "text": "..."}
    {"type": "audit", "text": "...", "path": "..."}
    {"type": "error", "text": "..."}

Every approval request blocks the worker until the UI answers (5 minute
timeout → deny), so the human stays in the loop exactly as in the CLI.
"""

from __future__ import annotations

import itertools
import json
import sys
import threading

from .. import __version__
from ..config import agent_settings, load_settings
from . import build_governance, build_orchestrator, build_policy
from .approval import DENY, ApprovalResult, CallbackApprover
from .audit import AuditLog
from .runtime import OpenCodeRuntime, build_runtime, runtime_status

_write_lock = threading.Lock()


def send(message: dict) -> None:
    line = json.dumps(message, ensure_ascii=False, default=str)
    with _write_lock:
        sys.stdout.write(line + "\n")
        sys.stdout.flush()


class Bridge:
    def __init__(self) -> None:
        self._ids = itertools.count(1)
        self._pending: dict[str, tuple[threading.Event, dict]] = {}
        self._lock = threading.Lock()
        self.orchestrator = None
        self.worker: threading.Thread | None = None

    # -- approvals ---------------------------------------------------------
    def approve(self, request) -> ApprovalResult:
        request_id = str(next(self._ids))
        event = threading.Event()
        box: dict = {}
        with self._lock:
            self._pending[request_id] = (event, box)
        send({
            "type": "approval_request",
            "id": request_id,
            "tool": request.tool,
            "risk": request.risk,
            "summary": request.summary,
            "details": request.details,
            "arguments": request.arguments,
        })
        answered = event.wait(300)
        with self._lock:
            self._pending.pop(request_id, None)
        if not answered:
            return ApprovalResult(DENY, "onay zaman aşımı (5 dakika)")
        return ApprovalResult(box.get("decision", DENY), "masaüstü onayı")

    def answer(self, request_id: str, decision: str) -> None:
        with self._lock:
            pending = self._pending.get(str(request_id))
        if pending:
            event, box = pending
            box["decision"] = decision
            event.set()

    def deny_all(self) -> None:
        with self._lock:
            items = list(self._pending.values())
        for event, box in items:
            box["decision"] = DENY
            event.set()

    # -- commands ----------------------------------------------------------
    def info(self) -> None:
        settings = load_settings()
        policy = build_policy(settings)
        send({
            "type": "info",
            "mode": policy.mode,
            "policy": policy.describe(),
            "runtime": runtime_status(settings),
            "version": __version__,
        })

    def audit(self, lines: int = 20) -> None:
        agent = agent_settings(load_settings())
        log = AuditLog(enabled=bool(agent.get("audit", True)))
        send({"type": "audit", "text": log.tail_text(int(lines or 20)), "path": log.path})

    def run(self, goal: str, mode: str = "planner", dry_run: bool = False) -> None:
        if self.worker and self.worker.is_alive():
            send({"type": "error", "text": "Ajan zaten çalışıyor."})
            return
        goal = (goal or "").strip()
        if not goal:
            send({"type": "error", "text": "Önce bir hedef yazın."})
            return
        self.worker = threading.Thread(
            target=self._worker, args=(goal, mode, bool(dry_run)), daemon=True
        )
        self.worker.start()

    def cancel(self) -> None:
        self.deny_all()
        if self.orchestrator is not None:
            self.orchestrator.cancel()

    def _emit(self, kind: str, payload) -> None:
        send({"type": "event", "kind": kind, "payload": payload})

    def _worker(self, goal: str, mode: str, dry_run: bool) -> None:
        settings = load_settings()
        try:
            if mode == "runtime":
                runtime = build_runtime(settings)
                if runtime is None:
                    agent = agent_settings(settings)
                    runtime = OpenCodeRuntime(
                        command=agent["runtime"].get("command", "opencode"),
                        args=agent["runtime"].get("args", "run"),
                    )
                if not runtime.available():
                    send({"type": "done", "ok": False, "text": runtime_status(settings)})
                    return
                result = runtime.run(goal, on_event=lambda kind, text: self._emit(kind, text))
                send({"type": "done", "ok": result.ok, "text": result.as_text()})
                return

            governance = build_governance(
                settings, approver=CallbackApprover(self.approve), dry_run=dry_run
            )
            self.orchestrator = build_orchestrator(settings, governance, on_event=self._emit)
            result = self.orchestrator.run(goal)
            send({"type": "done", "ok": result.ok, "text": result.as_text()})
        except Exception as err:  # keep the bridge alive
            send({"type": "done", "ok": False, "text": f"Ajan hatası: {err}"})
        finally:
            self.orchestrator = None


def main() -> int:
    bridge = Bridge()
    send({"type": "ready", "version": __version__})
    for raw in sys.stdin:
        raw = raw.strip()
        if not raw:
            continue
        try:
            message = json.loads(raw)
        except ValueError:
            send({"type": "error", "text": "Geçersiz JSON"})
            continue
        kind = message.get("type")
        try:
            if kind == "info":
                bridge.info()
            elif kind == "run":
                bridge.run(message.get("goal", ""), message.get("mode", "planner"), message.get("dry_run", False))
            elif kind == "approval":
                bridge.answer(message.get("id"), message.get("decision", DENY))
            elif kind == "cancel":
                bridge.cancel()
            elif kind == "audit":
                bridge.audit(message.get("lines", 20))
            else:
                send({"type": "error", "text": f"Bilinmeyen istek: {kind}"})
        except Exception as err:
            send({"type": "error", "text": str(err)})
    bridge.cancel()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
