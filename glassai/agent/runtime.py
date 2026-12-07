"""Agent runtime layer: hand multi-file coding work to OpenCode.

The desktop shell is the front end, the orchestrator plans and governs actions,
and for larger coding sessions it delegates to an external agent runtime —
`opencode <https://opencode.ai>`_ by default::

    opencode run "<prompt>"

The runtime is optional and disabled by default (``agent.runtime.enabled``).
It runs as a child process with the user's own permissions, so its *internal*
tool calls are governed by that runtime, not by GlassAI's policy.  Keep it off
when you need every single action to pass through the governance engine.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import time
from dataclasses import dataclass

from ..config import agent_settings, split_args


@dataclass
class RuntimeResult:
    ok: bool
    output: str
    command: str = ""
    duration: float = 0.0
    error: str = ""

    def as_text(self) -> str:
        if self.ok:
            return self.output or "(çıktı yok)"
        return f"Runtime hatası: {self.error or self.output}"


class OpenCodeRuntime:
    """Runs ``opencode run`` and streams its output line by line."""

    label = "OpenCode"

    def __init__(
        self,
        command: str = "opencode",
        args: str = "run",
        timeout: float = 900,
        cwd: str | None = None,
        model: str = "",
    ) -> None:
        self.command = command or "opencode"
        self.args = split_args(args or "run")
        self.timeout = float(timeout or 900)
        self.cwd = cwd
        self.model = model

    def available(self) -> bool:
        return bool(self.command) and shutil.which(self.command) is not None

    def version(self) -> str:
        if not self.available():
            return ""
        try:
            proc = subprocess.run(
                [self.command, "--version"],
                capture_output=True,
                text=True,
                timeout=20,
                stdin=subprocess.DEVNULL,
            )
            return (proc.stdout or proc.stderr or "").strip().splitlines()[0]
        except (OSError, subprocess.TimeoutExpired):
            return ""

    def argv(self, prompt: str) -> list[str]:
        argv = [self.command, *self.args]
        if self.model:
            argv += ["--model", self.model]
        argv.append(prompt)
        return argv

    def run(self, prompt: str, on_event=None) -> RuntimeResult:
        on_event = on_event or (lambda *_args: None)
        if not self.available():
            return RuntimeResult(
                False, "", error=f"'{self.command}' bulunamadı. OpenCode kurun veya runtime'ı kapatın."
            )
        argv = self.argv(prompt)
        started = time.time()
        on_event("status", f"{self.label} çalışıyor…")
        try:
            proc = subprocess.Popen(
                argv,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                stdin=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                cwd=self.cwd or None,
                env={**os.environ, "NO_COLOR": "1"},
            )
        except OSError as err:
            return RuntimeResult(False, "", error=f"{self.label} başlatılamadı: {err}")

        chunks: list[str] = []
        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                text = line.rstrip()
                if not text:
                    continue
                chunks.append(text)
                on_event("output", text)
                if time.time() - started > self.timeout:
                    proc.kill()
                    raise subprocess.TimeoutExpired(argv, self.timeout)
            code = proc.wait(timeout=max(1, self.timeout - (time.time() - started)))
        except subprocess.TimeoutExpired:
            proc.kill()
            return RuntimeResult(
                False,
                "\n".join(chunks),
                command=" ".join(argv[:2]),
                duration=time.time() - started,
                error=f"{int(self.timeout)} saniye içinde bitmedi",
            )
        finally:
            if proc.poll() is None:
                proc.terminate()

        output = "\n".join(chunks)
        duration = time.time() - started
        if code != 0:
            return RuntimeResult(
                False,
                output,
                command=" ".join(argv[:2]),
                duration=duration,
                error=f"çıkış kodu {code}",
            )
        return RuntimeResult(True, output, command=" ".join(argv[:2]), duration=duration)


def build_runtime(settings: dict):
    """Return a configured runtime, or ``None`` when disabled/unavailable."""
    agent = agent_settings(settings)
    runtime = agent.get("runtime") or {}
    if not runtime.get("enabled"):
        return None
    candidate = OpenCodeRuntime(
        command=runtime.get("command", "opencode"),
        args=runtime.get("args", "run"),
        timeout=float(agent.get("command_timeout", 120) or 120) * 6,
        model=runtime.get("model", ""),
    )
    return candidate if candidate.available() else None


def runtime_status(settings: dict) -> str:
    agent = agent_settings(settings)
    runtime = agent.get("runtime") or {}
    candidate = OpenCodeRuntime(
        command=runtime.get("command", "opencode"),
        args=runtime.get("args", "run"),
    )
    if not runtime.get("enabled"):
        return "OpenCode runtime kapalı"
    if not candidate.available():
        return f"OpenCode bulunamadı ({candidate.command})"
    version = candidate.version()
    return f"OpenCode hazır{f' · {version}' if version else ''}"
