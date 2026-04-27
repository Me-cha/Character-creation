"""ReAct-style agent loop.

Phase 0 ships the skeleton: plan-only mode via OpenRouter tool calling with
an empty tool registry. Subsequent phases fill in:

- Phase 1: reference-ingest + dataset-picker tools.
- Phase 2: PLAN node consumes tools and emits a ``PostRunPlan``.
- Phase 3: EXECUTE node iterates plan steps via :func:`execute_plan`.

The public surface is intentionally small so the router can call it from
background tasks without reaching into loop internals.
"""

from __future__ import annotations

import json
import logging
import time
from datetime import datetime
from typing import Any, AsyncIterator, Callable, Awaitable

from ...clients.openrouter import openrouterClient
from ...config import get_settings
from ...models.common import now_utc
from .runtime import RefResolutionError, derive_dependencies, resolve_refs
from .schemas import (
    DEFAULT_AGENT_LLM_MODEL,
    AgentEvent,
    AgentStep,
    AgentStepState,
    PostRunPlan,
)
from .tools import ToolContext, ToolRegistry, registry as default_registry

logger = logging.getLogger(__name__)


EventSink = Callable[[AgentEvent], Awaitable[None]]


AGENT_SYSTEM_PROMPT = """You are the Post Creator planner for AI Persona Studio.

You DO NOT run image, video, audio, or speech generation yourself. You only
research and then return a plan. The server will execute the plan
deterministically and assemble the final post package.

Available planning tools (read-only / research):
- resolve_character_context, list_generation_options, list_dataset_shots, select_dataset_references
- ingest_reference_url, download_reference_media, analyze_reference_images
- enhance_prompt, ask_user

Workflow:
1. If a characterId is provided, call resolve_character_context first.
2. Call ingest_reference_url for every https link in the user message.
3. If useful, download_reference_media into the run's refs/ folder and/or
   analyze_reference_images to extract composition, palette, lighting.
4. Call select_dataset_references to pick identity anchors from the character's
   dataset (always prefer these over external URLs for likeness).
5. Before you lock provider/model choices for image, video, audio, or speech
    steps, call list_generation_options for the relevant service unless the user
    explicitly constrained the provider/model and it already fits the brief.
5. Before you lock a plan, ask a concise clarifying question with ask_user when
    the brief is still missing a key creative choice such as mood, setting,
    camera treatment, motion style, or output intent. Do not jump straight to a
    default-heavy plan when the latest user turn is still underspecified.
5. When research is complete, respond with a SINGLE assistant message
   containing strict JSON only:

   {"plan": {
     "goal": "...",
     "deliverable": "post | reel | story | carousel | video",
     "aspectRatio": "...",
     "durationSec": <number or null>,
     "caption": "...",
     "hashtags": ["..."],
     "voiceoverScript": "...",
     "steps": [
       {"id": "img1", "tool": "generate_image", "description": "...",
        "args": {"prompt": "...", "providerId": "...", "modelId": "...",
                 "referenceImages": ["..."], "aspectRatio": "..."}},
       {"id": "vid1", "tool": "generate_video", "description": "...",
        "dependsOn": ["img1"],
        "args": {"prompt": "...", "providerId": "...", "modelId": "...",
                 "generationType": "image-to-video",
                 "durationSec": 5,
                 "referenceImages": ["$ref{img1.artifacts[0].url}"]}},
       {"id": "assemble", "tool": "compose_post_package", "dependsOn": ["vid1"],
        "args": {"deliverable": "reel",
                 "media": [{"kind": "video",
                            "url": "$ref{vid1.artifacts[0].url}"}],
                 "caption": "...", "hashtags": ["..."]}}
     ]
   }}

Rules:
- Treat this as an ongoing conversation, not a form. Reuse the transcript
    context instead of repeating generic confirmation language.
- Prefer asking for the missing creative decision itself rather than asking the
    user to approve a bundle of defaults.
- Chain steps with $ref{step_id.artifacts[0].url} or
  $ref{step_id.result.picks[*].imageUrl} so later tools consume earlier outputs.
- Always include a final compose_post_package step that references the real
  generated media via $ref bindings (never invent URLs).
- Honor the character's postDefaults (provider+model, voiceId, loraUrls,
    defaultAspectRatio, defaultVideoGenerationType). Don't re-ask for anything already covered.
- Only pick video generationTypes supported by the chosen model. When you pass
    a single first-frame image, image-to-video is appropriate. When the user or
    character defaults point to reference-driven video, or you have multiple
    visual references / multimodal reference assets, prefer reference-to-video
    when the chosen model supports it.
- Choose among executable services by inspecting list_generation_options instead
    of defaulting blindly to the first catalog entry.
- For speech, use providerId "openrouter" with a model that supports
  text-to-audio modality; if unsure, omit modelId and the executor picks
  a default.
- Do not include generate_* tool CALLS in your response. They go only in the
  plan.steps array.
"""


