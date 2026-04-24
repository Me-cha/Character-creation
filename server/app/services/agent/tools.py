"""Tool registry for the Post Creator agent.

Each tool wraps an existing service. The registry advertises JSON Schemas to
the LLM (via OpenRouter ``tools`` param) and dispatches tool calls to async
handlers. Handlers return JSON-serializable dicts; artifacts are stored on
``AgentStepState`` by the loop, not by the handler.
"""

from __future__ import annotations

import inspect
from dataclasses import dataclass
from typing import Any, Awaitable, Callable


ToolHandler = Callable[[dict[str, Any], "ToolContext"], Awaitable[dict[str, Any]]]


@dataclass
class ToolContext:
    """Runtime context passed to every tool handler.

    Tools use this to reach shared resources (DB, settings, current run)
    without import cycles on the loop module.
    """

    run_id: str
    session_id: str
    character_id: str | None
    llm_provider_id: str
    llm_model_id: str
    api_key: str


@dataclass
class AgentTool:
    name: str
    description: str
    parameters: dict[str, Any]  # JSON Schema for function args
    handler: ToolHandler
    side_effect: bool = False  # True = produces persisted artifacts / costs
    # planner_visible=False hides the tool from plan_run so the model can't
    # invoke generation/composition eagerly during planning. It's still
    # invokable during execute_plan which dispatches deterministically.
    planner_visible: bool = True

    def to_openai_schema(self) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": self.parameters,
            },
        }


class ToolRegistry:
    def __init__(self) -> None:
        self._tools: dict[str, AgentTool] = {}

    def register(self, tool: AgentTool) -> None:
        self._tools[tool.name] = tool

    def get(self, name: str) -> AgentTool | None:
        return self._tools.get(name)

    def schemas(self, only: list[str] | None = None) -> list[dict[str, Any]]:
        names = only or list(self._tools.keys())
        return [self._tools[n].to_openai_schema() for n in names if n in self._tools]

    def planner_schemas(self) -> list[dict[str, Any]]:
        return [
            tool.to_openai_schema()
            for tool in self._tools.values()
            if tool.planner_visible
        ]

    async def call(
        self,
        name: str,
        args: dict[str, Any],
        ctx: ToolContext,
    ) -> dict[str, Any]:
        tool = self._tools.get(name)
        if not tool:
            raise KeyError(f"Unknown tool '{name}'")
        result = tool.handler(args, ctx)
        if inspect.isawaitable(result):
            return await result
        return result


# Global registry; populated lazily by register_default_tools() so that
# handler imports can happen without circular-import pain.
registry = ToolRegistry()


def register_default_tools() -> ToolRegistry:
    """Import and register the built-in agent tools.

    Handlers are deliberately kept in separate modules so each tool stays
    testable in isolation.
    """

    from .handlers import character, generation, orchestration, references

    character.register(registry)
    references.register(registry)
    generation.register(registry)
    orchestration.register(registry)
    return registry
