"""Risk policy for every OS-level agent action.

The policy is intentionally boring and explicit: each tool declares a base
risk, the policy can escalate it (``sudo``, ``shutdown``, writing outside the
sandbox), and the resulting :class:`Decision` tells the governance engine
whether to run it, ask a human, or refuse.

Risk levels, lowest to highest::

    read < write < execute < system < destructive
"""

from __future__ import annotations

import fnmatch
import os
import re
from dataclasses import dataclass, field

READ = "read"
WRITE = "write"
EXECUTE = "execute"
SYSTEM = "system"
DESTRUCTIVE = "destructive"

RISK_ORDER = [READ, WRITE, EXECUTE, SYSTEM, DESTRUCTIVE]
RISK_RANK = {risk: index for index, risk in enumerate(RISK_ORDER)}

# Tools whose arguments name filesystem paths.
PATH_ARGS = {
    "path",
    "source",
    "destination",
    "cwd",
    "target",
    "directory",
}

# Never readable, even inside an allowed root.
SENSITIVE_PATTERNS = [
    "/etc/shadow",
    "/etc/shadow-",
    "/etc/gshadow",
    "/etc/sudoers",
    "~/.ssh/id_*",
    "~/.ssh/*_key",
    "~/.gnupg/**",
    "**/glassai-desktop/settings.json",
    "**/.netrc",
    "**/.aws/credentials",
]

# Commands that automatically need a human, and how dangerous they are.
COMMAND_ESCALATIONS = [
    (re.compile(r"(^|[\s;&|])sudo(\s|$)"), SYSTEM, "sudo yükseltmesi"),
    (re.compile(r"\b(su|doas)\s+-?\s*(root)?\s*$"), SYSTEM, "root kabuğu"),
    (re.compile(r"\b(shutdown|reboot|poweroff|halt)\b"), SYSTEM, "makineyi kapatma/yeniden başlatma"),
    (re.compile(r"\bsystemctl\s+(poweroff|reboot|halt|suspend|hibernate)\b"), SYSTEM, "oturum gücü"),
    (re.compile(r"\b(mkfs|mkswap|fdisk|parted|wipefs)\b"), DESTRUCTIVE, "disk bölümleme"),
    (re.compile(r"\bdd\b[^\n]*\bof=/dev/"), DESTRUCTIVE, "aygıta doğrudan yazma"),
    (re.compile(r">\s*/dev/(sd|nvme|vd)"), DESTRUCTIVE, "aygıta yönlendirme"),
    (re.compile(r"\brm\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)+(/|/\*|~|~/\*)(\s|$)"), DESTRUCTIVE, "kök dizini silme"),
    (re.compile(r":\s*\(\s*\)\s*\{.*\};?\s*:"), DESTRUCTIVE, "fork bomb"),
    (re.compile(r"\bchmod\s+(-R\s+)?777\s+/(\s|$)"), DESTRUCTIVE, "kök izinlerini değiştirme"),
    (re.compile(r"\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba)?sh\b"), DESTRUCTIVE, "uzaktan betik çalıştırma"),
    (re.compile(r"\bgit\s+push\b[^\n]*--force"), EXECUTE, "force push"),
    (re.compile(r"\bkill\s+-9\s+1\b"), DESTRUCTIVE, "init sürecini öldürme"),
]

SHELL_TOOLS = {"run_command", "run_script", "terminal"}
NETWORK_TOOLS = {"http_get", "ping_host", "network_status", "package_install"}


@dataclass
class Decision:
    allowed: bool
    risk: str
    requires_approval: bool = False
    reason: str = ""
    matched: list[str] = field(default_factory=list)

    @property
    def denied(self) -> bool:
        return not self.allowed and not self.requires_approval


def _expand(path: str) -> str:
    return os.path.expanduser(os.path.expandvars(str(path)))


def _real(path: str) -> str:
    return os.path.realpath(_expand(path))


def _within(path: str, root: str) -> bool:
    path = _real(path)
    root = _real(root)
    if root == "/":
        return path.startswith("/")
    if path == root:
        return True
    prefix = root.rstrip("\\/") + os.sep
    return path.startswith(prefix)


