import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from glassai import ai, config

FAKE_SERVER = str(Path(__file__).with_name("fake_mcp_server.py"))
MISSING = str(Path(__file__).with_name("_missing_") / "settings.json")


class FakeOpenAI:
    """Tiny OpenAI-compatible server: /v1/models and /v1/chat/completions."""

    def __init__(self, replies):
        self.replies = list(replies)
        self.requests = []
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def _json(self, payload):
                body = json.dumps(payload).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                if self.path.endswith("/models"):
                    self._json({"object": "list", "data": [{"id": "fake-model"}]})
                else:
                    self.send_error(404)

            def do_POST(self):
                length = int(self.headers.get("Content-Length", 0))
                payload = json.loads(self.rfile.read(length) or b"{}")
                owner.requests.append(payload)
                reply = owner.replies.pop(0) if len(owner.replies) > 1 else owner.replies[0]
                self._json({"choices": [{"index": 0, "message": reply}]})

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    @property
    def base_url(self):
        host, port = self.httpd.server_address[:2]
        return f"http://{host}:{port}/v1"

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.httpd.shutdown()
        self.httpd.server_close()


def test_parse_claude_json_output():
    payload = json.dumps({"type": "result", "result": "Merhaba dünya"})
    assert ai.parse_cli_output(payload, command="/usr/bin/claude") == "Merhaba dünya"


def test_parse_codex_jsonl_output():
    lines = [
        json.dumps({"type": "thread.started"}),
        json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": "Kod hazır."}}),
    ]
    assert ai.parse_cli_output("\n".join(lines), command="/usr/bin/codex") == "Kod hazır."


def test_parse_plain_text_output():
    assert ai.parse_cli_output("düz metin\n", command="/usr/bin/codex") == "düz metin"


def test_parse_empty_output_raises():
    with pytest.raises(ai.AIError):
        ai.parse_cli_output("   ")


def test_build_cli_prompt_keeps_history_and_role():
    prompt = ai.build_cli_prompt(
        "Sistem",
        [
            {"role": "user", "content": "selam"},
            {"role": "assistant", "content": "merhaba"},
            {"role": "user", "content": "devam"},
        ],
    )
    assert prompt.startswith("Sistem")
    assert "Kullanıcı: selam" in prompt
    assert "Asistan: merhaba" in prompt
    assert prompt.endswith("Asistan:")


def test_provider_lists_models_and_chats():
    with FakeOpenAI([{"role": "assistant", "content": "pong"}]) as server:
        provider = ai.OpenAICompatProvider(server.base_url, model="fake-model")
        assert provider.list_models() == ["fake-model"]
        answer = provider.chat([{"role": "user", "content": "ping"}])
        assert answer["content"] == "pong"
        assert server.requests[0]["model"] == "fake-model"


def test_engine_runs_mcp_tool_loop():
    replies = [
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [
                {
                    "id": "call_1",
                    "type": "function",
                    "function": {"name": "fake__echo", "arguments": '{"text": "ping"}'},
                }
            ],
        },
        {"role": "assistant", "content": "Araç sonucu: ping"},
    ]
    with FakeOpenAI(replies) as server:
        settings = config.load_settings(MISSING)
        settings["ai"]["engine"] = "local"
        settings["ai"]["providers"]["local"]["base_url"] = server.base_url
        settings["ai"]["providers"]["local"]["model"] = "fake-model"
        settings["ai"]["mcp"] = {
            "enabled": True,
            "servers": [
                {
                    "name": "fake",
                    "command": sys.executable,
                    # Paths with spaces must be quoted, exactly like a shell.
                    "args": f'"{FAKE_SERVER}"',
                    "enabled": True,
                }
            ],
        }

        events = []
        finished = threading.Event()

        def on_event(event):
            events.append(event)
            if event[0] in ("done", "error"):
                finished.set()

        engine = ai.AIEngine(settings)
        try:
            engine.ask([{"role": "user", "content": "test"}], on_event)
            assert finished.wait(60), f"timeout, events={events}"
        finally:
            engine.shutdown()

        kinds = [event[0] for event in events]
        assert "error" not in kinds, events
        assert "tool" in kinds
        assert events[-1][0] == "done"
        assert "ping" in events[-1][1]

        # Second HTTP round-trip must contain the tool result message.
        second = server.requests[1]["messages"]
        tool_messages = [message for message in second if message.get("role") == "tool"]
        assert tool_messages and "echo: ping" in tool_messages[0]["content"]


def test_engine_reports_missing_cli():
    settings = config.load_settings(MISSING)
    settings["ai"]["engine"] = "claude"
    settings["ai"]["providers"]["claude"]["command"] = "claude-does-not-exist-xyz"

    events = []
    finished = threading.Event()

    def on_event(event):
        events.append(event)
        if event[0] in ("done", "error"):
            finished.set()

    engine = ai.AIEngine(settings)
    try:
        engine.ask([{"role": "user", "content": "hi"}], on_event)
        assert finished.wait(30)
    finally:
        engine.shutdown()

    assert events[-1][0] == "error"
    assert "bulunamadı" in events[-1][1]


def test_safe_names_are_openai_compatible():
    from glassai.mcp import safe_name

    assert safe_name("claude code") == "claude_code"
    assert safe_name("../../etc/passwd") == "etc_passwd"
    assert safe_name("") == "tool"
