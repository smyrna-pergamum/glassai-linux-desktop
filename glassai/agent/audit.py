"""Append-only audit log for every agent action.

Records land in ``~/.local/state/glassai/audit.jsonl`` as one JSON object per
line, so they can be tailed, grepped or shipped to a SIEM.  Secrets in
arguments are redacted before they are written.
"""

from __future__ import annotations

import json
import os
import time

STATE_DIR = os.environ.get("GLASSAI_STATE_DIR") or os.path.expanduser(
    "~/.local/state/glassai"
)
AUDIT_FILE = os.path.join(STATE_DIR, "audit.jsonl")
SCREENSHOT_DIR = os.path.join(STATE_DIR, "screenshots")

_SECRET_KEYS = {
    "api_key",
    "apikey",
    "token",
    "password",
    "secret",
    "authorization",
    "key",
}


def _redact(value):
    if isinstance(value, dict):
        return {
            key: ("***" if str(key).lower() in _SECRET_KEYS else _redact(item))
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [_redact(item) for item in value]
    return value


def _trim(value, limit=2000):
    text = json.dumps(value, ensure_ascii=False, default=str)
    return text if len(text) <= limit else text[:limit] + "…"


class AuditLog:
    def __init__(self, path: str = AUDIT_FILE, enabled: bool = True) -> None:
        self.path = path
        self.enabled = enabled

    def record(self, event: str, **fields) -> None:
        if not self.enabled:
            return
        entry = {"ts": time.time(), "iso": time.strftime("%Y-%m-%dT%H:%M:%S"), "event": event}
        for key, value in fields.items():
            entry[key] = _redact(value) if isinstance(value, (dict, list)) else value
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            with open(self.path, "a", encoding="utf-8") as handle:
                handle.write(json.dumps(entry, ensure_ascii=False, default=str) + "\n")
            os.chmod(self.path, 0o600)
        except OSError:
            pass

    def tail(self, count: int = 20) -> list[dict]:
        try:
            with open(self.path, "r", encoding="utf-8") as handle:
                lines = handle.readlines()[-count:]
        except OSError:
            return []
        entries = []
        for line in lines:
            try:
                entries.append(json.loads(line))
            except ValueError:
                continue
        return entries

    def tail_text(self, count: int = 20) -> str:
        entries = self.tail(count)
        if not entries:
            return "(kayıt yok)"
        rows = []
        for entry in entries:
            rows.append(
                f"{entry.get('iso', '?')}  {entry.get('event', '?'):<10}  {_trim(entry, 400)}"
            )
        return "\n".join(rows)
