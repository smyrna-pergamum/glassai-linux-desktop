"""Settings storage for GlassAI Desktop.

Everything the shell remembers lives in one JSON file:
``~/.config/glassai-desktop/settings.json`` (mode ``0600``, because it may hold
API keys).  The old ``state.json`` from 0.1.x is migrated automatically.
"""

from __future__ import annotations

import copy
import json
import os
import shlex
import sys

CONFIG_DIR = os.environ.get("GLASSAI_CONFIG_DIR") or os.path.expanduser(
    "~/.config/glassai-desktop"
)
SETTINGS_FILE = os.path.join(CONFIG_DIR, "settings.json")
LEGACY_STATE_FILE = os.path.join(CONFIG_DIR, "state.json")
NOTES_FILE = os.path.join(CONFIG_DIR, "notes.txt")

# Engine ids and the labels shown in the settings window.
ENGINE_CHOICES = [
    ("local", "Yerel model (Ollama / llama.cpp / LM Studio)"),
    ("magnitude", "Magnitude (yerel motor)"),
    ("api", "Uzak API (OpenAI uyumlu)"),
    ("claude", "Claude Code (CLI)"),
    ("codex", "OpenAI Codex (CLI)"),
]
ENGINE_IDS = [engine_id for engine_id, _label in ENGINE_CHOICES]
ENGINE_LABELS = dict(ENGINE_CHOICES)

DEFAULT_SETTINGS = {
    "dark_theme": True,
    "lang": "TR",
    "pinned": {"files": True, "browser": True, "notes": False, "settings": False},
    "window_geometry": {},
    "ai": {
        "engine": "local",
        "temperature": 0.7,
        "thinking": False,
        "request_timeout": 180,
        "system_prompt": (
            "Sen GlassAI masaüstü ortamının asistanısın. Kısa, net ve Türkçe yanıt ver. "
            "Gerektiğinde sana verilen araçları kullan ve sonucu özetle. "
            "Emin olmadığın bilgileri uydurma."
        ),
        "providers": {
            # Magnitude serves an OpenAI-compatible API on 127.0.0.1:10100.
            "magnitude": {
                "base_url": "http://127.0.0.1:10100/inference/v1",
                "model": "",
                "api_key": "",
            },
            # Ollama and LM Studio both speak OpenAI-compatible chat completions.
            "local": {
                "base_url": "http://127.0.0.1:11434/v1",
                "model": "",
                "api_key": "",
            },
            "api": {
                "base_url": "https://api.openai.com/v1",
                "model": "gpt-4o-mini",
                "api_key": "",
            },
            "claude": {
                "command": "claude",
                "args": "-p --output-format json",
                "model": "",
            },
            "codex": {
                "command": "codex",
                "args": "exec --skip-git-repo-check",
                "model": "",
            },
        },
        # MCP tool servers.  Tools are offered to the model of the
        # OpenAI-compatible engines (magnitude / local / api).
        "mcp": {
            # Off by default: small local models get slow with many tool schemas.
            "enabled": False,
            "servers": [
                {
                    # The governance engine ships with GlassAI: every agent
                    # action goes through policy, approval and the audit log.
                    "name": "glassai-governance",
                    "command": "glassai-agent",
                    "args": "mcp",
                    "enabled": True,
                },
                {
                    "name": "claude-code",
                    "command": "claude",
                    "args": "mcp serve",
                    "enabled": False,
                },
                {
                    "name": "codex",
                    "command": "codex",
                    "args": "mcp-server",
                    "enabled": False,
                },
            ],
        },
    },
    # ------------------------------------------------------------------
    # OS-level agent
    # ------------------------------------------------------------------
    "agent": {
        "enabled": True,
        # "auto"  : read-only tools run without asking
        # "ask"   : anything above "read" needs approval
        # "strict": every tool call needs approval
        "mode": "ask",
        "max_steps": 12,
        "command_timeout": 120,
        # Writes are limited to these roots (``~`` is expanded at runtime).
        "allowed_roots": ["~", "/tmp", "/var/tmp"],
        "allow_network": True,
        # Dry-run shows what would happen without touching the system.
        "dry_run": False,
        "audit": True,
        # Runtime layer: an external coding agent used for multi-file work.
        "runtime": {
            "command": "opencode",
            "args": "run",
            "enabled": False,
        },
        # Require confirmation for these risk levels even in "auto" mode.
        "confirm_risks": ["write", "execute", "system", "destructive"],
    },
}