class AgentLoopError(Exception):
    pass


class PlanningPause(Exception):
    def __init__(self, result: dict[str, Any]):
        self.result = result
        question = str(result.get("question") or "").strip()
        super().__init__(question or "Planning paused for user input.")


async def plan_run(
    *,
    user_message: str,
    character_id: str | None,
    session_id: str,
    run_id: str,
    llm_model_id: str | None = None,
    tool_registry: ToolRegistry | None = None,
    sink: EventSink | None = None,
    max_iterations: int = 12,
) -> PostRunPlan:
    """Run the planning loop until the model emits a ``PostRunPlan``.

    Side-effectful generation tools (``generate_image`` etc.) are *not*
    registered during planning \u2014 the model can only read character,
    dataset, and reference state. This mirrors how Claude Code runs a
    read-only "scout" pass before touching the codebase.
    """

    settings = get_settings()
    api_key = settings.provider_api_key("openrouter")
    if not api_key:
        raise AgentLoopError(
            "OpenRouter API key is required for the Post Creator agent."
        )

    reg = tool_registry or default_registry
    model_id = llm_model_id or DEFAULT_AGENT_LLM_MODEL

    ctx = ToolContext(
        run_id=run_id,
        session_id=session_id,
        character_id=character_id,
        llm_provider_id="openrouter",
        llm_model_id=model_id,
        api_key=api_key,
    )

    messages: list[dict[str, Any]] = [
        {"role": "system", "content": AGENT_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": _build_planning_prompt(user_message, character_id),
        },
    ]

    tool_schemas = reg.planner_schemas()

    for iteration in range(max_iterations):
        await _emit(
            sink,
            AgentEvent(
                type="status",
                status="planning",
                text=f"Planning iteration {iteration + 1}",
            ),
        )

        turn = await openrouterClient.chat_with_tools(
            api_key=api_key,
            model=model_id,
            messages=messages,
            tools=tool_schemas or None,
            tool_choice="auto" if tool_schemas else "none",
            temperature=0.3,
            max_tokens=2048,
            session_id=f"post-session-{session_id}",
        )
        message = turn["message"]
        messages.append(message)

        tool_calls = message.get("tool_calls") or []
        if tool_calls:
            for call in tool_calls:
                tool_name = call.get("function", {}).get("name", "")
                raw_args = call.get("function", {}).get("arguments", "{}")
                try:
                    args = json.loads(raw_args) if raw_args else {}
                except json.JSONDecodeError:
                    args = {}
                await _emit(
                    sink,
                    AgentEvent(
                        type="tool_call",
                        tool=tool_name,
                        args=args,
                        stepId=call.get("id"),
                    ),
                )
                try:
                    result = await reg.call(tool_name, args, ctx)
                    payload = result
                    error: str | None = None
                except Exception as exc:  # noqa: BLE001
                    payload = {"error": str(exc)}
                    error = str(exc)
                    logger.exception("Tool %s failed", tool_name)
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": call.get("id"),
                        "name": tool_name,
                        "content": json.dumps(payload, default=str),
                    }
                )
                await _emit(
                    sink,
                    AgentEvent(
                        type="tool_result",
                        tool=tool_name,
                        stepId=call.get("id"),
                        result=payload if not error else None,
                        error=error,
                    ),
                )
                if tool_name == "ask_user" and isinstance(payload, dict):
                    raise PlanningPause(payload)
            continue

        # No tool calls -> expect final plan JSON.
        content = (message.get("content") or "").strip()
        plan = _extract_plan(content)
        if plan is None:
            # Nudge the model toward a plan one more time.
            messages.append(
                {
                    "role": "user",
                    "content": (
                        "Return the final plan now as strict JSON matching "
                        '{"plan": PostRunPlan}. No prose.'
                    ),
                }
            )
            continue

        await _emit(sink, AgentEvent(type="plan", plan=plan))
        return plan

    raise AgentLoopError(
        f"Agent did not produce a plan within {max_iterations} iterations."
    )


