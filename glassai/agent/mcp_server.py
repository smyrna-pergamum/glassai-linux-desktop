"""MCP server exposing the governed toolset (the "Governance engine (MCP)" layer).

Run it as a stdio MCP server::

    glassai-agent mcp

or point any MCP client at ``python3 -m glassai.agent mcp``.  Models connected to
it can only act through :class:`~glassai.agent.governance.GovernanceEngine`, so
every call still passes through policy, approval and the audit log.

Protocol: JSON-RPC 2.0, newline-delimited, MCP revision 2024-11-05.
"""

from __future__ import annotations

import json
import sys

from .. import __version__
from .governance import GovernanceEngine

PROTOCOL_VERSION = "2024-11-05"
SERVER_NAME = "glassai-governance"


def _schema_for(tool) -> dict:
    payload = tool.schema()["function"]
    return {
        "name": payload["name"],
        "description": payload["description"],
        "inputSchema": payload["parameters"],
    }


def _response(request_id, result) -> dict:
    return {"jsonrpc": "2.0", "id": request_id, "result": result}


def _error(request_id, code: int, message: str) -> dict:
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


def handle(engine: GovernanceEngine, message: dict) -> dict | None:
    """Handle one JSON-RPC message; ``None`` means it was a notification."""
    if not isinstance(message, dict):
        return _error(None, -32600, "geçersiz istek")

    request_id = message.get("id")
    method = message.get("method")
    params = message.get("params") or {}

    if request_id is None and method and method.startswith("notifications/"):
        return None

    if method == "initialize":
        return _response(
            request_id,
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": SERVER_NAME, "version": __version__},
                "instructions": (
                    "GlassAI governance server. Every tool call is policy-checked, "
                    "may require approval and is written to ~/.local/state/glassai/audit.jsonl."
                ),
            },
        )

    if method == "ping":
        return _response(request_id, {})

    if method == "tools/list":
        return _response(
            request_id, {"tools": [_schema_for(tool) for tool in engine.tools.values()]}
        )

    if method == "tools/call":
        name = params.get("name")
        arguments = params.get("arguments") or {}
        if not isinstance(arguments, dict):
            return _error(request_id, -32602, "arguments bir nesne olmalı")
        if not name:
            return _error(request_id, -32602, "araç adı eksik")
        result = engine.call(str(name), arguments)
        return _response(
            request_id,
            {
                "content": [{"type": "text", "text": result.output}],
                "isError": result.denied or not result.ok,
                "structuredContent": result.as_dict(),
            },
        )

    if method in ("resources/list", "prompts/list"):
        return _response(request_id, {"resources": []} if method.startswith("resources") else {"prompts": []})

    return _error(request_id, -32601, f"bilinmeyen yöntem: {method}")


def serve(engine: GovernanceEngine, reader, writer) -> None:
    """Blocking stdio loop; ``reader``/``writer`` are text streams."""
    for raw in reader:
        line = raw.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except ValueError:
            writer.write(json.dumps(_error(None, -32700, "JSON çözümlenemedi")) + "\n")
            writer.flush()
            continue

        if isinstance(message, list):  # JSON-RPC batch
            replies = [reply for reply in (handle(engine, item) for item in message) if reply]
            if replies:
                writer.write(json.dumps(replies, ensure_ascii=False) + "\n")
                writer.flush()
            continue

        reply = handle(engine, message)
        if reply is not None:
            writer.write(json.dumps(reply, ensure_ascii=False) + "\n")
            writer.flush()


def main(argv: list[str] | None = None) -> int:
    """Entry point for ``glassai-agent mcp``."""
    import logging
    import os

    from ..config import agent_settings, load_settings
    from .approval import build_approver
    from .audit import AuditLog
    from .policy import Policy

    settings = load_settings()
    agent = agent_settings(settings)
    approver_kind = os.environ.get("GLASSAI_AGENT_APPROVER") or agent.get(
        "mcp_approver", "deny"
    )
    policy = Policy(
        mode=os.environ.get("GLASSAI_AGENT_MODE") or agent.get("mode", "ask"),
        allowed_roots=agent.get("allowed_roots"),
        allow_network=bool(agent.get("allow_network", True)),
        dry_run=bool(agent.get("dry_run", False)),
        confirm_risks=agent.get("confirm_risks"),
    )
    engine = GovernanceEngine(
        policy=policy,
        approver=build_approver(approver_kind),
        audit=AuditLog(enabled=bool(agent.get("audit", True))),
        dry_run=bool(agent.get("dry_run", False)),
    )
    if approver_kind not in ("allow", "auto", "unattended", "tty", "terminal"):
        logging.getLogger("glassai.mcp").warning(
            "MCP onayı kapalı: yalnızca %s düzeyi otomatik çalışır "
            "(GLASSAI_AGENT_APPROVER=allow ile açın).",
            policy.mode,
        )
    try:
        serve(engine, sys.stdin, sys.stdout)
    except KeyboardInterrupt:
        return 130
    return 0


if __name__ == "__main__":
    sys.exit(main())
