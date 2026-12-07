"""OS-level agent stack for GlassAI Desktop.

Layers
------
``runtime``       external coding agent (OpenCode) for large code changes
``orchestrator``  LangGraph-compatible plan → act → observe state machine
``governance``    policy + approval + audit around every tool call
``tools``         the Linux system toolset
``mcp_server``    exposes governance as an MCP stdio server

Typical wiring::

    from glassai.agent import build_governance, build_orchestrator

    governance = build_governance(settings)
    result = build_orchestrator(settings, governance).run("Diski dolduran ne?")
"""

from __future__ import annotations

from ..config import agent_settings
from .approval import (
    ALLOW_ONCE,
    ALLOW_SESSION,
    DENY,
    ApprovalRequest,
    ApprovalResult,
    AutoApprover,
    CallbackApprover,
    TTYApprover,
    build_approver,
)
from .audit import AUDIT_FILE, AuditLog
from .governance import GovernanceEngine, ToolResult
from .orchestrator import Orchestrator, PromptPlanner, ScriptedPlanner, TaskResult
from .policy import Policy
from .runtime import OpenCodeRuntime, build_runtime, runtime_status

__all__ = [
    "ALLOW_ONCE",
    "ALLOW_SESSION",
    "DENY",
    "AUDIT_FILE",
    "ApprovalRequest",
    "ApprovalResult",
    "AuditLog",
    "AutoApprover",
    "CallbackApprover",
    "GovernanceEngine",
    "Orchestrator",
    "OpenCodeRuntime",
    "Policy",
    "PromptPlanner",
    "ScriptedPlanner",
    "TTYApprover",
    "TaskResult",
    "ToolResult",
    "build_approver",
    "build_governance",
    "build_orchestrator",
    "build_runtime",
    "runtime_status",
]


def build_policy(settings: dict, dry_run: bool | None = None) -> Policy:
    agent = agent_settings(settings)
    return Policy(
        mode=agent.get("mode", "ask"),
        allowed_roots=agent.get("allowed_roots"),
        allow_network=bool(agent.get("allow_network", True)),
        dry_run=bool(agent.get("dry_run", False)) if dry_run is None else dry_run,
        confirm_risks=agent.get("confirm_risks"),
    )


def build_governance(
    settings: dict,
    approver=None,
    on_event=None,
    dry_run: bool | None = None,
) -> GovernanceEngine:
    agent = agent_settings(settings)
    policy = build_policy(settings, dry_run=dry_run)
    audit = AuditLog(enabled=bool(agent.get("audit", True)))
    return GovernanceEngine(
        policy=policy,
        approver=approver or build_approver("deny"),
        audit=audit,
        dry_run=bool(policy.dry_run),
        on_event=on_event,
    )


def build_orchestrator(
    settings: dict,
    governance: GovernanceEngine,
    approver=None,
    on_event=None,
    max_steps: int | None = None,
    use_langgraph: bool = True,
) -> Orchestrator:
    from .orchestrator import build_planner

    agent = agent_settings(settings)
    planner = build_planner(settings)
    return Orchestrator(
        governance=governance,
        planner=planner,
        on_event=on_event,
        max_steps=max_steps or int(agent.get("max_steps", 12)),
        use_langgraph=use_langgraph,
    )
