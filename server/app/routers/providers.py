from __future__ import annotations

from fastapi import APIRouter, HTTPException

from ..providers.catalog import get_catalog

router = APIRouter(prefix="/providers", tags=["providers"])


@router.get("/{domain}")
async def list_providers(domain: str):
    try:
        return get_catalog(domain)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
