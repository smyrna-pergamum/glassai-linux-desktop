"""The Agent Orchestrator: a LangGraph state machine over plan → act → observe.

Graph::

    plan ──(final)──> final ──> END
      │
      └──(tool)──> act ──> plan

Each ``act`` goes through :class:`~glassai.agent.governance.GovernanceEngine`,
so policy, approval and audit apply no matter which model planned the step.
The planner is pluggable: a local Magnitude model, a hosted API, Claude Code,
Codex, or a scripted planner in tests.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field

from . import tools as tool_module
from .graph import backend as graph_backend
from .governance import GovernanceEngine, summarize

MAX_OBSERVATION = 2500

PLANNER_SYSTEM = """Sen GlassAI'nin sistem ajanısın: Linux masaüstünde gerçek görevler yürütürsün.
Amacın kullanıcının hedefini en az adımda, güvenli biçimde tamamlamak.

Kurallar:
- Her yanıtta YALNIZCA tek bir JSON nesnesi döndür, başka metin yazma.
- Bir araç çağıracaksan: {"thought": "kısa gerekçe", "tool": "araç_adı", "arguments": {...}}
- İş bittiyse: {"thought": "kısa gerekçe", "final": "kullanıcıya Türkçe, net sonuç"}
- Aynı başarısız çağrıyı tekrarlama; hatayı oku, farklı yol dene.
- Onay reddedilirse ("onaylanmadı") ısrar etme; güvenli alternatif öner ya da final ver.
- Okuma araçlarıyla önce durumu incele, sonra değişiklik yap.
- Uydurma dosya/çıktı yok; yalnızca araç sonuçlarına dayan.