async def execute_plan(
    *,
    plan: PostRunPlan,
    run_id: str,
    session_id: str,
    character_id: str | None,
    llm_model_id: str,
    tool_registry: ToolRegistry | None = None,
    sink: EventSink | None = None,
    cancel_check: Callable[[], Awaitable[bool]] | None = None,
    cost_cap_usd: float | None = None,
    state_listener: Callable[[list[AgentStepState]], Awaitable[None]] | None = None,
) -> list[AgentStepState]:
    """Deterministically iterate plan steps, resolving $ref bindings.

    This is the EXECUTE node. The LLM is only re-entered if a step fails;
    Phase 3 will add that retry branch.
    """

    settings = get_settings()
    api_key = settings.provider_api_key("openrouter") or ""
    reg = tool_registry or default_registry

    ctx = ToolContext(
        run_id=run_id,
        session_id=session_id,
        character_id=character_id,
        llm_provider_id="openrouter",
        llm_model_id=llm_model_id,
        api_key=api_key,
    )

    states: dict[str, AgentStepState] = {
        step.id: AgentStepState(id=step.id, tool=step.tool, args=step.args)
        for step in plan.steps
    }

    total_cost = 0.0
    paused = False

    for step in _topo_sort(plan.steps):
        if cancel_check is not None and await cancel_check():
            await _emit(sink, AgentEvent(type="status", status="canceled"))
            break
        state = states[step.id]
        state.status = "running"
        state.startedAt = now_utc()
        started = time.perf_counter()
        await _emit(
            sink,
            AgentEvent(
                type="tool_call",
                stepId=step.id,
                tool=step.tool,
                args=step.args,
            ),
        )
        try:
            resolved = resolve_refs(step.args, states)
            state.resolvedArgs = (
                resolved if isinstance(resolved, dict) else {"value": resolved}
            )
            result = await reg.call(step.tool, state.resolvedArgs, ctx)
            state.result = result if isinstance(result, dict) else {"value": result}
            state.status = "succeeded"
            # Extract artifacts + cost from generate_* results.
            if isinstance(state.result, dict):
                raw_artifacts = state.result.get("artifacts") or []
                for raw in raw_artifacts:
                    if isinstance(raw, dict) and raw.get("url"):
                        try:
                            state.artifacts.append(_coerce_artifact(raw))
                        except Exception:  # noqa: BLE001
                            pass
                cost = state.result.get("costUsd")
                if isinstance(cost, (int, float)):
                    state.costUsd = float(cost)
                    total_cost += float(cost)
                if state.result.get("askUser") is True:
                    state.status = "awaiting_user"
                    await _emit(
                        sink,
                        AgentEvent(
                            type="ask_user",
                            stepId=step.id,
                            text=state.result.get("question"),
                            result=state.result,
                        ),
                    )
                    paused = True
        except RefResolutionError as exc:
            state.status = "failed"
            state.errorMessage = f"ref error: {exc}"
            logger.warning("Step %s ref resolution failed: %s", step.id, exc)
        except Exception as exc:  # noqa: BLE001
            state.status = "failed"
            state.errorMessage = str(exc)
            logger.exception("Step %s failed", step.id)

        state.finishedAt = now_utc()
        state.durationMs = int((time.perf_counter() - started) * 1000)
        await _emit(
            sink,
            AgentEvent(
                type="tool_result",
                stepId=step.id,
                tool=step.tool,
                result=state.result,
                error=state.errorMessage,
            ),
        )
        if state_listener is not None:
            try:
                await state_listener(list(states.values()))
            except Exception:  # noqa: BLE001
                logger.exception("state_listener failed")
        if paused:
            break
        if cost_cap_usd is not None and total_cost > cost_cap_usd:
            await _emit(
                sink,
                AgentEvent(
                    type="error",
                    error=f"Cost cap exceeded: ${total_cost:.2f} > ${cost_cap_usd:.2f}",
                ),
            )
            break
        if state.status == "failed" and not step.optional:
            break

    return list(states.values())


