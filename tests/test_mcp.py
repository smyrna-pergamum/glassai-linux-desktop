import sys

import pytest

from glassai import mcp

FAKE_SERVER = str(__import__("pathlib").Path(__file__).with_name("fake_mcp_server.py"))


def make_client(name="fake"):
    return mcp.MCPClient(name, sys.executable, [FAKE_SERVER])


def test_initialize_and_list_tools():
    client = make_client()
    try:
        client.start(timeout=20)
        names = [tool["name"] for tool in client.list_tools()]
        assert names == ["echo", "fail"]
    finally:
        client.close()


def test_call_tool_echo():
    client = make_client()
    try:
        client.start(timeout=20)
        assert client.call_tool("echo", {"text": "merhaba"}) == "echo: merhaba"
    finally:
        client.close()


def test_call_tool_error_result_is_reported():
    client = make_client()
    try:
        client.start(timeout=20)
        assert "ARAÇ HATASI" in client.call_tool("fail", {})
    finally:
        client.close()


def test_unknown_tool_raises():
    client = make_client()
    try:
        client.start(timeout=20)
        with pytest.raises(mcp.MCPError):
            client.call_tool("nope", {})
    finally:
        client.close()


def test_missing_binary_is_reported():
    client = mcp.MCPClient("ghost", "definitely-not-a-real-binary-xyz")
    with pytest.raises(mcp.MCPError):
        client.start(timeout=5)
    client.close()


def test_toolbox_definitions_and_calls():
    toolbox = mcp.MCPToolbox([{"name": "fake", "command": sys.executable, "args": [FAKE_SERVER]}])
    try:
        toolbox.open()
        assert toolbox.errors == []
        definitions = toolbox.tool_definitions()
        names = [definition["function"]["name"] for definition in definitions]
        assert "fake__echo" in names
        assert toolbox.call("fake__echo", {"text": "x"}) == "echo: x"
        assert "Bilinmeyen" in toolbox.call("missing__tool", {})
    finally:
        toolbox.close()
