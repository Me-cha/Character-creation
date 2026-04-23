from __future__ import annotations

from fastapi import APIRouter, HTTPException

from ..providers.catalog import get_catalog

router = APIRouter(prefix="/providers", tags=["providers"])


@router.get("/{domain}")
async def list_providers(domain: str):
    try:
        catalog = get_catalog(domain)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    # Redact apiKey.envKey so the frontend doesn't think keys live in browser env anymore.
    sanitized = {"providers": []}
    for provider in catalog.get("providers", []):
        clone = dict(provider)
        if "apiKey" in clone:
            api_key = dict(clone["apiKey"])
            api_key.pop("envKey", None)
            api_key["managedServerSide"] = True
            clone["apiKey"] = api_key
        sanitized["providers"].append(clone)
    return sanitized
