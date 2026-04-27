from __future__ import annotations

import asyncio
import json
from typing import Any

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, HTTPException, Query
from sse_starlette.sse import EventSourceResponse

from ..db.mongo import get_db
from ..models.post_creator import (
    PostAgentRunRequest,
    PostAgentRunResponse,
    PostAgentRunResumeRequest,
    PostCreatorChatConfirmRequest,
    PostCreatorChatMessageRequest,
    PostCreatorChatSessionRequest,
    PostCreatorChatSessionResponse,
    PostCreatorChatSessionSummary,
    PostCreatorRequest,
    PostCreatorResponse,
)
from ..services.post_agent import (
    PostAgentError,
    cancel_run,
    get_run,
    list_packages,
    regenerate_step,
    resume_run,
    start_run,
    stream_events,
)
from ..services.post_creator import (
    PostCreatorError,
    create_chat_session,
    create_post_plan,
    delete_all_chat_sessions_except_latest,
    delete_chat_session,
    get_chat_session,
    list_chat_sessions,
    run_chat_workflow,
    serialize_chat_session_doc,
    start_chat_workflow,
    submit_chat_message,
)

router = APIRouter(prefix="/post-creator", tags=["post-creator"])


@router.post("/plan", response_model=PostCreatorResponse)
async def plan_post(req: PostCreatorRequest) -> PostCreatorResponse:
    try:
        return await create_post_plan(req)
    except PostCreatorError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post("/chat/sessions", response_model=PostCreatorChatSessionResponse)
async def create_chat(
    payload: PostCreatorChatSessionRequest,
) -> PostCreatorChatSessionResponse:
    try:
        return await create_chat_session(payload.characterId)
    except PostCreatorError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get(
    "/chat/sessions",
    response_model=list[PostCreatorChatSessionSummary],
)
async def list_chats(
    characterId: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=200),
) -> list[PostCreatorChatSessionSummary]:
    try:
        return await list_chat_sessions(character_id=characterId, limit=limit)
    except PostCreatorError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get(
    "/chat/sessions/{session_id}", response_model=PostCreatorChatSessionResponse
)
async def get_chat(session_id: str) -> PostCreatorChatSessionResponse:
    try:
        return await get_chat_session(session_id)
    except PostCreatorError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.delete("/chat/sessions/{session_id}")
async def delete_chat(session_id: str) -> dict[str, bool]:
    try:
        await delete_chat_session(session_id)
        return {"ok": True}
    except PostCreatorError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.delete("/chat/sessions")
async def delete_chats(
    keepLatest: bool = Query(default=False),
) -> dict[str, int]:
    if not keepLatest:
        raise HTTPException(
            status_code=400,
            detail="Bulk delete requires keepLatest=true for safety.",
        )
    try:
        deleted = await delete_all_chat_sessions_except_latest()
        return {"deleted": deleted}
    except PostCreatorError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post(
    "/chat/sessions/{session_id}/messages",
    response_model=PostCreatorChatSessionResponse,
)
async def send_chat_message(
    session_id: str,
    payload: PostCreatorChatMessageRequest,
) -> PostCreatorChatSessionResponse:
    try:
        return await submit_chat_message(
            session_id,
            payload.content,
            payload.llmModelId,
            payload.attachments,
            payload.artifactIds,
            payload.referenceIds,
            payload.metadata,
        )
    except PostCreatorError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post(
    "/chat/sessions/{session_id}/confirm",
    response_model=PostCreatorChatSessionResponse,
)
async def confirm_chat(
    session_id: str,
    payload: PostCreatorChatConfirmRequest,
    background: BackgroundTasks,
) -> PostCreatorChatSessionResponse:
    try:
        session = await start_chat_workflow(session_id, payload.llmModelId)
        background.add_task(run_chat_workflow, session_id)
        return session
    except PostCreatorError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/chat/sessions/{session_id}/stream")
