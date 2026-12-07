"""Minimal Model Context Protocol (MCP) client over stdio.

Only what the assistant needs: start a server, handshake, list tools and call
one tool.  The transport is newline-delimited JSON-RPC 2.0, as defined by the
MCP stdio transport.

No third-party dependency is used, so tool servers such as
``claude mcp serve`` or ``codex mcp-server`` work out of the box.
"""

from __future__ import annotations

import json
import os
import queue
import re
import shutil
import subprocess
import threading
import time

from . import __version__

PROTOCOL_VERSION = "2024-11-05"
CLIENT_INFO = {"name": "glassai-desktop", "version": __version__}

_MAX_TOOL_RESULT = 12000


class MCPError(RuntimeError):
    """Raised when a server cannot be started or answers with an error."""


class MCPClient:
    """One MCP server process spoken to over stdin/stdout."""

    def __init__(
        self,
        name: str,
        command: str,
        args: list[str] | None = None,
        env: dict | None = None,
        cwd: str | None = None,
    ) -> None:
        self.name = name
        self.command = command
        self.args = list(args or [])
        self.env = dict(os.environ)
        if env:
            self.env.update({str(k): str(v) for k, v in env.items()})
        self.cwd = cwd

        self._proc: subprocess.Popen | None = None
        self._queue: queue.Queue = queue.Queue()
        self._reader: threading.Thread | None = None
        self._stderr_thread: threading.Thread | None = None
        self._send_lock = threading.Lock()
        self._request_id = 0
        self._stderr_tail: list[str] = []
        self._tools: list[dict] | None = None

    # -- lifecycle ---------------------------------------------------------
    @property
    def running(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def start(self, timeout: float = 25.0) -> None:
        if self.running:
            return
        if not shutil.which(self.command) and not os.path.isfile(self.command):
            raise MCPError(
                f"'{self.command}' bulunamadı. MCP sunucusu '{self.name}' başlatılamıyor."
            )

        try:
            self._proc = subprocess.Popen(
                [self.command, *self.args],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                env=self.env,
                cwd=self.cwd,
            )
        except OSError as err:
            raise MCPError(f"'{self.name}' başlatılamadı: {err}") from err

        self._reader = threading.Thread(
            target=self._read_stdout, name=f"mcp-{self.name}", daemon=True
        )
        self._reader.start()
        self._stderr_thread = threading.Thread(
            target=self._read_stderr, name=f"mcp-{self.name}-err", daemon=True
        )
        self._stderr_thread.start()

        self._initialize(timeout)

    def close(self) -> None:
        proc, self._proc = self._proc, None
        if proc is None:
            return
        try:
            proc.stdin and proc.stdin.close()
        except OSError:
            pass
        try:
            proc.terminate()
            proc.wait(timeout=3)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass

    # -- transport ---------------------------------------------------------
    def _read_stdout(self) -> None:
        proc = self._proc
        if not proc or not proc.stdout:
            return
        try:
            for line in proc.stdout:
                line = line.strip()
                if not line:
                    continue
                try:
                    message = json.loads(line)
                except ValueError:
                    self._stderr_tail.append(f"[stdout] {line[:200]}")
                    continue
                if isinstance(message, dict):
                    self._queue.put(message)
        finally:
            self._queue.put({"__eof__": True, "name": self.name})

    def _read_stderr(self) -> None:
        proc = self._proc
        if not proc or not proc.stderr:
            return
        for line in proc.stderr:
            line = line.rstrip()
            if line:
                self._stderr_tail.append(line)
                del self._stderr_tail[:-40]

    def _send(self, message: dict) -> None:
        proc = self._proc
        if not proc or not proc.stdin:
            raise MCPError(f"'{self.name}' çalışmıyor.")
        payload = json.dumps(message, ensure_ascii=False) + "\n"
        with self._send_lock:
            try:
                proc.stdin.write(payload)
                proc.stdin.flush()
            except OSError as err:
                raise MCPError(f"'{self.name}' ile bağlantı koptu: {err}") from err

    def request(self, method: str, params: dict | None = None, timeout: float = 60.0):
        self._request_id += 1
        request_id = self._request_id
        self._send(
            {"jsonrpc": "2.0", "id": request_id, "method": method, "params": params or {}}
        )

        deadline = time.monotonic() + timeout
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise MCPError(f"'{self.name}': '{method}' zaman aşımına uğradı.")
            try:
                message = self._queue.get(timeout=remaining)
            except queue.Empty as err:
                raise MCPError(f"'{self.name}': '{method}' zaman aşımına uğradı.") from err

            if message.get("__eof__"):
                detail = self._stderr_tail[-1] if self._stderr_tail else "çıktı yok"
                raise MCPError(f"'{self.name}' kapandı ({detail}).")
            if message.get("id") != request_id:
                # A notification or a response to an older request: keep waiting.
                continue
            if "error" in message:
                error = message["error"] or {}
                raise MCPError(
                    f"'{self.name}': {error.get('message') or error}"
                )
            return message.get("result")

    def notify(self, method: str, params: dict | None = None) -> None:
        self._send({"jsonrpc": "2.0", "method": method, "params": params or {}})

    # -- MCP methods -------------------------------------------------------
    def _initialize(self, timeout: float) -> None:
        self.request(
            "initialize",
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": dict(CLIENT_INFO),
            },
            timeout=timeout,
        )
        self.notify("notifications/initialized", {})

    def list_tools(self) -> list[dict]:
        if self._tools is not None:
            return self._tools
        result = self.request("tools/list", {}, timeout=45.0) or {}
        tools = [tool for tool in result.get("tools", []) if isinstance(tool, dict)]
        self._tools = tools
        return tools

    def call_tool(self, tool_name: str, arguments: dict | None = None) -> str:
        result = self.request(
            "tools/call",
            {"name": tool_name, "arguments": arguments or {}},
            timeout=180.0,
        )
        return _flatten_tool_result(result)