class Policy:
    """Holds the sandbox and answers ``evaluate`` for a tool call."""

    def __init__(
        self,
        mode: str = "ask",
        allowed_roots: list[str] | None = None,
        allow_network: bool = True,
        dry_run: bool = False,
        confirm_risks: list[str] | None = None,
        extra_allowed_roots: list[str] | None = None,
    ) -> None:
        self.mode = mode if mode in ("auto", "ask", "strict") else "ask"
        roots = allowed_roots if allowed_roots is not None else ["~", "/tmp", "/var/tmp"]
        self.allowed_roots = [str(root) for root in roots]
        if extra_allowed_roots:
            self.allowed_roots.extend(str(root) for root in extra_allowed_roots)
        self.allow_network = bool(allow_network)
        self.dry_run = bool(dry_run)
        self.confirm_risks = set(confirm_risks or [WRITE, EXECUTE, SYSTEM, DESTRUCTIVE])

    # -- helpers -----------------------------------------------------------
    @property
    def auto_threshold(self) -> int:
        """Highest risk that runs without asking for the current mode."""
        if self.mode == "strict":
            return -1
        if self.mode == "auto":
            return RISK_RANK[WRITE]
        return RISK_RANK[READ]

    def is_sensitive(self, path: str) -> bool:
        expanded = _expand(path)
        home = os.environ.get("HOME") or os.path.expanduser("~")
        candidates = {expanded, _real(path)}
        for pattern in SENSITIVE_PATTERNS:
            expanded_pattern = pattern.replace("~", home, 1)
            for candidate in candidates:
                if fnmatch.fnmatch(candidate, expanded_pattern):
                    return True
                if pattern.startswith("/") and candidate == expanded_pattern:
                    return True
        return False

    def path_allowed(self, path: str) -> tuple[bool, str]:
        if not path:
            return True, ""
        if self.is_sensitive(path):
            return False, f"hassas dosya: {path}"
        if any(str(root).strip() == "/" for root in self.allowed_roots):
            return True, ""
        for root in self.allowed_roots:
            if _within(path, root):
                return True, ""
        return False, (
            f"'{path}' izin verilen dizinlerin dışında "
            f"({', '.join(self.allowed_roots) or 'yok'})"
        )

    # -- command scan ------------------------------------------------------
    def scan_command(self, command: str) -> tuple[str, list[str]]:
        """Return the escalated risk of a shell command plus the reasons."""
        risk = EXECUTE
        reasons: list[str] = []
        text = command or ""
        for pattern, level, reason in COMMAND_ESCALATIONS:
            if pattern.search(text):
                if RISK_RANK[level] >= RISK_RANK[risk]:
                    risk = level
                reasons.append(reason)
        return risk, reasons

    # -- main entry point --------------------------------------------------
    def evaluate(self, tool, arguments: dict | None = None) -> Decision:
        arguments = arguments or {}
        risk = getattr(tool, "risk", READ)
        reasons: list[str] = []
        matched: list[str] = []

        # 1. Network switch
        if not self.allow_network and getattr(tool, "network", False):
            return Decision(False, risk, False, "Ağ erişimi ayarlarda kapalı.", [])

        # 2. Path sandbox (writes and deletes)
        if risk != READ or getattr(tool, "checks_paths", False):
            for arg_name in getattr(tool, "path_args", ()):
                value = arguments.get(arg_name)
                if not value:
                    continue
                paths = value if isinstance(value, (list, tuple)) else [value]
                for item in paths:
                    ok, reason = self.path_allowed(str(item))
                    if not ok:
                        if risk == READ:
                            return Decision(False, risk, False, reason, matched)
                        return Decision(
                            False, risk, False, reason + " — ayarlardaki allowed_roots ile izin verin.",
                            matched,
                        )

        # 3. Shell commands escalate on their content
        if getattr(tool, "name", "") in SHELL_TOOLS:
            command = str(arguments.get("command") or arguments.get("script") or "")
            command_risk, command_reasons = self.scan_command(command)
            if RISK_RANK[command_risk] > RISK_RANK[risk]:
                risk = command_risk
            reasons.extend(command_reasons)
            if command_reasons:
                matched.extend(command_reasons)

        # 4. Read-only guard for sensitive files
        if risk == READ:
            for arg_name in getattr(tool, "path_args", ()):
                value = arguments.get(arg_name)
                if value and self.is_sensitive(str(value)):
                    return Decision(False, risk, False, f"hassas dosya okunamaz: {value}", matched)

        # 5. Approval threshold
        above_threshold = RISK_RANK[risk] > self.auto_threshold
        forced = risk in self.confirm_risks and self.mode != "auto"
        if self.mode == "auto" and risk in (SYSTEM, DESTRUCTIVE):
            forced = True
        needs_approval = above_threshold or forced

        reason = "; ".join(reasons)
        if needs_approval and not reason:
            reason = f"{risk} düzeyinde işlem onay gerektiriyor"
        return Decision(True, risk, needs_approval, reason, matched)

    def describe(self) -> str:
        roots = ", ".join(self.allowed_roots) or "(yok)"
        return (
            f"mod={self.mode} · yazma izni={roots} · ağ="
            f"{'açık' if self.allow_network else 'kapalı'}"
            f"{' · dry-run' if self.dry_run else ''}"
        )