def deep_merge(base: dict, override: dict) -> dict:
    """Recursively merge ``override`` into ``base`` and return a new dict."""
    result = copy.deepcopy(base)
    for key, value in (override or {}).items():
        if isinstance(value, dict) and isinstance(result.get(key), dict):
            result[key] = deep_merge(result[key], value)
        else:
            result[key] = copy.deepcopy(value)
    return result


def split_args(text: str | list | None) -> list[str]:
    """Turn a command-line string into an argument list (shlex aware)."""
    if not text:
        return []
    if isinstance(text, (list, tuple)):
        return [str(part) for part in text]
    try:
        return shlex.split(str(text), posix=True)
    except ValueError:
        return str(text).split()


def load_settings(path: str | None = None) -> dict:
    """Load settings, filling in defaults and migrating the 0.1.x state file."""
    path = path or SETTINGS_FILE
    settings = copy.deepcopy(DEFAULT_SETTINGS)

    legacy_path = os.path.join(os.path.dirname(path), "state.json")
    legacy = _read_json(legacy_path)
    if legacy:
        settings = deep_merge(
            settings,
            {key: legacy[key] for key in ("dark_theme", "lang", "pinned") if key in legacy},
        )

    stored = _read_json(path)
    if stored:
        settings = deep_merge(settings, stored)

    if settings["ai"].get("engine") not in ENGINE_IDS:
        settings["ai"]["engine"] = "local"
    return settings


def _read_json(path: str) -> dict:
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError) as err:
        print(f"[GlassAI] {path} okunamadı: {err}", file=sys.stderr)
        return {}


def save_settings(settings: dict, path: str | None = None) -> None:
    """Write settings atomically with ``0600`` permissions (may contain keys)."""
    path = path or SETTINGS_FILE
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp_path = f"{path}.tmp"
    payload = json.dumps(settings, ensure_ascii=False, indent=2) + "\n"

    fd = os.open(tmp_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(payload)
        os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, path)
    except Exception:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise


def provider_settings(settings: dict) -> tuple[str, dict]:
    """Return ``(engine_id, provider_dict)`` for the selected AI engine."""
    ai = settings.get("ai", {})
    engine = ai.get("engine", "local")
    provider = copy.deepcopy(ai.get("providers", {}).get(engine, {}))
    return engine, provider


def enabled_mcp_servers(settings: dict) -> list[dict]:
    """Return the enabled MCP servers with an already split ``args`` list."""
    mcp = settings.get("ai", {}).get("mcp", {})
    if not mcp.get("enabled", True):
        return []
    servers = []
    for server in mcp.get("servers", []):
        if not server.get("enabled", True):
            continue
        command = (server.get("command") or "").strip()
        if not command:
            continue
        servers.append(
            {
                "name": (server.get("name") or command).strip() or command,
                "command": command,
                "args": split_args(server.get("args")),
            }
        )
    return servers


def mcp_signature(settings: dict) -> str:
    """Stable signature used to know when MCP sessions must be restarted."""
    servers = enabled_mcp_servers(settings)
    return json.dumps(servers, sort_keys=True, ensure_ascii=False)


def engine_label(settings: dict) -> str:
    engine = settings.get("ai", {}).get("engine", "local")
    return ENGINE_LABELS.get(engine, engine)


def agent_settings(settings: dict) -> dict:
    """Agent defaults merged with whatever the user stored."""
    stored = settings.get("agent") if isinstance(settings, dict) else None
    return deep_merge(DEFAULT_SETTINGS["agent"], stored or {})
