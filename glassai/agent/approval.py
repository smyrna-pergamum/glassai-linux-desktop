"""Approval prompts used by the governance engine.

Three implementations:

* ``AutoApprover``    — no human, follows the policy (used by the MCP server).
* ``PromptApprover``  — asks on the controlling terminal (CLI use).
* ``CallbackApprover``— hands the request to any callable, e.g. the desktop
  shell's modal dialog.

An approver returns ``ApprovalResult`` with one of ``allow_once``,
``allow_session`` or ``deny``.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field

ALLOW_ONCE = "allow_once"
ALLOW_SESSION = "allow_session"
DENY = "deny"


@dataclass
class ApprovalRequest:
    tool: str
    risk: str
    summary: str
    arguments: dict = field(default_factory=dict)
    details: str = ""


@dataclass
class ApprovalResult:
    decision: str = DENY
    reason: str = ""

    @property
    def allowed(self) -> bool:
        return self.decision in (ALLOW_ONCE, ALLOW_SESSION)


class AutoApprover:
    """Policy-only approver: used where no human can answer (MCP, CI)."""

    def __init__(self, mode: str = "deny", reason: str = "") -> None:
        self.mode = mode
        self.reason = reason

    def __call__(self, request: ApprovalRequest) -> ApprovalResult:
        decision = ALLOW_ONCE if self.mode == "allow" else DENY
        return ApprovalResult(decision, self.reason)


class PromptApprover:
    """Interactive terminal approval (``glassai-agent run``)."""

    def __init__(self, input_stream=None, output_stream=None) -> None:
        import sys

        self.input = input_stream or sys.stdin
        self.output = output_stream or sys.stderr

    def __call__(self, request: ApprovalRequest) -> ApprovalResult:
        print("", file=self.output)
        print("── Onay gerekiyor ─────────────────────────────", file=self.output)
        print(f"  Araç : {request.tool}  ({request.risk})", file=self.output)
        print(f"  İşlem: {request.summary}", file=self.output)
        if request.arguments:
            preview = json.dumps(request.arguments, ensure_ascii=False, indent=2)
            print(f"  Girdi: {preview[:1200]}", file=self.output)
        try:
            answer = input(
                "Onaylıyor musunuz? [e]vet / [s]adece bu oturum / [h]ayır: "
            ).strip().lower()
        except (EOFError, KeyboardInterrupt):
            return ApprovalResult(DENY, "onay alınamadı")
        if answer in ("e", "evet", "y", "yes"):
            return ApprovalResult(ALLOW_ONCE, "kullanıcı onayladı")
        if answer in ("s", "session", "oturum"):
            return ApprovalResult(ALLOW_SESSION, "kullanıcı oturum boyunca onayladı")
        return ApprovalResult(DENY, "kullanıcı reddetti")


class CallbackApprover:
    """Delegate to a callable, typically a GUI dialog on the GTK main loop."""

    def __init__(self, callback) -> None:
        self.callback = callback

    def __call__(self, request: ApprovalRequest) -> ApprovalResult:
        result = self.callback(request)
        if isinstance(result, ApprovalResult):
            return result
        if isinstance(result, bool):
            return ApprovalResult(ALLOW_ONCE if result else DENY)
        if isinstance(result, str):
            return ApprovalResult(result)
        return ApprovalResult(DENY, "geçersiz onay yanıtı")


class TTYApprover:
    """Ask on ``/dev/tty``.

    Used by the MCP server: stdin/stdout are the JSON-RPC channel, so the
    prompt must go to the controlling terminal instead.
    """

    def __init__(self, tty_path: str = "/dev/tty") -> None:
        self.tty_path = tty_path

    def available(self) -> bool:
        try:
            import os

            return os.path.exists(self.tty_path) and os.access(self.tty_path, os.R_OK)
        except OSError:
            return False

    def __call__(self, request: ApprovalRequest) -> ApprovalResult:
        try:
            handle = open(self.tty_path, "r+", encoding="utf-8", buffering=1)
        except OSError as err:
            return ApprovalResult(DENY, f"terminal açılamadı: {err}")
        with handle:
            handle.write("\n── GlassAI onay gerekiyor ─────────────────────\n")
            handle.write(f"  Araç : {request.tool}  ({request.risk})\n")
            handle.write(f"  İşlem: {request.summary}\n")
            if request.details:
                handle.write(f"  Neden: {request.details}\n")
            if request.arguments:
                preview = json.dumps(request.arguments, ensure_ascii=False, indent=2)
                handle.write(f"  Girdi: {preview[:1200]}\n")
            handle.write("Onaylıyor musunuz? [e]vet / [s]adece bu oturum / [h]ayır: ")
            handle.flush()
            try:
                answer = handle.readline().strip().lower()
            except KeyboardInterrupt:
                return ApprovalResult(DENY, "kullanıcı iptal etti")
        if answer in ("e", "evet", "y", "yes"):
            return ApprovalResult(ALLOW_ONCE, "terminalde onaylandı")
        if answer in ("s", "session", "oturum"):
            return ApprovalResult(ALLOW_SESSION, "oturum boyunca onaylandı")
        return ApprovalResult(DENY, "kullanıcı reddetti")


def build_approver(kind: str = "deny", callback=None):
    """Factory for the approver named in settings and environment variables."""
    kind = (kind or "deny").lower()
    if kind in ("allow", "auto", "unattended"):
        return AutoApprover("allow")
    if kind in ("tty", "terminal", "ask"):
        approver = TTYApprover()
        if approver.available():
            return approver
        return AutoApprover(
            "deny",
            "terminal onayı yok; GLASSAI_AGENT_APPROVER=allow ile onayı kapatabilirsiniz",
        )
    if kind == "callback" and callback is not None:
        return CallbackApprover(callback)
    return AutoApprover(
        "deny",
        "bu oturumda insan onayı yok (GLASSAI_AGENT_APPROVER=allow|tty)",
    )