async def stream_chat_session(session_id: str):
    async def event_gen():
        db = get_db()
        if db is None:
            yield {"event": "error", "data": "MongoDB not configured"}
            return

        try:
            session_oid = ObjectId(session_id)
        except Exception:
            yield {"event": "error", "data": "Invalid session id"}
            return

        last_payload: str | None = None
        while True:
            doc = await db.post_creator_chat_sessions.find_one({"_id": session_oid})
            if not doc:
                yield {"event": "error", "data": "Chat session not found"}
                return

            payload = _safe_json(
                serialize_chat_session_doc(doc).model_dump(mode="json")
            )
            if payload != last_payload:
                yield {"event": "update", "data": payload}
                last_payload = payload

            if doc.get("status") in {"completed", "failed"}:
                yield {"event": "done", "data": payload}
                return

            await asyncio.sleep(1)

    return EventSourceResponse(event_gen())


def _safe_json(obj: Any) -> str:
    return json.dumps(obj, default=str)


# ---------------------------------------------------------------------------
# Post Creator agent routes (Phase 2+)
# ---------------------------------------------------------------------------


def _run_to_response(doc: dict[str, Any]) -> PostAgentRunResponse:
    return PostAgentRunResponse(
        runId=doc.get("runId") or str(doc.get("_id", "")),
        sessionId=doc.get("sessionId") or "",
        status=doc.get("status") or "planning",
        characterId=doc.get("characterId"),
        llmModelId=doc.get("llmModelId") or "",
        plan=doc.get("plan"),
        stepStates=doc.get("stepStates") or [],
        result=doc.get("result"),
        errorMessage=doc.get("errorMessage"),
        costUsdTotal=float(doc.get("costUsdTotal") or 0.0),
        createdAt=doc.get("createdAt"),
        updatedAt=doc.get("updatedAt"),
    )


@router.post(
    "/chat/sessions/{session_id}/run",
    response_model=PostAgentRunResponse,
)
async def start_agent_run(
    session_id: str, payload: PostAgentRunRequest
) -> PostAgentRunResponse:
    try:
        doc = await start_run(
            session_id=session_id,
            prompt=payload.prompt,
            character_id=payload.characterId,
            llm_model_id=payload.llmModelId,
            reference_urls=payload.referenceUrls,
            notes=payload.notes,
        )
    except PostAgentError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return _run_to_response(doc)


@router.get("/runs/{run_id}", response_model=PostAgentRunResponse)
async def fetch_agent_run(run_id: str) -> PostAgentRunResponse:
    try:
        doc = await get_run(run_id)
    except PostAgentError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return _run_to_response(doc)


@router.post("/runs/{run_id}/cancel", response_model=PostAgentRunResponse)
async def cancel_agent_run(run_id: str) -> PostAgentRunResponse:
    try:
        doc = await cancel_run(run_id)
    except PostAgentError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return _run_to_response(doc)


@router.post("/runs/{run_id}/resume", response_model=PostAgentRunResponse)
async def resume_agent_run(
    run_id: str, payload: PostAgentRunResumeRequest
) -> PostAgentRunResponse:
    try:
        doc = await resume_run(run_id, payload.reply)
    except PostAgentError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _run_to_response(doc)


@router.post(
    "/runs/{run_id}/steps/{step_id}/regenerate",
    response_model=PostAgentRunResponse,
)
async def regenerate_agent_step(run_id: str, step_id: str) -> PostAgentRunResponse:
    try:
        doc = await regenerate_step(run_id, step_id)
    except PostAgentError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _run_to_response(doc)


@router.get("/runs/{run_id}/stream")
async def stream_agent_run(run_id: str):
    async def event_gen():
        # Verify run exists first.
        try:
            await get_run(run_id)
        except PostAgentError:
            yield {"event": "error", "data": "Run not found"}
            return
        async for event in stream_events(run_id):
            yield {
                "event": "agent_event",
                "data": _safe_json(event.model_dump(mode="json")),
            }

    return EventSourceResponse(event_gen())


@router.get("/packages")
async def list_agent_packages(
    characterId: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
):
    return await list_packages(characterId, limit)
