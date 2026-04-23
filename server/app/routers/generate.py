from __future__ import annotations

from fastapi import APIRouter, HTTPException

from ..models.generation import GenerateRequest, GenerateResponse
from ..services.generation_runtime import (
    ProviderError,
    ValidationError,
    execute_generation,
)

router = APIRouter(prefix="/generate", tags=["generate"])


@router.post("", response_model=GenerateResponse)
async def generate(req: GenerateRequest) -> GenerateResponse:
    try:
        return await execute_generation(req)
    except ValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
