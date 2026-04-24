from __future__ import annotations

from fastapi import APIRouter, HTTPException

from ..models.post_creator import PostCreatorRequest, PostCreatorResponse
from ..services.post_creator import PostCreatorError, create_post_plan

router = APIRouter(prefix="/post-creator", tags=["post-creator"])


@router.post("/plan", response_model=PostCreatorResponse)
async def plan_post(req: PostCreatorRequest) -> PostCreatorResponse:
    try:
        return await create_post_plan(req)
    except PostCreatorError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc
