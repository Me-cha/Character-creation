from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException

from ..models.generation import GenerateRequest, GenerateResponse
from ..services.generation_jobs import (
    enqueue,
    get_job,
    list_active_jobs,
    list_recent_jobs,
)
from ..services.generation_runtime import (
    ProviderError,
    ValidationError,
    execute_generation,
)

router = APIRouter(prefix="/generate", tags=["generate"])


@router.post("")
async def generate(req: GenerateRequest) -> dict[str, Any]:
    """Queue a generation job and return immediately with the job id.

    The client should poll /generate/jobs/{id} for status + artifacts.
    """
    try:
        return await enqueue(req)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/sync", response_model=GenerateResponse)
async def generate_sync(req: GenerateRequest) -> GenerateResponse:
    """Synchronous generation — blocks until complete. Kept for scripts/tests."""
    try:
        return await execute_generation(req)
    except ValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/jobs")
async def jobs(active: bool = False, limit: int = 20) -> list[dict[str, Any]]:
    if active:
        return await list_active_jobs(limit=limit)
    return await list_recent_jobs(limit=limit)


@router.get("/jobs/{job_id}")
async def job(job_id: str) -> dict[str, Any]:
    doc = await get_job(job_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Job not found")
    return doc
