"""Post Creator agent orchestrator.

Ties together the planning loop, execution loop, cost guardrails, cancel flag,
and MongoDB persistence for a single run.

Public surface:

- :func:`start_run` creates the ``post_runs`` record and schedules background
  execution.
- :func:`get_run` returns the persisted run record.
- :func:`cancel_run` flips the cancel flag; the loop checks it between steps.
- :func:`resume_run` appends a user reply and continues the run.
- :func:`stream_events` yields ``AgentEvent`` payloads for SSE.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import uuid
from collections import defaultdict
from typing import Any, AsyncIterator

from bson import ObjectId

from ..config import get_settings
from ..db.mongo import get_db
from ..models.common import now_utc
from .agent.loop import AgentLoopError, PlanningPause, execute_plan, plan_run
from .agent.schemas import (
    DEFAULT_AGENT_LLM_MODEL,
    AgentEvent,
    AgentStepState,
    PostPackage,
    PostRunPlan,
)
from .agent.tools import register_default_tools
from .llm_runtime import resolve_llm_model

logger = logging.getLogger(__name__)


_EVENT_QUEUES: dict[str, list[asyncio.Queue]] = defaultdict(list)
_CANCEL_FLAGS: dict[str, bool] = {}
_RESUME_EVENTS: dict[str, asyncio.Event] = {}
_USER_REPLIES: dict[str, str] = {}
_RUN_TASKS: dict[str, asyncio.Task] = {}

_ACTIVE_RUN_STATUSES = {"planning", "executing"}
_TERMINAL_RUN_STATUSES = {"completed", "failed", "canceled", "awaiting_user"}
_ABANDONED_RUN_ERROR = "The agent run was interrupted before completion. Send your message again to restart it."
_URL_RE = re.compile(r"(?:https?://[^\s)\]}>,]+|/api/files/[^\s)\]}>,]+)")
_OPENROUTER_JSON_RE = re.compile(
    r"OpenRouter .* failed \((\d+)\):\s*(\{.*\})", re.DOTALL
)


class PostAgentError(Exception):
    pass


# Register tools once at import time so the registry is ready.
_REGISTRY = register_default_tools()


def _subscribe(run_id: str) -> asyncio.Queue:
    q: asyncio.Queue = asyncio.Queue(maxsize=256)
    _EVENT_QUEUES[run_id].append(q)
    return q


def _unsubscribe(run_id: str, q: asyncio.Queue) -> None:
    queues = _EVENT_QUEUES.get(run_id)
    if not queues:
        return
    try:
        queues.remove(q)
    except ValueError:
        pass
    if not queues:
        _EVENT_QUEUES.pop(run_id, None)


async def _broadcast(run_id: str, event: AgentEvent) -> None:
    for q in list(_EVENT_QUEUES.get(run_id, [])):
        try:
            q.put_nowait(event)
        except asyncio.QueueFull:
            pass


def _make_sink(run_id: str):
    async def _sink(event: AgentEvent) -> None:
        await _broadcast(run_id, event)

    return _sink


def _friendly_tool_error(tool: str, error: str) -> str:
    details = _openrouter_error_details(error)
    if details:
        code = details.get("code") or "OpenRouter request failed"
        message = details.get("message") or error
        if code == "InputImageSensitiveContentDetected.PrivacyInformation":
            return (
                "OpenRouter blocked the video input image because it may contain a "
                "real person or private identity. Try a more stylized character "
                "reference, generate the clip without an input image, or switch to a "
                "video model/provider that accepts this kind of reference."
            )
        if code == "InvalidParameter" and "image_url" in message:
            return (
                "OpenRouter rejected the reference image URL for video generation. "
                "Use a public HTTPS image URL and try again, or generate the video "
                "without an image reference."
            )
        return f"{code}: {message}"
    cleaned = str(error).strip()
    return cleaned or f"{tool} failed."


def _openrouter_error_details(error: str) -> dict[str, Any] | None:
    match = _OPENROUTER_JSON_RE.search(str(error))
    if not match:
        return None
    try:
        outer = json.loads(match.group(2))
    except json.JSONDecodeError:
        return None
    payload: Any = outer.get("error") if isinstance(outer, dict) else outer
    if isinstance(payload, dict):
        message = payload.get("message")
        if isinstance(message, str) and message.startswith("HTTP 400:"):
            nested = message.split(":", 1)[1].strip()
            try:
                nested_payload = json.loads(nested)
            except json.JSONDecodeError:
                return payload
            nested_error = nested_payload.get("error")
            if isinstance(nested_error, dict):
                return nested_error
        return payload
    return None


def _resolve_llm(character_id: str | None, model_id: str | None) -> str:
    if model_id:
        return model_id
    # Try character postDefaults.defaultLlmModelId asynchronously later; here we
    # rely on agent catalog default.
    try:
        model = resolve_llm_model(
            "openrouter", "post-creator-agent", require_tools=True
        )
        return model.get("id") or DEFAULT_AGENT_LLM_MODEL
    except Exception:
        return DEFAULT_AGENT_LLM_MODEL


async def _load_character_defaults(character_id: str | None) -> dict[str, Any]:
    db = get_db()
    if db is None or not character_id:
        return {}
    try:
        oid = ObjectId(character_id)
    except Exception:
        return {}
    doc = await db.characters.find_one({"_id": oid})
    if not doc:
        return {}
    return (doc.get("input") or {}).get("postDefaults") or {}


def _oid(value: str, label: str) -> ObjectId:
    try:
        return ObjectId(value)
    except Exception as exc:
        raise PostAgentError(f"Invalid {label}") from exc


async def _persist_run(run_id: str, changes: dict[str, Any]) -> None:
    db = get_db()
    if db is None:
        return
    changes = {**changes, "updatedAt": now_utc()}
    await db.post_runs.update_one({"_id": _oid(run_id, "runId")}, {"$set": changes})


async def _persist_session(session_id: str | None, changes: dict[str, Any]) -> None:
    db = get_db()
    if db is None or not session_id:
        return
    try:
        session_oid = ObjectId(session_id)
    except Exception:
        return
    await db.post_creator_chat_sessions.update_one(
        {"_id": session_oid},
        {"$set": {**changes, "updatedAt": now_utc()}},
    )


async def _insert_run(doc: dict[str, Any]) -> str:
    db = get_db()
    if db is None:
        raise PostAgentError("MongoDB not configured")
    result = await db.post_runs.insert_one(doc)
    return str(result.inserted_id)


async def _fetch_run(run_id: str) -> dict[str, Any] | None:
    db = get_db()
    if db is None:
        return None
    try:
        oid = ObjectId(run_id)
    except Exception:
        return None
    return await db.post_runs.find_one({"_id": oid})


def _track_run_task(run_id: str, task: asyncio.Task) -> None:
    _RUN_TASKS[run_id] = task

    def _cleanup(done_task: asyncio.Task) -> None:
        tracked = _RUN_TASKS.get(run_id)
        if tracked is done_task:
            _RUN_TASKS.pop(run_id, None)

    task.add_done_callback(_cleanup)


def is_run_active(run_id: str) -> bool:
    task = _RUN_TASKS.get(run_id)
    return bool(task and not task.done())


async def reconcile_run_liveness(run_id: str) -> dict[str, Any] | None:
    doc = await _fetch_run(run_id)
    if not doc:
        return None

    status = str(doc.get("status") or "")
    if status not in _ACTIVE_RUN_STATUSES or is_run_active(run_id):
        return doc

    error_message = doc.get("errorMessage") or _ABANDONED_RUN_ERROR
    await _persist_run(
        run_id,
        {
            "status": "failed",
            "errorMessage": error_message,
        },
    )
    await _persist_session(
        doc.get("sessionId"),
        {
            "status": "failed",
            "errorMessage": error_message,
        },
    )

    doc["status"] = "failed"
    doc["errorMessage"] = error_message
    doc["updatedAt"] = now_utc()
    return doc


def _serialize_run(doc: dict[str, Any]) -> dict[str, Any]:
    out = dict(doc)
    out["runId"] = str(out.pop("_id"))
    return out


def _question_text(result: dict[str, Any] | None) -> str:
    payload = _ask_user_payload(result)
    if payload is None:
        return "I need one more detail before I continue."
    if not payload["choices"]:
        return str(payload["question"])
    return str(payload["question"]) + "\n\nOptions: " + " | ".join(payload["choices"])


def _media_kind_from_url(url: str) -> str:
    clean = url.split("?", 1)[0].lower()
    if clean.endswith((".mp4", ".webm", ".mov")):
        return "video"
    if clean.endswith((".mp3", ".wav", ".flac", ".aac", ".ogg", ".opus")):
        return "audio"
    return "image"


def _reference_artifacts_from_prompt(prompt: str) -> list[dict[str, Any]]:
    artifacts: list[dict[str, Any]] = []
    seen: set[str] = set()
    for match in _URL_RE.finditer(prompt or ""):
        url = match.group(0).rstrip(".,;:")
        if url in seen:
            continue
        seen.add(url)
        artifacts.append({"kind": _media_kind_from_url(url), "url": url})
    return artifacts[:12]


def _reference_metadata(prompt: str) -> dict[str, Any]:
    artifacts = _reference_artifacts_from_prompt(prompt)
    return {
        "referenceUrls": [artifact["url"] for artifact in artifacts],
        "referenceArtifacts": artifacts,
    }


def _first_failed_required_step(
    plan: PostRunPlan, states: list[AgentStepState]
) -> AgentStepState | None:
    required = {step.id for step in plan.steps if not step.optional}
    for state in states:
        if state.id in required and state.status == "failed":
            return state
    return None


def _ask_user_payload(result: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(result, dict):
        return None

    question = str(result.get("question") or "").strip()
    choices = [
        str(choice).strip()
        for choice in (result.get("choices") or [])
        if str(choice).strip()
    ]
    context = result.get("context")
    context_text = context.strip() if isinstance(context, str) else None
    if context_text == "":
        context_text = None

    if not question and not choices and context_text is None:
        return None

    if not question:
        question = "I need one more detail before I continue."

    return {
        "question": question,
        "choices": choices,
        "context": context_text,
    }


async def _append_session_message(
    session_id: str | None,
    *,
    role: str,
    kind: str,
    text: str,
    post_package: dict[str, Any] | None = None,
    ask_user: dict[str, Any] | None = None,
    status: str | None = None,
    error_message: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    db = get_db()
    if db is None or not session_id:
        return
    try:
        session_oid = ObjectId(session_id)
    except Exception:
        return

    message: dict[str, Any] = {
        "id": uuid.uuid4().hex,
        "role": role,
        "kind": kind,
        "text": text,
        "createdAt": now_utc(),
    }
    if post_package is not None:
        message["postPackage"] = post_package
    if ask_user is not None:
        message["askUser"] = ask_user
    if metadata:
        message["metadata"] = metadata

    set_payload: dict[str, Any] = {"updatedAt": now_utc()}
    if status is not None:
        set_payload["status"] = status
    if error_message is not None:
        set_payload["errorMessage"] = error_message

    await db.post_creator_chat_sessions.update_one(
        {"_id": session_oid},
        {"$push": {"messages": message}, "$set": set_payload},
    )


async def start_run(
    *,
    session_id: str,
    prompt: str,
    character_id: str | None,
    llm_model_id: str | None,
    reference_urls: list[str] | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    db = get_db()
    if db is None:
        raise PostAgentError("MongoDB not configured")
    defaults = await _load_character_defaults(character_id)
    resolved_model = (
        llm_model_id
        or defaults.get("defaultLlmModelId")
        or _resolve_llm(character_id, None)
    )

    prompt_parts = [prompt.strip()]
    if reference_urls:
        prompt_parts.append("\n\nReference URLs:")
        prompt_parts.extend(f"- {u}" for u in reference_urls if u)
    if notes:
        prompt_parts.append(f"\n\nNotes: {notes}")
    full_prompt = "\n".join(prompt_parts).strip()

    doc = {
        "sessionId": session_id,
        "characterId": character_id,
        "llmProviderId": "openrouter",
        "llmModelId": resolved_model,
        "status": "planning",
        "prompt": full_prompt,
        "plan": None,
        "stepStates": [],
        "references": [{"url": u} for u in (reference_urls or []) if u],
        "result": None,
        "errorMessage": None,
        "costUsdTotal": 0.0,
        "createdAt": now_utc(),
        "updatedAt": now_utc(),
    }
    run_id = await _insert_run(doc)
    _CANCEL_FLAGS[run_id] = False
    await _persist_session(
        session_id,
        {
            "currentRunId": run_id,
            "status": "running",
            "errorMessage": None,
        },
    )

    # Kick off background task.
    task = asyncio.create_task(
        _run_agent(run_id, full_prompt, character_id, session_id, resolved_model)
    )
    _track_run_task(run_id, task)

    return {"runId": run_id, **doc}


async def _run_agent(
    run_id: str,
    prompt: str,
    character_id: str | None,
    session_id: str,
    model_id: str,
) -> None:
    sink = _make_sink(run_id)
    settings = get_settings()
    defaults = await _load_character_defaults(character_id)
    cost_cap = defaults.get("costCapUsd") or settings.post_agent_cost_cap_usd

    async def cancel_check() -> bool:
        return _CANCEL_FLAGS.get(run_id, False)

    async def state_listener(states: list[AgentStepState]) -> None:
        await _persist_run(
            run_id,
            {
                "stepStates": [s.model_dump(mode="json") for s in states],
                "costUsdTotal": sum((s.costUsd or 0.0) for s in states),
            },
        )

    try:
        await sink(AgentEvent(type="status", status="planning"))
        plan: PostRunPlan = await plan_run(
            user_message=prompt,
            character_id=character_id,
            session_id=session_id,
            run_id=run_id,
            llm_model_id=model_id,
            tool_registry=_REGISTRY,
            sink=sink,
            max_iterations=settings.post_agent_max_iterations,
        )
        await _persist_run(
            run_id, {"plan": plan.model_dump(mode="json"), "status": "executing"}
        )
        await sink(AgentEvent(type="status", status="executing"))

        states = await execute_plan(
            plan=plan,
            run_id=run_id,
            session_id=session_id,
            character_id=character_id,
            llm_model_id=model_id,
            tool_registry=_REGISTRY,
            sink=sink,
            cancel_check=cancel_check,
            cost_cap_usd=cost_cap,
            state_listener=state_listener,
        )
        await state_listener(states)

        if _CANCEL_FLAGS.get(run_id):
            await _persist_run(run_id, {"status": "canceled"})
            await _persist_session(session_id, {"status": "canceled"})
            await sink(AgentEvent(type="status", status="canceled"))
            return

        paused = any(s.status == "awaiting_user" for s in states)
        if paused:
            awaiting_state = next(
                (state for state in states if state.status == "awaiting_user"),
                None,
            )
            question_payload = _ask_user_payload(
                awaiting_state.result if awaiting_state is not None else None
            )
            await _persist_run(run_id, {"status": "awaiting_user"})
            await _persist_session(session_id, {"status": "awaiting_user"})
            await _append_session_message(
                session_id,
                role="assistant",
                kind="ask_user",
                text=_question_text(question_payload),
                ask_user=question_payload,
                status="awaiting_user",
                metadata=_reference_metadata(prompt),
            )
            await sink(AgentEvent(type="status", status="awaiting_user"))
            return

        # ASSEMBLE: if the plan included a compose_post_package step, use its
        # package; otherwise synthesise one from captured artifacts.
        failed_state = _first_failed_required_step(plan, states)
        if failed_state is not None:
            raw_error = failed_state.errorMessage or f"{failed_state.tool} failed."
            error = _friendly_tool_error(failed_state.tool, raw_error)
            await _persist_run(run_id, {"status": "failed", "errorMessage": error})
            await _persist_session(
                session_id,
                {
                    "status": "failed",
                    "errorMessage": error,
                },
            )
            await _append_session_message(
                session_id,
                role="assistant",
                kind="text",
                text=f"I couldn't finish the run because {failed_state.tool} failed: {error}",
                status="failed",
                error_message=error,
                metadata=_reference_metadata(prompt),
            )
            await sink(AgentEvent(type="error", error=error, status="failed"))
            return

        package = _extract_package(plan, states)
        if package is not None:
            await _persist_package(
                run_id=run_id, character_id=character_id, package=package
            )
            await _persist_run(
                run_id,
                {"status": "completed", "result": package.model_dump(mode="json")},
            )
            await _persist_session(
                session_id,
                {
                    "status": "completed",
                    "errorMessage": None,
                },
            )
            await _append_session_message(
                session_id,
                role="assistant",
                kind="package",
                text="Final package ready.",
                post_package=package.model_dump(mode="json"),
                status="completed",
                error_message=None,
                metadata=_reference_metadata(prompt),
            )
            await sink(AgentEvent(type="final", package=package, status="completed"))
        else:
            await _persist_run(run_id, {"status": "completed"})
            await _persist_session(
                session_id,
                {
                    "status": "completed",
                    "errorMessage": None,
                },
            )
            await _append_session_message(
                session_id,
                role="assistant",
                kind="text",
                text="The run finished, but no final package was assembled.",
                status="completed",
                error_message=None,
                metadata=_reference_metadata(prompt),
            )
            await sink(AgentEvent(type="status", status="completed"))
    except PlanningPause as exc:
        question_result = exc.result if isinstance(exc.result, dict) else None
        question_payload = _ask_user_payload(question_result)
        await _persist_run(
            run_id,
            {
                "status": "awaiting_user",
                "errorMessage": None,
            },
        )
        await _persist_session(
            session_id,
            {
                "status": "awaiting_user",
                "errorMessage": None,
            },
        )
        await _append_session_message(
            session_id,
            role="assistant",
            kind="ask_user",
            text=_question_text(question_payload),
            ask_user=question_payload,
            status="awaiting_user",
            error_message=None,
            metadata=_reference_metadata(prompt),
        )
        await sink(
            AgentEvent(
                type="ask_user",
                text=_question_text(question_result),
                result=question_result,
                status="awaiting_user",
            )
        )
    except AgentLoopError as exc:
        logger.warning("Agent loop error for run %s: %s", run_id, exc)
        await _persist_run(run_id, {"status": "failed", "errorMessage": str(exc)})
        await _persist_session(
            session_id,
            {
                "status": "failed",
                "errorMessage": str(exc),
            },
        )
        await _append_session_message(
            session_id,
            role="assistant",
            kind="text",
            text=f"I hit a problem while building the post: {exc}",
            status="failed",
            error_message=str(exc),
        )
        await sink(AgentEvent(type="error", error=str(exc), status="failed"))
    except Exception as exc:  # noqa: BLE001
        logger.exception("Agent run %s crashed", run_id)
        await _persist_run(run_id, {"status": "failed", "errorMessage": str(exc)})
        await _persist_session(
            session_id,
            {
                "status": "failed",
                "errorMessage": str(exc),
            },
        )
        await _append_session_message(
            session_id,
            role="assistant",
            kind="text",
            text=f"I hit a problem while building the post: {exc}",
            status="failed",
            error_message=str(exc),
        )
        await sink(AgentEvent(type="error", error=str(exc), status="failed"))
    finally:
        _CANCEL_FLAGS.pop(run_id, None)


def _extract_package(
    plan: PostRunPlan, states: list[AgentStepState]
) -> PostPackage | None:
    # Last succeeded compose_post_package step wins.
    for state in reversed(states):
        if (
            state.tool == "compose_post_package"
            and state.status == "succeeded"
            and state.result
        ):
            pkg = (state.result or {}).get("package")
            if isinstance(pkg, dict):
                try:
                    return PostPackage.model_validate(pkg)
                except Exception:
                    pass
    # Fallback: synthesise from artifacts.
    media = []
    for state in states:
        for artifact in state.artifacts:
            media.append(artifact)
    if not media:
        return None
    return PostPackage(
        deliverable=plan.deliverable,
        aspectRatio=plan.aspectRatio,
        media=media,
        caption=plan.caption,
        hashtags=plan.hashtags,
        voiceoverScript=plan.voiceoverScript,
    )


async def _persist_package(
    *, run_id: str, character_id: str | None, package: PostPackage
) -> None:
    db = get_db()
    if db is None:
        return
    doc = {
        "runId": run_id,
        "characterId": character_id,
        "deliverable": package.deliverable,
        "aspectRatio": package.aspectRatio,
        "media": [a.model_dump() for a in package.media],
        "caption": package.caption,
        "captionVariants": package.captionVariants,
        "hashtags": package.hashtags,
        "altText": package.altText,
        "safeArea": package.safeArea,
        "voiceoverScript": package.voiceoverScript,
        "createdAt": now_utc(),
    }
    await db.post_packages.insert_one(doc)


async def get_run(run_id: str) -> dict[str, Any]:
    doc = await reconcile_run_liveness(run_id)
    if not doc:
        raise PostAgentError("Run not found")
    return _serialize_run(doc)


async def cancel_run(run_id: str) -> dict[str, Any]:
    _CANCEL_FLAGS[run_id] = True
    await _persist_run(run_id, {"status": "canceled"})
    doc = await _fetch_run(run_id)
    await _persist_session(
        doc.get("sessionId") if doc else None, {"status": "canceled"}
    )
    return await get_run(run_id)


async def resume_run(
    run_id: str,
    reply: str,
    *,
    persist_reply_to_session: bool = True,
    conversation_prompt: str | None = None,
) -> dict[str, Any]:
    doc = await _fetch_run(run_id)
    if not doc:
        raise PostAgentError("Run not found")
    session_id = doc.get("sessionId")
    if persist_reply_to_session and session_id:
        await _append_session_message(
            session_id,
            role="user",
            kind="text",
            text=reply.strip(),
        )

    original_prompt = doc.get("prompt") or ""
    new_prompt = (
        conversation_prompt or f"{original_prompt}\n\nUser reply: {reply.strip()}"
    )
    await _persist_run(run_id, {"status": "planning", "prompt": new_prompt})
    await _persist_session(
        session_id,
        {
            "status": "running",
            "errorMessage": None,
        },
    )
    task = asyncio.create_task(
        _run_agent(
            run_id,
            new_prompt,
            doc.get("characterId"),
            doc.get("sessionId"),
            doc.get("llmModelId"),
        )
    )
    _track_run_task(run_id, task)
    return await get_run(run_id)


async def list_packages(
    character_id: str | None, limit: int = 20
) -> list[dict[str, Any]]:
    db = get_db()
    if db is None:
        return []
    query: dict[str, Any] = {}
    if character_id:
        query["characterId"] = character_id
    cursor = db.post_packages.find(query).sort("createdAt", -1).limit(limit)
    docs = []
    async for doc in cursor:
        doc["id"] = str(doc.pop("_id"))
        docs.append(doc)
    return docs


async def stream_events(run_id: str) -> AsyncIterator[AgentEvent]:
    """Yield events from the in-memory queue until the run terminates."""

    q = _subscribe(run_id)
    try:
        # Emit a snapshot status first.
        doc = await reconcile_run_liveness(run_id)
        if doc:
            yield AgentEvent(type="status", status=doc.get("status"))
            if doc.get("status") in _TERMINAL_RUN_STATUSES:
                return
        while True:
            try:
                event = await asyncio.wait_for(q.get(), timeout=30.0)
            except asyncio.TimeoutError:
                # Heartbeat; check run status.
                doc = await reconcile_run_liveness(run_id)
                if not doc:
                    return
                if doc.get("status") in _TERMINAL_RUN_STATUSES:
                    yield AgentEvent(type="status", status=doc.get("status"))
                    return
                continue
            yield event
            if event.type == "final" or event.type == "error":
                return
            if event.type == "status" and event.status in {
                "completed",
                "failed",
                "canceled",
                "awaiting_user",
            }:
                return
    finally:
        _unsubscribe(run_id, q)


async def regenerate_step(run_id: str, step_id: str) -> dict[str, Any]:
    """Re-run a single step in place. Best-effort: rebuilds minimal context."""

    doc = await _fetch_run(run_id)
    if not doc:
        raise PostAgentError("Run not found")
    plan_raw = doc.get("plan")
    states_raw = doc.get("stepStates") or []
    if not plan_raw:
        raise PostAgentError("Run has no plan yet")

    try:
        plan = PostRunPlan.model_validate(plan_raw)
    except Exception as exc:  # noqa: BLE001
        raise PostAgentError(f"Invalid stored plan: {exc}") from exc

    # Rebuild state map and keep successful siblings; reset target.
    states: dict[str, AgentStepState] = {}
    for raw in states_raw:
        try:
            state = AgentStepState.model_validate(raw)
            states[state.id] = state
        except Exception:
            continue
    target = next((s for s in plan.steps if s.id == step_id), None)
    if target is None:
        raise PostAgentError(f"Step '{step_id}' not in plan")

    states[step_id] = AgentStepState(id=step_id, tool=target.tool, args=target.args)
    # Run just this single step synchronously via execute_plan on a subplan.
    sub_plan = PostRunPlan(
        goal=plan.goal,
        deliverable=plan.deliverable,
        aspectRatio=plan.aspectRatio,
        durationSec=plan.durationSec,
        caption=plan.caption,
        hashtags=plan.hashtags,
        steps=[target],
    )
    sink = _make_sink(run_id)
    updated = await execute_plan(
        plan=sub_plan,
        run_id=run_id,
        session_id=doc.get("sessionId"),
        character_id=doc.get("characterId"),
        llm_model_id=doc.get("llmModelId") or DEFAULT_AGENT_LLM_MODEL,
        tool_registry=_REGISTRY,
        sink=sink,
    )
    # Merge new state.
    for new_state in updated:
        states[new_state.id] = new_state
    await _persist_run(
        run_id,
        {"stepStates": [s.model_dump(mode="json") for s in states.values()]},
    )
    return await get_run(run_id)


__all__ = [
    "PostAgentError",
    "cancel_run",
    "get_run",
    "is_run_active",
    "list_packages",
    "regenerate_step",
    "reconcile_run_liveness",
    "resume_run",
    "start_run",
    "stream_events",
]
