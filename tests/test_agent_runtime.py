import io
import json

import pytest

from glassai.agent import graph, mcp_server, orchestrator
from glassai.agent.approval import AutoApprover
from glassai.agent.audit import AuditLog
from glassai.agent.governance import GovernanceEngine
from glassai.agent.policy import EXECUTE, READ, Policy
from glassai.agent.runtime import OpenCodeRuntime, build_runtime
from glassai.agent.tools import Tool


# ---------------------------------------------------------------------------
# graph
# ---------------------------------------------------------------------------
def test_builtin_graph_runs_nodes_in_order():
    order = []
    builder = graph.StateGraph(dict)
    builder.add_node("a", lambda state: order.append("a") or {"n": state.get("n", 0) + 1})
    builder.add_node("b", lambda state: order.append("b") or {"n": state["n"] + 10})
    builder.set_entry_point("a")
    builder.add_edge("a", "b")
    builder.add_edge("b", graph.END)
    result = builder.compile().invoke({"n": 0})
    assert order == ["a", "b"]
    assert result["n"] == 11


def test_builtin_graph_conditional_router():
    builder = graph.StateGraph(dict)
    builder.add_node("start", lambda state: {"value": state["value"]})
    builder.add_node("big", lambda state: {"label": "big"})
    builder.add_node("small", lambda state: {"label": "small"})
    builder.set_entry_point("start")
    builder.add_conditional_edges(
        "start", lambda state: "big" if state["value"] > 5 else "small",
        {"big": "big", "small": "small"},
    )
    builder.add_edge("big", graph.END)
    builder.add_edge("small", graph.END)
    app = builder.compile()
    assert app.invoke({"value": 9})["label"] == "big"
    assert app.invoke({"value": 1})["label"] == "small"


def test_builtin_graph_loop_guard():
    builder = graph.StateGraph(dict)
    builder.add_node("a", lambda state: {"n": state.get("n", 0) + 1})
    builder.add_node("b", lambda state: {})
    builder.set_entry_point("a")
    builder.add_edge("a", "b")
    builder.add_edge("b", "a")
    with pytest.raises(graph.GraphError):
        builder.compile().invoke({"n": 0}, {"recursion_limit": 5})


def test_graph_backend_reports_name():
    _graph, _end, name = graph.backend(prefer_langgraph=False)
    assert name == "builtin"


# ---------------------------------------------------------------------------
# orchestrator
# ---------------------------------------------------------------------------
def echo_tools():
    return {
        "echo": Tool(
            "echo",
            "echo text",
            READ,
            properties={"text": {"type": "string"}},
            handler=lambda args, ctx: "echo: " + str(args.get("text", "")),
            category="test",
        ),
        "slow": Tool(
            "slow",
            "needs approval",
            EXECUTE,
            properties={},
            handler=lambda args, ctx: "ran",
            category="test",
        ),
    }


def make_orchestrator(tmp_path, actions, approver=None, max_steps=8):
    engine = GovernanceEngine(
        policy=Policy(mode="ask", allowed_roots=[str(tmp_path)]),
        approver=approver or AutoApprover("allow"),
        audit=AuditLog(path=str(tmp_path / "audit.jsonl")),
        tools=echo_tools(),
    )
    events = []
    orch = orchestrator.Orchestrator(
        engine,
        orchestrator.ScriptedPlanner(actions),
        on_event=lambda kind, payload: events.append((kind, payload)),
        max_steps=max_steps,
        use_langgraph=False,
    )
    return orch, events


def test_orchestrator_executes_tool_then_answers(tmp_path):
    orch, events = make_orchestrator(
        tmp_path,
        [
            {"thought": "echo test", "tool": "echo", "arguments": {"text": "merhaba"}},
            {"thought": "bitti", "final": "Tamamlandı."},
        ],
    )
    result = orch.run("test hedefi")
    assert result.ok
    assert result.final == "Tamamlandı."
    assert result.steps == 1
    assert result.history[0]["output"] == "echo: merhaba"
    assert ("observation", result.history[0]) in events
    assert ("thought", "echo test") in events


def test_orchestrator_denied_action_is_reported_to_planner(tmp_path):
    orch, _events = make_orchestrator(
        tmp_path,
        [
            {"tool": "slow", "arguments": {}},
            {"final": "Onay olmadığı için yapmadım."},
        ],
        approver=AutoApprover("deny"),
    )
    result = orch.run("riskli iş")
    assert result.history[0]["denied"] is True
    assert "onaylanmadı" in result.history[0]["output"]
    assert result.final == "Onay olmadığı için yapmadım."


def test_orchestrator_stops_at_step_limit(tmp_path):
    class LoopPlanner:
        def next_action(self, state):
            return {"tool": "echo", "arguments": {"text": "x"}}

    engine = GovernanceEngine(
        policy=Policy(mode="auto", allowed_roots=[str(tmp_path)]),
        approver=AutoApprover("allow"),
        audit=AuditLog(enabled=False),
        tools=echo_tools(),
    )
    result = orchestrator.Orchestrator(
        engine, LoopPlanner(), max_steps=2, use_langgraph=False
    ).run("döngü")
    assert result.steps == 2
    assert "Adım sınırına" in result.final


