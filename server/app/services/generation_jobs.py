"""Async job queue for generation requests.

POST /generate returns a job id immediately. A background worker pool
(bounded by GENERATION_WORKERS) runs the actual generation. The frontend
polls /generate/jobs/{id} to track progress and survive page refreshes.
"""
from __future__ import annotations

import asyncio
import logging
import uuid
from typing import Any

from bson import ObjectId

from ..config import get_settings
from ..db.mongo import get_db
from ..models.common import now_utc
from ..models.generation import GenerateRequest
from .generation_runtime import (
    ProviderError,
    ValidationError,
    execute_generation,
)

logger = logging.getLogger(__name__)

_SEMAPHORE: asyncio.Semaphore | None = None
_ACTIVE_TASKS: set[asyncio.Task] = set()


def _get_semaphore() -> asyncio.Semaphore:
    global _SEMAPHORE
    if _SEMAPHORE is None:
        n = max(1, get_settings().generation_workers)
        _SEMAPHORE = asyncio.Semaphore(n)
    return _SEMAPHORE


def _summarise_refs(refs: list[str]) -> list[str]:
    out: list[str] = []
    for r in refs or []:
        if r.startswith("data:"):
            out.append(f"data-uri:{len(r)}b")
        else:
            out.append(r)
    return out


async def enqueue(req: GenerateRequest) -> dict[str, Any]:
    """Create a job doc and spawn a background worker. Returns the job doc."""
    db = get_db()
    if db is None:
        raise RuntimeError("MongoDB not configured — cannot queue jobs.")

    doc = {
        "service": req.service,
        "providerId": req.providerId,
        "modelId": req.modelId,
        "generationType": req.generationType,
        "prompt": req.prompt,
        "negativePrompt": req.negativePrompt,
        "parameters": req.parameters,
        "referenceImages": _summarise_refs(req.referenceImages),
        "characterId": req.characterId,
        "shotId": req.shotId,
        "status": "queued",
        "createdAt": now_utc(),
        "updatedAt": now_utc(),
    }
    res = await db.generation_jobs.insert_one(doc)
    job_id = str(res.inserted_id)

    task = asyncio.create_task(_run_job(job_id, req))
    _ACTIVE_TASKS.add(task)
    task.add_done_callback(_ACTIVE_TASKS.discard)

    doc["_id"] = res.inserted_id
    return _serialize(doc)


async def _run_job(job_id: str, req: GenerateRequest) -> None:
    sem = _get_semaphore()
    db = get_db()
    if db is None:
        return

    # Mark pending-in-queue (already queued). Nothing to update until we acquire.
    async with sem:
        await db.generation_jobs.update_one(
            {"_id": ObjectId(job_id)},
            {"$set": {"status": "running", "startedAt": now_utc(), "updatedAt": now_utc()}},
        )
        try:
            response = await execute_generation(req)
            await db.generation_jobs.update_one(
                {"_id": ObjectId(job_id)},
                {
                    "$set": {
                        "status": "succeeded",
                        "result": response.model_dump(),
                        "resultId": response.id,
                        "artifacts": [a.model_dump() for a in response.artifacts],
                        "durationMs": response.durationMs,
                        "costUsd": response.costUsd,
                        "costInr": response.costInr,
                        "inrRate": response.inrRate,
                        "completedAt": now_utc(),
                        "updatedAt": now_utc(),
                    }
                },
            )
        except (ValidationError, ProviderError) as exc:
            logger.warning("Job %s failed: %s", job_id, exc)
            await db.generation_jobs.update_one(
                {"_id": ObjectId(job_id)},
                {
                    "$set": {
                        "status": "failed",
                        "errorMessage": str(exc),
                        "errorKind": type(exc).__name__,
                        "completedAt": now_utc(),
                        "updatedAt": now_utc(),
                    }
                },
            )
        except Exception as exc:  # noqa: BLE001
            logger.exception("Job %s crashed", job_id)
            await db.generation_jobs.update_one(
                {"_id": ObjectId(job_id)},
                {
                    "$set": {
                        "status": "failed",
                        "errorMessage": str(exc),
                        "errorKind": "InternalError",
                        "completedAt": now_utc(),
                        "updatedAt": now_utc(),
                    }
                },
            )


def _serialize(doc: dict[str, Any]) -> dict[str, Any]:
    if not doc:
        return doc
    out = dict(doc)
    _id = out.pop("_id", None)
    if _id is not None:
        out["id"] = str(_id)
    else:
        out.setdefault("id", uuid.uuid4().hex)
    return out


async def get_job(job_id: str) -> dict[str, Any] | None:
    db = get_db()
    if db is None:
        return None
    doc = await db.generation_jobs.find_one({"_id": ObjectId(job_id)})
    return _serialize(doc) if doc else None


async def list_active_jobs(limit: int = 50) -> list[dict[str, Any]]:
    db = get_db()
    if db is None:
        return []
    cursor = (
        db.generation_jobs.find({"status": {"$in": ["queued", "running"]}})
        .sort("createdAt", -1)
        .limit(limit)
    )
    return [_serialize(d) async for d in cursor]


async def list_recent_jobs(limit: int = 20) -> list[dict[str, Any]]:
    db = get_db()
    if db is None:
        return []
    cursor = db.generation_jobs.find({}).sort("createdAt", -1).limit(limit)
    return [_serialize(d) async for d in cursor]
