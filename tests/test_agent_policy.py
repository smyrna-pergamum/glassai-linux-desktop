import os

from glassai.agent import policy
from glassai.agent.tools import Tool


def make_tool(name="write_file", risk=policy.WRITE, path_args=("path",), **kwargs):
    return Tool(
        name,
        "test tool",
        risk,
        properties={"path": {"type": "string"}},
        path_args=path_args,
        checks_paths=True,
        handler=lambda args, ctx: "ok",
        **kwargs,
    )


def test_read_is_allowed_without_approval():
    decision = policy.Policy(mode="ask").evaluate(make_tool(risk=policy.READ))
    assert decision.allowed and not decision.requires_approval


def test_strict_mode_asks_even_for_reads():
    decision = policy.Policy(mode="strict").evaluate(make_tool(risk=policy.READ))
    assert decision.allowed and decision.requires_approval


def test_write_inside_root_asks_in_ask_mode(tmp_path):
    tool = make_tool()
    decision = policy.Policy(mode="ask", allowed_roots=[str(tmp_path)]).evaluate(
        tool, {"path": str(tmp_path / "a.txt")}
    )
    assert decision.allowed and decision.requires_approval
    assert decision.risk == policy.WRITE


def test_write_inside_root_runs_in_auto_mode(tmp_path):
    decision = policy.Policy(mode="auto", allowed_roots=[str(tmp_path)]).evaluate(
        make_tool(), {"path": str(tmp_path / "a.txt")}
    )
    assert decision.allowed and not decision.requires_approval


def test_write_outside_root_is_denied(tmp_path):
    outside = tmp_path.parent / "elsewhere.txt"
    decision = policy.Policy(mode="auto", allowed_roots=[str(tmp_path)]).evaluate(
        make_tool(), {"path": str(outside)}
    )
    assert decision.denied
    assert "dışında" in decision.reason


def test_prefix_sibling_is_not_inside_root(tmp_path):
    root = tmp_path / "data"
    sibling = tmp_path / "database"
    root.mkdir()
    sibling.mkdir()
    assert policy._within(str(root / "x"), str(root))
    assert not policy._within(str(sibling / "x"), str(root))


def test_sensitive_paths_are_never_read(tmp_path, monkeypatch):
    home = tmp_path / "home"
    (home / ".ssh").mkdir(parents=True)
    key = home / ".ssh" / "id_rsa"
    key.write_text("secret", "utf-8")
    monkeypatch.setenv("HOME", str(home))

    tool = make_tool("read_file", risk=policy.READ)
    decision = policy.Policy(mode="auto", allowed_roots=[str(home)]).evaluate(
        tool, {"path": str(key)}
    )
    assert decision.denied
    assert "hassas" in decision.reason


def test_destructive_command_is_escalated():
    pol = policy.Policy(mode="auto")
    risk, reasons = pol.scan_command("rm -rf / --no-preserve-root")
    assert risk == policy.DESTRUCTIVE
    assert reasons

    tool = make_tool("run_command", risk=policy.EXECUTE, path_args=())
    decision = pol.evaluate(tool, {"command": "rm -rf /"})
    assert decision.allowed and decision.requires_approval
    assert decision.risk == policy.DESTRUCTIVE


def test_sudo_escalates_to_system():
    risk, reasons = policy.Policy().scan_command("sudo systemctl restart ssh")
    assert risk == policy.SYSTEM
    assert "sudo" in " ".join(reasons)


def test_plain_command_stays_execute():
    risk, reasons = policy.Policy().scan_command("ls -la ~")
    assert risk == policy.EXECUTE
    assert reasons == []


def test_network_switch_denies_network_tools():
    tool = Tool("ping_host", "ping", policy.READ, network=True, handler=lambda a, c: "")
    decision = policy.Policy(allow_network=False).evaluate(tool)
    assert decision.denied
    assert "Ağ" in decision.reason


def test_describe_mentions_mode_and_roots():
    text = policy.Policy(mode="auto", allowed_roots=["/tmp"], dry_run=True).describe()
    assert "mod=auto" in text and "/tmp" in text and "dry-run" in text


def test_unknown_path_arguments_are_ignored(tmp_path):
    tool = make_tool(path_args=("path", "missing"))
    decision = policy.Policy(mode="auto", allowed_roots=[str(tmp_path)]).evaluate(
        tool, {"path": str(tmp_path / "ok.txt")}
    )
    assert decision.allowed
    assert os.path.exists(str(tmp_path))
