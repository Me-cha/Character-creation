from __future__ import annotations

import asyncio
import json
from typing import Any

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, HTTPException
from sse_starlette.sse import EventSourceResponse

from ..db.mongo import get_db
from ..models.post_creator import (
    PostCreatorChatConfirmRequest,
    PostCreatorChatMessageRequest,
    PostCreatorChatSessionRequest,
    PostCreatorChatSessionResponse,
    PostCreatorRequest,
    PostCreatorResponse,
)
from ..services.post_creator import (
    PostCreatorError,
    create_chat_session,
    create_post_plan,
    get_chat_session,
    run_chat_workflow,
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
    "/chat/sessions/{session_id}", response_model=PostCreatorChatSessionResponse
)
async def get_chat(session_id: str) -> PostCreatorChatSessionResponse:
    try:
        return await get_chat_session(session_id)
    except PostCreatorError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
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
        return await submit_chat_message(session_id, payload.content)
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
        session = await start_chat_workflow(session_id)
        background.add_task(run_chat_workflow, session_id, payload.apiKeyOverride)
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

            payload = _safe_json(_serialize_session(doc))
            if payload != last_payload:
                yield {"event": "update", "data": payload}
                last_payload = payload

            if doc.get("status") in {"completed", "failed"}:
                yield {"event": "done", "data": payload}
                return

            await asyncio.sleep(1)

    return EventSourceResponse(event_gen())


def _serialize_session(doc: dict[str, Any]) -> dict[str, Any]:
    payload = dict(doc)
    payload["id"] = str(payload.pop("_id"))
    return payload


def _safe_json(obj: Any) -> str:
    return json.dumps(obj, default=str)