def test_orchestrator_handles_empty_goal(tmp_path):
    orch, _ = make_orchestrator(tmp_path, [])
    result = orch.run("   ")
    assert not result.ok
    assert "boş" in result.final


def test_extract_json_object_variants():
    assert orchestrator.extract_json_object('{"tool": "x"}') == {"tool": "x"}
    assert orchestrator.extract_json_object('```json\n{"final": "bitti"}\n```') == {"final": "bitti"}
    assert orchestrator.extract_json_object('Düşündüm: {"tool": "echo"} yeterli') == {"tool": "echo"}
    assert orchestrator.extract_json_object("JSON yok") is None


def test_prompt_planner_parses_model_reply():
    replies = ['{"thought": "oku", "tool": "echo", "arguments": {"text": "x"}}']

    def complete(prompt):
        assert "Hedef: test" in prompt
        assert "run_command(" in prompt
        return replies[0]

    planner = orchestrator.PromptPlanner(complete)
    action = planner.next_action({"goal": "test", "history": [], "steps": 0, "max_steps": 5})
    assert action["tool"] == "echo"
    assert action["arguments"] == {"text": "x"}


def test_prompt_planner_reports_garbage():
    planner = orchestrator.PromptPlanner(lambda prompt: "anlamadım")
    action = planner.next_action({"goal": "g", "history": []})
    assert "error" in action
    assert action["error"] == "planner_json"


# ---------------------------------------------------------------------------
# MCP server
# ---------------------------------------------------------------------------
def mcp_engine(tmp_path, approver=None):
    return GovernanceEngine(
        policy=Policy(mode="ask", allowed_roots=[str(tmp_path)]),
        approver=approver or AutoApprover("allow"),
        audit=AuditLog(enabled=False),
        tools=echo_tools(),
    )


def test_mcp_initialize_and_list_tools(tmp_path):
    engine = mcp_engine(tmp_path)
    init = mcp_server.handle(engine, {"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert init["result"]["serverInfo"]["name"] == "glassai-governance"
    assert init["result"]["capabilities"]["tools"] == {"listChanged": False}

    listing = mcp_server.handle(engine, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    names = {tool["name"] for tool in listing["result"]["tools"]}
    assert names == {"echo", "slow"}
    schema = [tool for tool in listing["result"]["tools"] if tool["name"] == "echo"][0]
    assert schema["inputSchema"]["properties"]["text"]["type"] == "string"


def test_mcp_tools_call_success(tmp_path):
    engine = mcp_engine(tmp_path)
    reply = mcp_server.handle(
        engine,
        {
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "echo", "arguments": {"text": "x"}},
        },
    )
    assert reply["result"]["content"][0]["text"] == "echo: x"
    assert reply["result"]["isError"] is False


def test_mcp_tools_call_denied_is_error(tmp_path):
    engine = mcp_engine(tmp_path, approver=AutoApprover("deny"))
    reply = mcp_server.handle(
        engine,
        {
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {"name": "slow", "arguments": {}},
        },
    )
    assert reply["result"]["isError"] is True
    assert "onaylanmadı" in reply["result"]["content"][0]["text"]


def test_mcp_unknown_method_and_bad_json(tmp_path):
    engine = mcp_engine(tmp_path)
    error = mcp_server.handle(engine, {"jsonrpc": "2.0", "id": 5, "method": "nope"})
    assert error["error"]["code"] == -32601

    reader = io.StringIO("{bozuk}\n")
    writer = io.StringIO()
    mcp_server.serve(engine, reader, writer)
    parsed = json.loads(writer.getvalue().strip())
    assert parsed["error"]["code"] == -32700


def test_mcp_notification_gets_no_reply(tmp_path):
    engine = mcp_engine(tmp_path)
    assert mcp_server.handle(
        engine, {"jsonrpc": "2.0", "method": "notifications/initialized"}
    ) is None


def test_mcp_serve_roundtrip(tmp_path):
    engine = mcp_engine(tmp_path)
    requests = [
        {"jsonrpc": "2.0", "id": 1, "method": "initialize"},
        {"jsonrpc": "2.0", "id": 2, "method": "tools/call",
         "params": {"name": "echo", "arguments": {"text": "a"}}},
    ]
    reader = io.StringIO("\n".join(json.dumps(item) for item in requests) + "\n")
    writer = io.StringIO()
    mcp_server.serve(engine, reader, writer)
    replies = [json.loads(line) for line in writer.getvalue().splitlines()]
    assert replies[0]["id"] == 1
    assert replies[1]["result"]["content"][0]["text"] == "echo: a"


# ---------------------------------------------------------------------------
# runtime
# ---------------------------------------------------------------------------
def test_missing_runtime_binary_is_reported():
    runtime = OpenCodeRuntime(command="definitely-not-installed-xyz")
    assert runtime.available() is False
    result = runtime.run("merhaba")
    assert result.ok is False
    assert "bulunamadı" in result.error


def test_runtime_is_disabled_by_default():
    settings = {"agent": {"runtime": {"enabled": False, "command": "opencode"}}}
    assert build_runtime(settings) is None


def test_runtime_argv_includes_model():
    runtime = OpenCodeRuntime(command="opencode", args="run", model="local/model")
    assert runtime.argv("selam") == ["opencode", "run", "--model", "local/model", "selam"]
