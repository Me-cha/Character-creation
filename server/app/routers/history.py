from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query

from ..db.mongo import get_db

router = APIRouter(prefix="/history", tags=["history"])


def _serialize(doc: dict[str, Any]) -> dict[str, Any]:
    if not doc:
        return doc
    out = dict(doc)
    out["id"] = str(out.pop("_id"))
    return out


@router.get("")
async def list_history(
    service: str | None = Query(None, pattern="^(image|video)$"),
    characterId: str | None = None,
    limit: int = Query(50, ge=1, le=200),
) -> list[dict[str, Any]]:
    db = get_db()
    if db is None:
        return []
    query: dict[str, Any] = {}
    if service:
        query["service"] = service
    if characterId:
        query["characterId"] = characterId
    cursor = db.generations.find(query).sort("createdAt", -1).limit(limit)
    return [_serialize(d) async for d in cursor]
