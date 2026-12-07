"""AI stack for GlassAI Desktop.

Engines
-------
``magnitude``  Magnitude's local inference server, OpenAI-compatible
               (default ``http://127.0.0.1:10100/inference/v1``).
``local``      Any local OpenAI-compatible server (Ollama, LM Studio, ...).
``api``        Any remote OpenAI-compatible endpoint + API key.
``claude``     Claude Code CLI in print mode (``claude -p``).
``codex``      OpenAI Codex CLI in exec mode (``codex exec``).

The three OpenAI-compatible engines can additionally use MCP tool servers
(``claude mcp serve``, ``codex mcp-server`` or any custom server) through an
OpenAI function-calling loop.

Everything here is plain Python without PyGObject so it can be unit tested on
any platform and reused from a CLI.
"""

from __future__ import annotations

import json
import os
import queue
import shutil
import subprocess
import threading
import urllib.error
import urllib.parse
import urllib.request

from .config import (
    enabled_mcp_servers,
    mcp_signature,
    provider_settings,
    split_args,
)
from .mcp import MCPError, MCPToolbox

DEFAULT_TIMEOUT = 180
MAX_TOOL_ROUNDS = 8
_LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1", "0.0.0.0"}


class AIError(RuntimeError):
    """Raised for any user-facing AI failure."""


# ---------------------------------------------------------------------------
# HTTP helpers
# ---------------------------------------------------------------------------
def _is_local_url(url: str) -> bool:
    try:
        host = urllib.parse.urlsplit(url).hostname or ""
    except ValueError:
        return False
    return host in _LOCAL_HOSTS


