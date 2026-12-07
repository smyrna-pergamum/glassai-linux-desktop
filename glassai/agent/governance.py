"""The governance engine: policy + approval + audit around every tool call.

This is the layer that owns a tool call's entire lifecycle::

    request -> validate -> policy decision -> human approval -> execute -> audit

It is transport-independent on purpose.  The desktop shell calls it in-process,
the MCP server exposes it over stdio (``python -m glassai.agent mcp``), and the
CLI drives it directly.  Whatever the caller, the same rules and the same audit
trail apply.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass

from . import tools as tool_module
from .approval import (
    ALLOW_SESSION,
    ApprovalRequest,
    ApprovalResult,
    AutoApprover,
)
from .audit import AuditLog
from .policy import Policy

# Tools whose effects cannot be undone are never remembered for the session.
NEVER_REMEMBER = {"delete_path", "power_action", "package_install", "service_control"}


@dataclass
class ToolResult:
    tool: str
    ok: bool
    output: str
    risk: str = "read"
    denied: bool = False
    dry_run: bool = False
    duration: float = 0.0
    reason: str = ""

    def as_text(self) -> str:
        prefix = "✗" if (self.denied or not self.ok) else "✓"
        return f"{prefix} {self.tool}: {self.output}"

    def as_dict(self) -> dict:
        return {
            "tool": self.tool,
            "ok": self.ok,
            "output": self.output,
            "risk": self.risk,
            "denied": self.denied,
            "dry_run": self.dry_run,
            "duration": round(self.duration, 3),
            "reason": self.reason,
        }


def summarize(tool_name: str, arguments: dict) -> str:
    """One line a human can approve."""
    arguments = arguments or {}
    if tool_name == "run_command":
        return f"Komut çalıştır: {arguments.get('command', '')[:200]}"
    if tool_name in ("write_file",):
        content = str(arguments.get("content") or "")
        return f"Dosyaya yaz: {arguments.get('path')} ({len(content)} karakter)"
    if tool_name in ("delete_path", "make_directory", "list_directory", "read_file"):
        return f"{tool_name}: {arguments.get('path', '')}"
    if tool_name in ("copy_path", "move_path"):
        return f"{arguments.get('source')} → {arguments.get('destination')}"
    if tool_name in ("type_text",):
        return f"Klavyeden yaz: {str(arguments.get('text', ''))[:120]!r}"
    if tool_name in ("key_press",):
        return f"Tuş gönder: {arguments.get('keys')}"
    if tool_name in ("mouse_move",):
        return f"Fareyi taşı: {arguments.get('x')},{arguments.get('y')}"
    if tool_name in ("mouse_click",):
        return f"Fare tıkla: düğme {arguments.get('button', 1)}"
    if tool_name in ("service_control",):
        return f"Servis {arguments.get('action')}: {arguments.get('unit')}"
    if tool_name in ("package_install",):
        return f"Paket kur: {arguments.get('package')}"
    if tool_name in ("power_action",):
        return f"Güç eylemi: {arguments.get('action')}"
    if tool_name in ("open_path", "focus_window", "notify", "set_clipboard", "ping_host"):
        value = arguments.get("path") or arguments.get("window") or arguments.get("message") or arguments.get("host") or ""
        return f"{tool_name}: {str(value)[:160]}"
    return f"{tool_name}({', '.join(f'{k}={v!r}' for k, v in list(arguments.items())[:3])})"


class GovernanceEngine:
    def __init__(
        self,
        policy: Policy | None = None,
        approver=None,
        audit: AuditLog | None = None,
        dry_run: bool = False,
        tools: dict | None = None,
        on_event=None,
    ) -> None:
        self.policy = policy or Policy()
        self.approver = approver or AutoApprover("deny", "onay mekanizması yok")
        self.audit = audit if audit is not None else AuditLog()
        self.dry_run = bool(dry_run or self.policy.dry_run)
        self.tools = tools or tool_module.registry()
        self.on_event = on_event
        self.session_allowed: set[str] = set()
        self.counters = {"calls": 0, "allowed": 0, "denied": 0, "approved": 0, "failed": 0}

    # -- discovery ---------------------------------------------------------
    def tool_definitions(self) -> list[dict]:
        return [tool.schema() for tool in self.tools.values()]

    def catalog(self) -> str:
        return tool_module.catalog_text()

    def describe(self) -> str:
        return self.policy.describe()

    # -- main entry point --------------------------------------------------
    def call(self, name: str, arguments: dict | None = None) -> ToolResult:
        arguments = arguments if isinstance(arguments, dict) else {}
        self.counters["calls"] += 1

        tool = self.tools.get(name)
        if tool is None:
            self.counters["denied"] += 1
            self.audit.record("denied", tool=name, reason="bilinmeyen araç", arguments=arguments)
            return ToolResult(name, False, f"bilinmeyen araç: {name}", denied=True)

        decision = self.policy.evaluate(tool, arguments)
        if decision.denied:
            self.counters["denied"] += 1
            self.audit.record(
                "denied", tool=name, risk=decision.risk,
                reason=decision.reason, arguments=arguments,
            )
            self._emit("denied", {"tool": name, "reason": decision.reason})
            return ToolResult(
                name, False, f"politika reddetti: {decision.reason}",
                risk=decision.risk, denied=True, reason=decision.reason,
            )

        approved = not decision.requires_approval or name in self.session_allowed
        if decision.requires_approval and name not in self.session_allowed:
            request = ApprovalRequest(
                tool=name,
                risk=decision.risk,
                summary=summarize(name, arguments),
                arguments=arguments,
                details=decision.reason,
            )
            self._emit("approval", {"tool": name, "risk": decision.risk, "summary": request.summary})
            result = self._ask(request)
            if not result.allowed:
                self.counters["denied"] += 1
                self.audit.record(
                    "denied", tool=name, risk=decision.risk,
                    reason=result.reason or "onay reddedildi", arguments=arguments,
                )
                self._emit("denied", {"tool": name, "reason": result.reason})
                return ToolResult(
                    name, False, f"onaylanmadı: {result.reason or 'kullanıcı reddetti'}",
                    risk=decision.risk, denied=True, reason=result.reason,
                )
            approved = True
            self.counters["approved"] += 1
            if result.decision == ALLOW_SESSION and name not in NEVER_REMEMBER:
                self.session_allowed.add(name)

        if not approved:
            self.counters["denied"] += 1
            return ToolResult(name, False, "onaylanmadı", risk=decision.risk, denied=True)

        if self.dry_run and decision.risk != "read":
            self.counters["allowed"] += 1
            self.audit.record(
                "dry_run", tool=name, risk=decision.risk, arguments=arguments,
                summary=summarize(name, arguments),
            )
            self._emit("dry_run", {"tool": name, "summary": summarize(name, arguments)})
            return ToolResult(
                name, True,
                f"[dry-run] {summarize(name, arguments)}",
                risk=decision.risk, dry_run=True,
            )

        started = time.time()
        self._emit("running", {"tool": name, "risk": decision.risk, "summary": summarize(name, arguments)})
        try:
            output = tool.handler(arguments, self._context())
            output = "" if output is None else str(output)
            ok = True
        except Exception as err:  # a broken tool must never kill the agent loop
            output = f"araç hatası: {type(err).__name__}: {err}"
            ok = False
        duration = time.time() - started

        self.counters["allowed"] += 1
        if not ok:
            self.counters["failed"] += 1
        self.audit.record(
            "tool_result",
            tool=name,
            risk=decision.risk,
            ok=ok,
            duration=round(duration, 3),
            arguments=arguments,
            output=output[:600],
        )
        self._emit("result", {"tool": name, "ok": ok, "output": output[:400], "risk": decision.risk})
        return ToolResult(
            name, ok, output, risk=decision.risk, duration=duration,
        )

    # -- helpers -----------------------------------------------------------
    def _ask(self, request: ApprovalRequest) -> ApprovalResult:
        try:
            result = self.approver(request)
        except Exception as err:
            return ApprovalResult("deny", f"onay mekanizması hata verdi: {err}")
        if isinstance(result, ApprovalResult):
            return result
        if isinstance(result, bool):
            return ApprovalResult("allow_once" if result else "deny")
        if isinstance(result, str):
            return ApprovalResult(result)
        return ApprovalResult("deny", "geçersiz onay yanıtı")

    def _context(self) -> tool_module.ToolContext:
        return tool_module.ToolContext(
            timeout=120,
            dry_run=self.dry_run,
            audit=self.audit,
        )

    def _emit(self, kind: str, payload: dict) -> None:
        if self.on_event:
            try:
                self.on_event(kind, payload)
            except Exception:
                pass


def call_json(engine: GovernanceEngine, name: str, arguments_json: str | dict) -> dict:
    """MCP-friendly wrapper: accept a JSON string, always return a dict."""
    if isinstance(arguments_json, str):
        try:
            arguments = json.loads(arguments_json or "{}")
        except ValueError:
            return {"ok": False, "error": f"geçersiz JSON: {arguments_json[:120]}", "tool": name}
    else:
        arguments = arguments_json or {}
    if not isinstance(arguments, dict):
        return {"ok": False, "error": "argümanlar nesne olmalı", "tool": name}
    result = engine.call(name, arguments)
    return result.as_dict()