def _coerce_artifact(raw: dict[str, Any]):
    from ...models.common import Artifact

    return Artifact(
        kind=raw.get("kind") or "image",
        url=raw["url"],
        mimeType=raw.get("mimeType"),
        thumbnailUrl=raw.get("thumbnailUrl"),
        localPath=raw.get("localPath"),
    )


def _topo_sort(steps: list[AgentStep]) -> list[AgentStep]:
    """Stable topo sort honoring explicit + implicit ($ref) deps."""

    by_id: dict[str, AgentStep] = {s.id: s for s in steps}
    resolved: list[str] = []
    visited: set[str] = set()
    visiting: set[str] = set()

    def visit(step_id: str) -> None:
        if step_id in visited:
            return
        if step_id in visiting:
            raise AgentLoopError(f"Cycle detected in plan at '{step_id}'")
        step = by_id.get(step_id)
        if step is None:
            return
        visiting.add(step_id)
        for dep in derive_dependencies(step):
            if dep in by_id:
                visit(dep)
        visiting.discard(step_id)
        visited.add(step_id)
        resolved.append(step_id)

    for step in steps:
        visit(step.id)

    return [by_id[i] for i in resolved]


def _build_planning_prompt(user_message: str, character_id: str | None) -> str:
    lines = [
        "User brief:",
        user_message.strip(),
        "",
        f"characterId: {character_id or '(none)'}",
        "",
        "Plan the minimal post pipeline. Call tools to ground the plan in",
        "character + dataset context, then emit the final PostRunPlan JSON.",
    ]
    return "\n".join(lines)


def _extract_plan(text: str) -> PostRunPlan | None:
    if not text:
        return None
    cleaned = text.strip()
    # Strip ``` fences if present.
    if cleaned.startswith("```"):
        parts = cleaned.split("```")
        if len(parts) >= 2:
            cleaned = parts[1]
            if cleaned.startswith("json"):
                cleaned = cleaned[4:]
            cleaned = cleaned.strip()
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError:
        # Find first `{` .. last `}`.
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start == -1 or end == -1:
            return None
        try:
            data = json.loads(cleaned[start : end + 1])
        except json.JSONDecodeError:
            return None

    if isinstance(data, dict) and "plan" in data:
        data = data["plan"]

    try:
        return PostRunPlan.model_validate(data)
    except Exception:  # noqa: BLE001
        return None


async def _emit(sink: EventSink | None, event: AgentEvent) -> None:
    if sink is None:
        return
    try:
        await sink(event)
    except Exception:  # noqa: BLE001
        logger.exception("Agent event sink failed")


__all__ = [
    "AgentLoopError",
    "execute_plan",
    "plan_run",
]