def _flatten_tool_result(result) -> str:
    """Turn an MCP tool result into plain text for the model."""
    if result is None:
        return ""
    if isinstance(result, str):
        return result[:_MAX_TOOL_RESULT]
    if not isinstance(result, dict):
        return json.dumps(result, ensure_ascii=False)[:_MAX_TOOL_RESULT]

    chunks: list[str] = []
    for item in result.get("content") or []:
        if not isinstance(item, dict):
            chunks.append(str(item))
            continue
        if item.get("type") == "text":
            chunks.append(item.get("text") or "")
        elif item.get("type") == "resource":
            resource = item.get("resource") or {}
            chunks.append(resource.get("text") or resource.get("uri") or "")
        else:
            chunks.append(json.dumps(item, ensure_ascii=False))
    text = "\n".join(part for part in chunks if part)
    if result.get("isError"):
        text = f"ARAÇ HATASI: {text}"
    return text[:_MAX_TOOL_RESULT]


_SAFE_NAME = re.compile(r"[^A-Za-z0-9_-]+")


def safe_name(text: str) -> str:
    """Make a server/tool name usable as an OpenAI function name."""
    cleaned = _SAFE_NAME.sub("_", (text or "").strip()).strip("_")
    return cleaned or "tool"


class MCPToolbox:
    """All enabled MCP servers, exposed as OpenAI-style function tools."""

    def __init__(self, servers: list[dict]) -> None:
        self.servers = servers
        self.errors: list[str] = []
        self._clients: dict[str, MCPClient] = {}
        self._map: dict[str, tuple[MCPClient, str]] = {}

    def open(self) -> None:
        for server in self.servers:
            name = server["name"]
            client = MCPClient(name, server["command"], server.get("args", []))
            try:
                client.start()
                tools = client.list_tools()
            except MCPError as err:
                self.errors.append(str(err))
                client.close()
                continue
            self._clients[name] = client
            for tool in tools:
                tool_name = tool.get("name") or "tool"
                qualified = f"{safe_name(name)}__{safe_name(tool_name)}"[:64]
                self._map[qualified] = (client, tool_name)

    def tool_definitions(self) -> list[dict]:
        definitions = []
        for server in self.servers:
            client = self._clients.get(server["name"])
            if client is None:
                continue
            for tool in client.list_tools():
                tool_name = tool.get("name") or "tool"
                qualified = f"{safe_name(server['name'])}__{safe_name(tool_name)}"[:64]
                schema = tool.get("inputSchema") or {"type": "object", "properties": {}}
                definitions.append(
                    {
                        "type": "function",
                        "function": {
                            "name": qualified,
                            "description": (
                                f"[{server['name']}] {tool.get('description') or tool_name}"
                            )[:1000],
                            "parameters": schema,
                        },
                    }
                )
        return definitions

    def call(self, qualified: str, arguments: dict | None = None) -> str:
        entry = self._map.get(qualified)
        if not entry:
            return f"Bilinmeyen araç: {qualified}"
        client, tool_name = entry
        try:
            return client.call_tool(tool_name, arguments or {})
        except MCPError as err:
            return f"Araç hatası: {err}"

    def close(self) -> None:
        for client in self._clients.values():
            client.close()
        self._clients.clear()
        self._map.clear()
