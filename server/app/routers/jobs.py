from __future__ import annotations

import asyncio
from typing import Any

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel
from sse_starlette.sse import EventSourceResponse

from ..db.mongo import get_db
from ..models.common import now_utc
from ..services.lora_trainer import DEFAULT_ENDPOINTS, start_training

router = APIRouter(prefix="/jobs", tags=["jobs"])


class StartLoraJobRequest(BaseModel):
    datasetId: str
    trainingEndpoint: str | None = None


def _serialize(doc: dict[str, Any]) -> dict[str, Any]:
    if not doc:
        return doc
    out = dict(doc)
    out["id"] = str(out.pop("_id"))
    return out


@router.post("/lora")
async def create_lora_job(
    payload: StartLoraJobRequest, background: BackgroundTasks
) -> dict[str, Any]:
    db = get_db()
    if db is None:
        raise HTTPException(503)
    dataset = await db.datasets.find_one({"_id": ObjectId(payload.datasetId)})
    if not dataset:
        raise HTTPException(404, "Dataset not found")
    if dataset.get("status") != "ready":
        raise HTTPException(400, "Package the dataset before training.")

    endpoint = payload.trainingEndpoint or DEFAULT_ENDPOINTS[dataset["loraKind"]]
    doc = {
        "datasetId": payload.datasetId,
        "characterId": dataset["characterId"],
        "kind": dataset["loraKind"],
        "provider": "fal",
        "trainingEndpoint": endpoint,
        "status": "queued",
        "progress": 0.0,
        "logs": [],
        "createdAt": now_utc(),
        "updatedAt": now_utc(),
    }
    res = await db.lora_jobs.insert_one(doc)
    job_id = str(res.inserted_id)
    background.add_task(start_training, job_id)
    doc["_id"] = res.inserted_id
    return _serialize(doc)


@router.get("")
async def list_jobs() -> list[dict[str, Any]]:
    db = get_db()
    if db is None:
        return []
    cursor = db.lora_jobs.find({}).sort("createdAt", -1).limit(50)
    return [_serialize(d) async for d in cursor]


@router.get("/{job_id}")
async def get_job(job_id: str) -> dict[str, Any]:
    db = get_db()
    if db is None:
        raise HTTPException(503)
    doc = await db.lora_jobs.find_one({"_id": ObjectId(job_id)})
    if not doc:
        raise HTTPException(404, "Job not found")
    return _serialize(doc)


@router.get("/{job_id}/stream")
async def stream_job(job_id: str):
    async def event_gen():
        db = get_db()
        if db is None:
            yield {"event": "error", "data": "MongoDB not configured"}
            return
        last_payload: str | None = None
        while True:
            doc = await db.lora_jobs.find_one({"_id": ObjectId(job_id)})
            if not doc:
                yield {"event": "error", "data": "Job not found"}
                return
            serialized = _safe_json(_serialize(doc))
            if serialized != last_payload:
                yield {"event": "update", "data": serialized}
                last_payload = serialized
            status = doc.get("status")
            if status in {"succeeded", "failed", "cancelled"}:
                yield {"event": "done", "data": serialized}
                return
            await asyncio.sleep(2)

    return EventSourceResponse(event_gen())


def _safe_json(obj: Any) -> str:
    import json

    return json.dumps(obj, default=str)
