"""A tiny state-graph runner with the LangGraph API subset we use.

The orchestrator is written against ``StateGraph`` / ``END`` / ``compile()`` /
``invoke()``.  When the real `langgraph <https://github.com/langchain-ai/langgraph>`_
package is installed we use it; otherwise this dependency-free implementation
runs the same graph.  Nodes are callables ``state -> dict`` and conditional
edges are callables ``state -> str``, which is exactly LangGraph's contract.

    graph = StateGraph(dict)
    graph.add_node("plan", plan)
    graph.add_conditional_edges("plan", route, {"act": "act", "end": END})
    graph.set_entry_point("plan")
    app = graph.compile()
    app.invoke({"goal": "..."})
"""

from __future__ import annotations

from typing import Any, Callable

END = "__end__"
START = "__start__"


class GraphError(RuntimeError):
    pass


class CompiledGraph:
    def __init__(self, nodes, edges, conditional, entry: str, max_steps: int = 50) -> None:
        self.nodes = nodes
        self.edges = edges
        self.conditional = conditional
        self.entry = entry
        self.max_steps = max_steps

    def _next(self, node: str, state: dict) -> str:
        if node in self.conditional:
            router, mapping = self.conditional[node]
            target = router(state)
            if mapping:
                target = mapping.get(target, target)
            if not isinstance(target, str):
                raise GraphError(f"'{node}' yönlendiricisi metin döndürmedi: {target!r}")
            return target
        return self.edges.get(node, END)

    def invoke(self, state: dict, config: dict | None = None) -> dict:
        config = config or {}
        max_steps = int(config.get("recursion_limit") or self.max_steps)
        current = config.get("entry") or self.entry
        if not current:
            raise GraphError("Giriş düğümü tanımlı değil (set_entry_point).")

        merged = dict(state)
        visits: dict[str, int] = {}
        for _step in range(max_steps):
            if current == END:
                return merged
            node = self.nodes.get(current)
            if node is None:
                raise GraphError(f"Bilinmeyen düğüm: {current}")
            visits[current] = visits.get(current, 0) + 1
            if visits[current] > max_steps:
                raise GraphError(f"'{current}' düğümünde döngü tespit edildi.")
            update = node(merged)
            if update is None:
                update = {}
            if not isinstance(update, dict):
                raise GraphError(f"'{current}' düğümü dict döndürmedi: {type(update).__name__}")
            merged.update(update)
            current = self._next(current, merged)
        raise GraphError(f"Graf {max_steps} adımda bitmedi (son düğüm: {current}).")


class StateGraph:
    """Minimal LangGraph-compatible builder."""

    def __init__(self, state_type: Any = dict) -> None:
        self.state_type = state_type
        self.nodes: dict[str, Callable[[dict], dict]] = {}
        self.edges: dict[str, str] = {}
        self.conditional: dict[str, tuple[Callable[[dict], str], dict | None]] = {}
        self.entry: str | None = None

    def add_node(self, name: str, action: Callable[[dict], dict]) -> "StateGraph":
        if name in (END, START):
            raise GraphError(f"'{name}' ayrılmış bir düğüm adı.")
        self.nodes[name] = action
        return self

    def add_edge(self, source: str, target: str) -> "StateGraph":
        self.edges[source] = target
        return self

    def add_conditional_edges(
        self,
        source: str,
        router: Callable[[dict], str],
        mapping: dict | None = None,
    ) -> "StateGraph":
        self.conditional[source] = (router, mapping)
        self.edges.pop(source, None)
        return self

    def set_entry_point(self, name: str) -> "StateGraph":
        self.entry = name
        return self

    def compile(self) -> CompiledGraph:
        return CompiledGraph(self.nodes, self.edges, self.conditional, self.entry or "")


def load_langgraph():
    """Return ``(StateGraph, END)`` from the real package, or ``(None, END)``."""
    try:
        from langgraph.graph import END as LG_END  # type: ignore
        from langgraph.graph import StateGraph as LGStateGraph  # type: ignore

        return LGStateGraph, LG_END
    except Exception:
        return None, END


def backend(prefer_langgraph: bool = True):
    """Pick LangGraph when available, else the built-in runner.

    Returns ``(StateGraph, END, backend_name)``.
    """
    if prefer_langgraph:
        real, end = load_langgraph()
        if real is not None:
            return real, end, "langgraph"
    return StateGraph, END, "builtin"