Araçlar (ad(argümanlar) [risk]: açıklama):
{catalog}
"""


# ---------------------------------------------------------------------------
# result
# ---------------------------------------------------------------------------
@dataclass
class TaskResult:
    goal: str
    final: str = ""
    ok: bool = False
    steps: int = 0
    history: list[dict] = field(default_factory=list)
    backend: str = "builtin"
    runtime: str = "planner"
    error: str = ""

    def as_text(self) -> str:
        lines = [self.final or self.error or "(sonuç yok)"]
        if self.history:
            lines.append(f"\n— {self.steps} adım · {self.backend} —")
            for step in self.history[-8:]:
                mark = "✓" if step.get("ok") else "✗"
                lines.append(f"{mark} {step.get('tool')}: {str(step.get('output', ''))[:160]}")
        return "\n".join(lines)


# ---------------------------------------------------------------------------
# planners
# ---------------------------------------------------------------------------
class ScriptedPlanner:
    """Deterministic planner used by tests and ``--script`` runs."""

    def __init__(self, actions: list[dict]) -> None:
        self.actions = list(actions)
        self.index = 0

    def next_action(self, state: dict) -> dict:
        if self.index >= len(self.actions):
            return {"final": "Bitti."}
        action = dict(self.actions[self.index])
        self.index += 1
        return action


def extract_json_object(text: str) -> dict | None:
    """Find the first JSON object in a model reply, tolerating code fences."""
    text = (text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\s*", "", text)
        text = re.sub(r"\s*```$", "", text).strip()
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else None
    except ValueError:
        pass

    depth = 0
    start = -1
    in_string = False
    escape = False
    for index, char in enumerate(text):
        if in_string:
            if escape:
                escape = False
            elif char == "\\":
                escape = True
            elif char == '"':
                in_string = False
            continue
        if char == '"':
            in_string = True
        elif char == "{":
            if depth == 0:
                start = index
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0 and start >= 0:
                candidate = text[start : index + 1]
                try:
                    parsed = json.loads(candidate)
                except ValueError:
                    start = -1
                    continue
                if isinstance(parsed, dict):
                    return parsed
    return None


class PromptPlanner:
    """Planner driven by any text-completion function."""

    def __init__(self, complete, max_history: int = 14) -> None:
        self.complete = complete
        self.max_history = max_history
        self._system = PLANNER_SYSTEM.replace("{catalog}", tool_module.catalog_text())

    def _prompt(self, state: dict) -> str:
        lines = [
            self._system,
            "",
            f"Hedef: {state.get('goal', '')}",
        ]
        if state.get("context"):
            lines.append(f"Bağlam: {state['context']}")
        lines.append(f"Adım: {state.get('steps', 0)}/{state.get('max_steps', 12)}")
        history = state.get("history") or []
        if history:
            lines.append("\nŞimdiye kadar:")
            for entry in history[-self.max_history:]:
                status = "başarılı" if entry.get("ok") else "başarısız"
                lines.append(
                    f"- {entry.get('tool')} ({status}): "
                    f"{str(entry.get('output', ''))[:1200]}"
                )
        else:
            lines.append("\nHenüz araç çağrısı yok. İlk adımı planla.")
        lines.append("\nŞimdi tek JSON nesnesi döndür:")
        return "\n".join(lines)

    def next_action(self, state: dict) -> dict:
        try:
            reply = self.complete(self._prompt(state))
        except Exception as err:
            return {"final": f"Planlayıcı hatası: {err}", "error": str(err)}
        action = extract_json_object(reply)
        if action is None:
            return {
                "final": f"Planlayıcı geçerli JSON döndürmedi: {str(reply)[:400]}",
                "error": "planner_json",
            }
        return action


def build_planner(settings: dict, complete=None):
    """Return a planner for the configured engine.

    ``complete`` overrides the model call (tests, custom runtimes).
    """
    if complete is None:
        complete = build_completer(settings)
    return PromptPlanner(complete)


def build_completer(settings: dict):
    """Adapt the configured AI engine to a ``text -> text`` function."""
    from ..ai import CLIProvider, OpenAICompatProvider
    from ..config import provider_settings

    engine, provider = provider_settings(settings)
    ai = settings.get("ai", {})
    temperature = float(ai.get("temperature", 0.2) or 0.2)

    if engine in ("claude", "codex"):
        cli = CLIProvider(
            label="Claude Code" if engine == "claude" else "OpenAI Codex",
            command=provider.get("command", ""),
            args=provider.get("args", ""),
            model=provider.get("model", ""),
            timeout=float(ai.get("request_timeout", 300) or 300),
        )

        def complete_cli(prompt: str) -> str:
            return cli.ask(prompt)

        return complete_cli

    http = OpenAICompatProvider(
        base_url=provider.get("base_url", ""),
        model=provider.get("model", ""),
        api_key=provider.get("api_key", ""),
        temperature=temperature,
        timeout=float(ai.get("request_timeout", 180) or 180),
        thinking=bool(ai.get("thinking", False)) or engine != "local",
    )

    def complete_http(prompt: str) -> str:
        message = http.chat([{"role": "user", "content": prompt}])
        return message.get("content") or ""

    return complete_http


# ---------------------------------------------------------------------------
# orchestrator
# ---------------------------------------------------------------------------
class Orchestrator:
    def __init__(
        self,
        governance: GovernanceEngine,
        planner,
        on_event=None,
        max_steps: int = 12,
        use_langgraph: bool = True,
        context: str = "",
    ) -> None:
        self.governance = governance
        self.planner = planner
        self.on_event = on_event or (lambda *_args: None)
        self.max_steps = max(1, int(max_steps))
        self.use_langgraph = use_langgraph
        self.context = context
        self.cancelled = False
        self.governance.on_event = self._on_governance_event

    def cancel(self) -> None:
        """Ask the graph to stop before the next step."""
        self.cancelled = True

    # -- events ------------------------------------------------------------
    def _emit(self, kind: str, payload) -> None:
        try:
            self.on_event(kind, payload)
        except Exception:
            pass

    def _on_governance_event(self, kind: str, payload: dict) -> None:
        self._emit(f"tool_{kind}", payload)

    # -- graph nodes -------------------------------------------------------
    def _node_plan(self, state: dict) -> dict:
        if self.cancelled:
            note = "Kullanıcı görevi durdurdu."
            return {"action": {"final": note}, "final": note}
        if state.get("error"):
            return {"action": {"final": state["error"]}, "final": state["error"]}
        if state.get("steps", 0) >= state.get("max_steps", self.max_steps):
            note = (
                f"Adım sınırına ({state.get('max_steps')}) ulaşıldı. "
                "Son gözlemler yukarıda; hedefi daraltıp yeniden deneyin."
            )
            return {"action": {"final": note}, "final": note}
        action = self.planner.next_action(state) or {}
        thought = str(action.get("thought") or "").strip()
        if thought:
            self._emit("thought", thought)
        if action.get("error") and not action.get("tool"):
            return {"action": {"final": str(action.get("final") or action["error"])}}
        return {"action": action}

    def _route(self, state: dict) -> str:
        action = state.get("action") or {}
        if action.get("final") is not None:
            return "final"
        if action.get("tool"):
            return "act"
        return "final"

    def _node_act(self, state: dict) -> dict:
        action = state.get("action") or {}
        name = str(action.get("tool") or "")
        arguments = action.get("arguments") or {}
        if not isinstance(arguments, dict):
            arguments = {}
        self._emit("plan", {
            "tool": name,
            "arguments": arguments,
            "summary": summarize(name, arguments),
        })
        result = self.governance.call(name, arguments)
        entry = {
            "tool": name,
            "arguments": arguments,
            "output": _compact(result.output),
            "ok": result.ok and not result.denied,
            "risk": result.risk,
            "denied": result.denied,
        }
        history = list(state.get("history") or [])
        history.append(entry)
        self._emit("observation", entry)
        return {
            "history": history,
            "steps": int(state.get("steps", 0)) + 1,
            "action": None,
        }

    def _node_final(self, state: dict) -> dict:
        action = state.get("action") or {}
        final = action.get("final")
        if final is None:
            final = state.get("final") or "Tamamlandı."
        final = str(final)
        self._emit("final", final)
        return {"final": final}

    # -- public API --------------------------------------------------------
    def run(self, goal: str) -> TaskResult:
        goal = (goal or "").strip()
        if not goal:
            return TaskResult(goal, final="Hedef boş.", ok=False, error="hedef boş")

        StateGraph, END, backend_name = graph_backend(prefer_langgraph=self.use_langgraph)

        state = {
            "goal": goal,
            "context": self.context,
            "history": [],
            "steps": 0,
            "max_steps": self.max_steps,
            "action": None,
            "final": "",
            "error": "",
        }

        try:
            builder = StateGraph(dict)
            builder.add_node("plan", self._node_plan)
            builder.add_node("act", self._node_act)
            builder.add_node("final", self._node_final)
            builder.set_entry_point("plan")
            builder.add_conditional_edges(
                "plan", self._route, {"act": "act", "final": "final"}
            )
            builder.add_edge("act", "plan")
            builder.add_edge("final", END)
            app = builder.compile()

            self._emit("start", {"goal": goal, "backend": backend_name})
            result_state = app.invoke(state)
        except Exception as err:
            if backend_name != "builtin":
                # LangGraph missing a feature or returning an unexpected type:
                # fall back to the built-in runner for this task.
                self._emit("warning", f"LangGraph başarısız ({err}); yerleşik grafik kullanılıyor.")
                StateGraph, END, backend_name = graph_backend(prefer_langgraph=False)
                app = self._compile_builtin(StateGraph, END)
                result_state = app.invoke(state)
            else:
                self._emit("error", str(err))
                return TaskResult(goal, error=str(err), backend=backend_name)

        final = str(result_state.get("final") or "")
        history = result_state.get("history") or []
        ok = bool(final) and not result_state.get("error")
        return TaskResult(
            goal=goal,
            final=final,
            ok=ok,
            steps=int(result_state.get("steps", 0)),
            history=history,
            backend=backend_name,
            error=str(result_state.get("error") or ""),
        )

    def _compile_builtin(self, StateGraph, END):
        builder = StateGraph(dict)
        builder.add_node("plan", self._node_plan)
        builder.add_node("act", self._node_act)
        builder.add_node("final", self._node_final)
        builder.set_entry_point("plan")
        builder.add_conditional_edges("plan", self._route, {"act": "act", "final": "final"})
        builder.add_edge("act", "plan")
        builder.add_edge("final", END)
        return builder.compile()


def _compact(text: str) -> str:
    text = text or ""
    return text if len(text) <= MAX_OBSERVATION else text[:MAX_OBSERVATION] + "…"
