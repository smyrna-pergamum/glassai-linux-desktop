import json

from glassai.agent import approval, governance, tools
from glassai.agent.audit import AuditLog
from glassai.agent.policy import EXECUTE, READ, WRITE, Policy
from glassai.agent.tools import Tool, ToolContext


def fake_tools(handler=None, risk=READ):
    def default_handler(arguments, context):
        return f"ok:{arguments.get('value', '')}"

    return {
        "echo": Tool(
            "echo",
            "echo a value",
            risk,
            properties={"value": {"type": "string"}},
            handler=handler or default_handler,
            category="test",
        )
    }


def make_engine(tmp_path, approver=None, risk=READ, handler=None, dry_run=False):
    return governance.GovernanceEngine(
        policy=Policy(mode="ask", allowed_roots=[str(tmp_path)]),
        approver=approver or approval.AutoApprover("allow"),
        audit=AuditLog(path=str(tmp_path / "audit.jsonl")),
        tools=fake_tools(handler=handler, risk=risk),
        dry_run=dry_run,
    )


def test_allowed_tool_runs_and_is_audited(tmp_path):
    engine = make_engine(tmp_path)
    result = engine.call("echo", {"value": "hi"})
    assert result.ok and result.output == "ok:hi"
    entries = engine.audit.tail(10)
    assert entries[-1]["event"] == "tool_result"
    assert entries[-1]["tool"] == "echo"


def test_unknown_tool_is_denied(tmp_path):
    engine = make_engine(tmp_path)
    result = engine.call("nope", {})
    assert result.denied and not result.ok
    assert "bilinmeyen" in result.output


def test_denied_approval_blocks_execution(tmp_path):
    calls = []

    def handler(arguments, context):
        calls.append(arguments)
        return "should not run"

    engine = make_engine(
        tmp_path, approver=approval.AutoApprover("deny"), risk=EXECUTE, handler=handler
    )
    result = engine.call("echo", {"value": "x"})
    assert result.denied
    assert calls == []
    assert "onaylanmadı" in result.output


def test_session_approval_is_remembered(tmp_path):
    counter = {"n": 0}

    class SessionApprover:
        def __call__(self, request):
            counter["n"] += 1
            return approval.ApprovalResult(approval.ALLOW_SESSION, "ok")

    engine = make_engine(tmp_path, approver=SessionApprover(), risk=EXECUTE)
    assert engine.call("echo", {"value": "1"}).ok
    assert engine.call("echo", {"value": "2"}).ok
    assert counter["n"] == 1


def test_destructive_tools_are_not_remembered(tmp_path):
    class SessionApprover:
        def __init__(self):
            self.count = 0

        def __call__(self, request):
            self.count += 1
            return approval.ApprovalResult(approval.ALLOW_SESSION)

    approver = SessionApprover()
    engine = governance.GovernanceEngine(
        policy=Policy(mode="ask", allowed_roots=[str(tmp_path)]),
        approver=approver,
        audit=AuditLog(enabled=False),
        tools={
            "delete_path": Tool(
                "delete_path", "delete", EXECUTE, handler=lambda a, c: "silindi"
            )
        },
    )
    engine.call("delete_path", {"path": str(tmp_path / "a")})
    engine.call("delete_path", {"path": str(tmp_path / "b")})
    assert approver.count == 2


def test_dry_run_does_not_call_handler(tmp_path):
    calls = []
    engine = make_engine(
        tmp_path, risk=WRITE, dry_run=True, handler=lambda a, c: calls.append(1) or "ran"
    )
    result = engine.call("echo", {"value": "x"})
    assert result.dry_run and result.ok
    assert calls == []
    assert "[dry-run]" in result.output


def test_tool_exception_becomes_result(tmp_path):
    def broken(arguments, context):
        raise RuntimeError("disk yok")

    engine = make_engine(tmp_path, handler=broken)
    result = engine.call("echo", {})
    assert not result.ok and not result.denied
    assert "disk yok" in result.output


def test_events_are_emitted(tmp_path):
    events = []
    engine = make_engine(tmp_path)
    engine.on_event = lambda kind, payload: events.append(kind)
    engine.call("echo", {"value": "x"})
    assert "running" in events and "result" in events


def test_summaries_are_human_readable():
    assert "ls -la" in governance.summarize("run_command", {"command": "ls -la"})
    assert "a.txt" in governance.summarize("read_file", {"path": "a.txt"})
    assert "src" in governance.summarize(
        "copy_path", {"source": "src", "destination": "dst"}
    )


def test_build_governance_uses_agent_settings(tmp_path, monkeypatch):
    engine = governance.GovernanceEngine(
        policy=Policy(mode="auto", allowed_roots=[str(tmp_path)], allow_network=False),
        approver=approval.AutoApprover("allow"),
        audit=AuditLog(enabled=False),
    )
    assert engine.policy.mode == "auto"
    assert engine.policy.allow_network is False


def test_policy_denial_is_audited(tmp_path):
    engine = make_engine(tmp_path)
    outside = tmp_path.parent / "outside.txt"
    tool = Tool("write", "write", WRITE, path_args=("path",), checks_paths=True, handler=lambda a, c: "")
    engine.tools["write"] = tool
    result = engine.call("write", {"path": str(outside)})
    assert result.denied
    events = [entry["event"] for entry in engine.audit.tail(5)]
    assert "denied" in events


def test_json_arguments_roundtrip(tmp_path):
    engine = make_engine(tmp_path)
    payload = governance.call_json(engine, "echo", json.dumps({"value": "j"}))
    assert payload["ok"] and payload["output"] == "ok:j"

    broken = governance.call_json(engine, "echo", "{not json")
    assert broken["ok"] is False


def test_tool_context_limit():
    context = ToolContext(timeout=30)
    assert context.limit(5) == 5
    assert context.limit(0) == 30
    assert context.limit("nope") == 30
    assert context.limit(99999) == 3600


def test_registry_contains_governed_system_tools():
    names = set(tools.registry())
    for expected in (
        "run_command",
        "read_file",
        "write_file",
        "screenshot",
        "screen_state",
        "list_windows",
        "kernel_errors",
        "journal_errors",
        "service_control",
        "power_action",
        "type_text",
        "key_press",
        "mouse_click",
    ):
        assert expected in names


def test_tool_schemas_are_valid_openai_functions():
    definitions = tools.tool_definitions()
    assert len(definitions) == len(tools.TOOL_LIST)
    for definition in definitions:
        function = definition["function"]
        assert function["name"]
        assert function["description"]
        assert function["parameters"]["type"] == "object"
        assert definition["type"] == "function"


def test_catalog_lists_every_tool():
    catalog = tools.catalog_text()
    for tool in tools.TOOL_LIST:
        assert f"- {tool.name}(" in catalog


def test_destructive_tools_declare_destructive_risk():
    assert tools.TOOLS["delete_path"].risk == "destructive"
    assert tools.TOOLS["power_action"].risk == "destructive"