def http_json(
    method: str,
    url: str,
    payload: dict | None = None,
    api_key: str = "",
    timeout: float = DEFAULT_TIMEOUT,
) -> dict:
    """Small JSON-over-HTTP helper with readable error messages."""
    data = None
    headers = {"Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    request = urllib.request.Request(url, data=data, headers=headers, method=method)

    # Never send localhost traffic through a configured corporate proxy.
    opener = (
        urllib.request.build_opener(urllib.request.ProxyHandler({}))
        if _is_local_url(url)
        else urllib.request.build_opener()
    )

    try:
        with opener.open(request, timeout=timeout) as response:
            body = response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8", "replace")
        raise AIError(f"HTTP {err.code}: {_short(body)}") from err
    except urllib.error.URLError as err:
        raise AIError(
            f"Sunucuya ulaşılamadı ({url}): {err.reason}. "
            "Motor çalışıyor mu ve adres doğru mu?"
        ) from err
    except TimeoutError as err:
        raise AIError(f"İstek zaman aşımına uğradı ({url}).") from err

    try:
        parsed = json.loads(body)
    except ValueError as err:
        raise AIError(f"Sunucu JSON döndürmedi: {_short(body)}") from err
    if not isinstance(parsed, dict):
        raise AIError("Sunucu beklenmeyen bir yanıt döndürdü.")
    return parsed


def _short(text: str, limit: int = 400) -> str:
    text = (text or "").strip().replace("\n", " ")
    return text[:limit] + ("…" if len(text) > limit else "")


def _normalize_content(content) -> str:
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for part in content:
            if isinstance(part, dict):
                parts.append(part.get("text") or part.get("content") or "")
            else:
                parts.append(str(part))
        return "".join(parts)
    return str(content)


# ---------------------------------------------------------------------------
# OpenAI-compatible provider (Magnitude, Ollama, hosted APIs)
# ---------------------------------------------------------------------------
class OpenAICompatProvider:
    def __init__(
        self,
        base_url: str,
        model: str = "",
        api_key: str = "",
        temperature: float = 0.7,
        timeout: float = DEFAULT_TIMEOUT,
        thinking: bool = True,
    ) -> None:
        self.base_url = (base_url or "").rstrip("/")
        self.thinking = thinking
        self.model = model
        self.api_key = api_key
        self.temperature = temperature
        self.timeout = timeout

    def _url(self, path: str) -> str:
        if not self.base_url:
            raise AIError("Sunucu adresi (base URL) boş.")
        return f"{self.base_url}/{path.lstrip('/')}"

    def list_models(self) -> list[str]:
        data = http_json("GET", self._url("models"), None, self.api_key, timeout=30)
        models = []
        for item in data.get("data") or data.get("models") or []:
            if isinstance(item, dict):
                model_id = item.get("id") or item.get("name")
                if model_id:
                    models.append(str(model_id))
            elif isinstance(item, str):
                models.append(item)
        return sorted(dict.fromkeys(models))

    def resolve_model(self) -> str:
        if self.model:
            return self.model
        models = self.list_models()
        if not models:
            raise AIError("Sunucuda model bulunamadı. Ayarlardan model seçin.")
        return models[0]

    def chat(self, messages: list[dict], tools: list[dict] | None = None) -> dict:
        payload = {
            "model": self.resolve_model(),
            "messages": messages,
            "temperature": self.temperature,
            "stream": False,
        }
        if tools:
            payload["tools"] = tools
            payload["tool_choice"] = "auto"
        if not self.thinking:
            # reasoning models (Qwen 3.5, Gemma 4) answer much faster without thinking
            payload["reasoning_effort"] = "none"

        try:
            data = http_json(
                "POST", self._url("chat/completions"), payload, self.api_key, self.timeout
            )
        except AIError as err:
            if "reasoning_effort" not in payload or "HTTP 4" not in str(err):
                raise
            payload.pop("reasoning_effort")
            data = http_json(
                "POST", self._url("chat/completions"), payload, self.api_key, self.timeout
            )
        choices = data.get("choices") or []
        if not choices:
            raise AIError(f"Yanıtta 'choices' yok: {_short(json.dumps(data))}")
        message = choices[0].get("message") or {}
        message["content"] = _normalize_content(message.get("content"))
        return message


# ---------------------------------------------------------------------------
# CLI providers (Claude Code, OpenAI Codex)
# ---------------------------------------------------------------------------
class CLIProvider:
    def __init__(
        self,
        label: str,
        command: str,
        args: str | list = "",
        model: str = "",
        timeout: float = 300,
    ) -> None:
        self.label = label
        self.command = command or ""
        self.args = split_args(args)
        self.model = model
        self.timeout = timeout

    def argv(self, prompt: str) -> list[str]:
        argv = [self.command, *self.args]
        if self.model:
            argv += ["--model", self.model]
        argv.append(prompt)
        return argv

    def ask(self, prompt: str) -> str:
        if not self.command:
            raise AIError(f"{self.label} komutu tanımlı değil.")
        if not shutil.which(self.command):
            raise AIError(
                f"'{self.command}' bulunamadı. {self.label} kurulu ve oturum açmış olmalı."
            )
        argv = self.argv(prompt)
        try:
            proc = subprocess.run(
                argv,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=self.timeout,
                stdin=subprocess.DEVNULL,
            )
        except subprocess.TimeoutExpired as err:
            raise AIError(f"{self.label} {int(self.timeout)} saniyede yanıt vermedi.") from err
        except OSError as err:
            raise AIError(f"{self.label} çalıştırılamadı: {err}") from err

        if proc.returncode != 0:
            stderr = _short(proc.stderr or proc.stdout or "")
            raise AIError(f"{self.label} hata verdi (kod {proc.returncode}): {stderr}")

        return parse_cli_output(proc.stdout, command=self.command)


def parse_cli_output(stdout: str, command: str = "") -> str:
    """Extract the assistant text from Claude Code / Codex stdout."""
    text = (stdout or "").strip()
    if not text:
        raise AIError("Komut boş yanıt döndürdü.")

    if "claude" in os.path.basename(command):
        parsed = _try_json(text)
        if isinstance(parsed, dict):
            result = parsed.get("result")
            if isinstance(result, str) and result.strip():
                return result.strip()
    if "codex" in os.path.basename(command):
        from_events = extract_jsonl_text(text)
        if from_events:
            return from_events

    parsed = _try_json(text)
    if isinstance(parsed, dict):
        for key in ("result", "text", "message", "content", "response"):
            value = parsed.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
    if isinstance(parsed, list):
        from_events = extract_jsonl_text(text)
        if from_events:
            return from_events
    return text


def _try_json(text: str):
    try:
        return json.loads(text)
    except ValueError:
        return None


def extract_jsonl_text(text: str) -> str:
    """Read agent text out of Codex-style JSONL event streams."""
    chunks: list[str] = []
    for line in text.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if not isinstance(event, dict):
            continue
        item = event.get("item") if isinstance(event.get("item"), dict) else {}
        msg = event.get("msg") if isinstance(event.get("msg"), dict) else {}
        for candidate in (item, msg, event):
            kind = candidate.get("type")
            if kind in ("agent_message", "message", "assistant", "output_text"):
                value = (
                    candidate.get("text")
                    or candidate.get("message")
                    or candidate.get("content")
                )
                value = _normalize_content(value)
                if value.strip():
                    chunks.append(value.strip())
                break
            if kind == "item.completed" and item.get("text"):
                chunks.append(str(item["text"]).strip())
                break
    return "\n\n".join(dict.fromkeys(chunk for chunk in chunks if chunk))


def build_cli_prompt(system_prompt: str, history: list[dict], limit: int = 12) -> str:
    """Flatten a chat history into one prompt for CLI engines."""
    lines = [system_prompt.strip(), "", "Sohbet:"]
    for message in history[-limit:]:
        role = "Kullanıcı" if message.get("role") == "user" else "Asistan"
        lines.append(f"{role}: {message.get('content', '')}")
    lines.append("Asistan:")
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Model / connection helpers used by the settings window
# ---------------------------------------------------------------------------
def _http_provider(settings: dict) -> OpenAICompatProvider:
    engine, provider = provider_settings(settings)
    ai = settings.get("ai", {})
    return OpenAICompatProvider(
        base_url=provider.get("base_url", ""),
        model=provider.get("model", ""),
        api_key=provider.get("api_key", ""),
        temperature=float(ai.get("temperature", 0.7) or 0.7),
        timeout=float(ai.get("request_timeout", DEFAULT_TIMEOUT) or DEFAULT_TIMEOUT),
        thinking=bool(ai.get("thinking", False)) or engine != "local",
    )


def fetch_models(settings: dict) -> list[str]:
    return _http_provider(settings).list_models()


def test_connection(settings: dict) -> str:
    """Return a human readable success message or raise ``AIError``."""
    engine, provider = provider_settings(settings)
    if engine in ("claude", "codex"):
        command = provider.get("command", "")
        label = "Claude Code" if engine == "claude" else "OpenAI Codex"
        if not command or not shutil.which(command):
            raise AIError(f"'{command}' PATH içinde bulunamadı ({label}).")
        try:
            version = subprocess.run(
                [command, "--version"],
                capture_output=True,
                text=True,
                timeout=20,
                stdin=subprocess.DEVNULL,
            )
            version_text = (version.stdout or version.stderr or "").strip().splitlines()
        except (OSError, subprocess.TimeoutExpired):
            version_text = []
        suffix = f" — {version_text[0]}" if version_text else ""
        return f"{label} bulundu: {shutil.which(command)}{suffix}"

    provider_model = provider.get("model") or "(otomatik)"
    models = fetch_models(settings)
    if not models:
        raise AIError("Sunucu yanıt verdi ama model listesi boş.")
    preview = ", ".join(models[:5]) + ("…" if len(models) > 5 else "")
    return f"Bağlantı tamam — {len(models)} model: {preview} (seçili: {provider_model})"


# ---------------------------------------------------------------------------
# Worker thread
# ---------------------------------------------------------------------------
class AIEngine:
    """Serialises AI requests on one background thread.

    A single long-lived thread keeps MCP server processes owned by the same
    thread that talks to them, which avoids cross-thread pipe access.
    """

    def __init__(self, settings: dict) -> None:
        self._settings = settings
        self._queue: queue.Queue = queue.Queue()
        self._thread: threading.Thread | None = None
        self._toolbox: MCPToolbox | None = None
        self._toolbox_signature: str | None = None

    def update_settings(self, settings: dict) -> None:
        self._settings = settings

    # -- public API --------------------------------------------------------
    def ask(self, history: list[dict], on_event) -> None:
        self._ensure_thread()
        self._queue.put(
            {"kind": "ask", "history": list(history), "on_event": on_event}
        )

    def probe(self, on_event) -> None:
        self._ensure_thread()
        self._queue.put({"kind": "probe", "on_event": on_event})

    def shutdown(self) -> None:
        if self._thread and self._thread.is_alive():
            self._queue.put({"kind": "stop"})
            self._thread.join(timeout=5)
        self._close_toolbox()

    # -- internals ---------------------------------------------------------
    def _ensure_thread(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(
            target=self._run, name="glassai-ai", daemon=True
        )
        self._thread.start()

    def _run(self) -> None:
        while True:
            task = self._queue.get()
            kind = task.get("kind")
            if kind == "stop":
                self._close_toolbox()
                return
            on_event = task.get("on_event") or (lambda *_: None)
            try:
                if kind == "ask":
                    self._handle_ask(task["history"], on_event)
                elif kind == "probe":
                    on_event(("done", test_connection(self._settings)))
            except AIError as err:
                on_event(("error", str(err)))
            except MCPError as err:
                on_event(("error", str(err)))
            except Exception as err:  # keep the shell alive on odd failures
                on_event(("error", f"Beklenmeyen hata: {err}"))

    def _handle_ask(self, history: list[dict], on_event) -> None:
        settings = self._settings
        ai = settings.get("ai", {})
        engine = ai.get("engine", "local")
        system_prompt = (ai.get("system_prompt") or "").strip()

        if engine in ("claude", "codex"):
            provider = CLIProvider(
                label="Claude Code" if engine == "claude" else "OpenAI Codex",
                command=ai["providers"][engine].get("command", ""),
                args=ai["providers"][engine].get("args", ""),
                model=ai["providers"][engine].get("model", ""),
                timeout=float(ai.get("request_timeout", 300) or 300),
            )
            on_event(("status", f"{provider.label} yanıtlıyor…"))
            answer = provider.ask(build_cli_prompt(system_prompt, history))
            on_event(("done", answer))
            return

        provider = _http_provider(settings)
        toolbox = self._prepare_toolbox(on_event)
        tools = toolbox.tool_definitions() if toolbox else []
        if tools:
            on_event(("status", f"{len(tools)} MCP aracı hazır, yanıt bekleniyor…"))
        else:
            on_event(("status", "Yanıt bekleniyor…"))

        messages: list[dict] = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.extend(history)

        for _round in range(MAX_TOOL_ROUNDS):
            message = provider.chat(messages, tools=tools or None)
            tool_calls = message.get("tool_calls") or []
            if not tool_calls:
                answer = (message.get("content") or "").strip()
                if not answer:
                    raise AIError("Model boş yanıt döndürdü.")
                on_event(("done", answer))
                return

            messages.append(
                {
                    "role": "assistant",
                    "content": message.get("content") or "",
                    "tool_calls": tool_calls,
                }
            )
            for call in tool_calls:
                function = (call or {}).get("function") or {}
                name = function.get("name") or "tool"
                raw_args = function.get("arguments") or "{}"
                on_event(("tool", f"{name} çalıştırılıyor"))
                try:
                    arguments = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                except ValueError:
                    arguments = {}
                result = toolbox.call(name, arguments if isinstance(arguments, dict) else {})
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": call.get("id") or name,
                        "content": result or "(boş sonuç)",
                    }
                )

        raise AIError(
            "Araç çağrısı sınırına ulaşıldı; model hâlâ yanıt üretmedi. "
            "MCP araçlarını kapatmayı deneyin."
        )

    def _prepare_toolbox(self, on_event) -> MCPToolbox | None:
        signature = mcp_signature(self._settings)
        if signature != self._toolbox_signature:
            self._close_toolbox()
            servers = enabled_mcp_servers(self._settings)
            self._toolbox = MCPToolbox(servers) if servers else None
            self._toolbox_signature = signature
            if self._toolbox:
                on_event(("status", "MCP araçları başlatılıyor…"))
                self._toolbox.open()
                for error in self._toolbox.errors:
                    on_event(("tool", f"MCP: {error}"))
                self._toolbox.errors.clear()
        return self._toolbox

    def _close_toolbox(self) -> None:
        if self._toolbox:
            self._toolbox.close()
        self._toolbox = None
        self._toolbox_signature = None
