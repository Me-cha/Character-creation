from __future__ import annotations

from fastapi import APIRouter, HTTPException

from ..models.prompt import PromptEnhanceRequest, PromptEnhanceResponse
from ..services.prompt_enhancer import PromptEnhancerError, enhance_prompt

router = APIRouter(prefix="/prompts", tags=["prompts"])


@router.post("/enhance", response_model=PromptEnhanceResponse)
async def enhance(req: PromptEnhanceRequest) -> PromptEnhanceResponse:
    try:
        return await enhance_prompt(req)
    except PromptEnhancerError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc
