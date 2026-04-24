from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..services.app_logging import write_client_log

router = APIRouter(prefix="/logs", tags=["logs"])


class ClientLogEnvelope(BaseModel):
    channel: Literal["debug", "ui-runtime"]
    level: Literal["debug", "info", "warn", "error"] = "info"
    event: str = Field(min_length=1)
    details: Any = None
    clientTimestamp: str | None = None
    sessionId: str | None = None
    location: dict[str, Any] | None = None
    userAgent: str | None = None


@router.post("/write")
async def write_log(payload: ClientLogEnvelope) -> dict[str, bool]:
    write_client_log(
        channel=payload.channel,
        event=payload.event,
        level=payload.level,
        client_timestamp=payload.clientTimestamp,
        details=payload.details,
        location=payload.location,
        session_id=payload.sessionId,
        user_agent=payload.userAgent,
    )
    return {"success": True}