import os
import stat

import pytest

from glassai import config

MISSING = os.path.join(os.path.dirname(__file__), "_missing_", "settings.json")


@pytest.fixture()
def tmp_settings(tmp_path):
    return tmp_path / "config" / "settings.json"


def test_defaults_are_complete():
    settings = config.load_settings(MISSING)
    assert settings["ai"]["engine"] == "local"
    assert settings["ai"]["thinking"] is False
    assert settings["ai"]["providers"]["magnitude"]["base_url"].startswith(
        "http://127.0.0.1:10100"
    )
    assert settings["ai"]["providers"]["local"]["base_url"] == "http://127.0.0.1:11434/v1"
    assert {s["name"] for s in settings["ai"]["mcp"]["servers"]} == {
        "claude-code",
        "codex",
        "glassai-governance",
    }


def test_deep_merge_keeps_siblings():
    merged = config.deep_merge(
        {"ai": {"engine": "local", "mcp": {"enabled": True, "servers": []}}},
        {"ai": {"engine": "api"}},
    )
    assert merged["ai"]["engine"] == "api"
    assert merged["ai"]["mcp"]["enabled"] is True
    assert merged["ai"]["mcp"]["servers"] == []


def test_split_args_handles_quotes():
    assert config.split_args("-p --output-format json") == ["-p", "--output-format", "json"]
    assert config.split_args('--model "gpt 4"') == ["--model", "gpt 4"]
    assert config.split_args("") == []


def test_save_and_load_roundtrip(tmp_settings):
    settings = config.load_settings(str(tmp_settings))
    settings["ai"]["engine"] = "api"
    settings["ai"]["providers"]["api"]["api_key"] = "sk-test-123"
    config.save_settings(settings, str(tmp_settings))

    reloaded = config.load_settings(str(tmp_settings))
    assert reloaded["ai"]["engine"] == "api"
    assert reloaded["ai"]["providers"]["api"]["api_key"] == "sk-test-123"

    if os.name == "posix":
        mode = stat.S_IMODE(os.stat(tmp_settings).st_mode)
        assert mode == 0o600


def test_unknown_engine_falls_back(tmp_settings):
    settings = config.load_settings(str(tmp_settings))
    settings["ai"]["engine"] = "does-not-exist"
    config.save_settings(settings, str(tmp_settings))
    assert config.load_settings(str(tmp_settings))["ai"]["engine"] == "local"


def test_legacy_state_is_migrated(tmp_path):
    legacy = tmp_path / "state.json"
    legacy.write_text('{"dark_theme": false, "lang": "EN", "pinned": {"files": false}}', "utf-8")
    settings = config.load_settings(str(tmp_path / "settings.json"))
    assert settings["dark_theme"] is False
    assert settings["lang"] == "EN"
    assert settings["pinned"]["files"] is False


def test_enabled_mcp_servers():
    settings = config.load_settings(MISSING)
    servers = config.enabled_mcp_servers(settings)
    assert servers == []  # MCP is off by default (small local models)

    settings["ai"]["mcp"]["enabled"] = True
    names = [server["name"] for server in config.enabled_mcp_servers(settings)]
    assert "glassai-governance" in names
    assert "claude-code" not in names  # disabled by default
    assert "codex" not in names

    settings["ai"]["mcp"]["enabled"] = False
    assert config.enabled_mcp_servers(settings) == []


def test_provider_settings_points_at_selected_engine():
    settings = config.load_settings(MISSING)
    engine, provider = config.provider_settings(settings)
    assert engine == "local"
    assert provider["base_url"].endswith(":11434/v1")


def test_mcp_signature_changes_with_servers():
    settings = config.load_settings(MISSING)
    settings["ai"]["mcp"]["enabled"] = True
    first = config.mcp_signature(settings)
    settings["ai"]["mcp"]["servers"][0]["args"] = "mcp serve --verbose"
    assert config.mcp_signature(settings) != first
