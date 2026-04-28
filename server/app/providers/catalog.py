"""Load provider catalogs from the shared JSON files under creative-studio/src/config/providers.
Single source of truth for frontend and backend.
"""

from __future__ import annotations

import json
from typing import Any

from ..config import get_settings


_CATALOG_CACHE: dict[str, tuple[int, dict[str, Any]]] = {}


def load_image_catalog() -> dict[str, Any]:
    return _load("imageProviders.json")


def load_video_catalog() -> dict[str, Any]:
    return _load("videoProviders.json")


def load_audio_catalog() -> dict[str, Any]:
    return _load("audioProviders.json")


def load_speech_catalog() -> dict[str, Any]:
    return _load("speechProviders.json")


def load_llm_catalog() -> dict[str, Any]:
    return _load("llmProviders.json")


def load_media_catalog() -> dict[str, Any]:
    """Merged image + video catalog (shape matches frontend mediaProviderCatalog)."""
    merged: dict[str, Any] = {"providers": []}
    seen: dict[str, dict[str, Any]] = {}
    for cat in (load_image_catalog(), load_video_catalog()):
        for provider in cat.get("providers", []):
            pid = provider["id"]
            if pid not in seen:
                clone = {**provider, "models": list(provider.get("models", []))}
                seen[pid] = clone
                merged["providers"].append(clone)
                continue
            existing = seen[pid]
            known = {m["id"] for m in existing["models"]}
            for model in provider.get("models", []):
                if model["id"] not in known:
                    existing["models"].append(model)
                    known.add(model["id"])
    return merged


def get_catalog(domain: str) -> dict[str, Any]:
    if domain == "image":
        return load_image_catalog()
    if domain == "video":
        return load_video_catalog()
    if domain == "audio":
        return load_audio_catalog()
    if domain == "speech":
        return load_speech_catalog()
    if domain == "llm":
        return load_llm_catalog()
    if domain == "media":
        return load_media_catalog()
    raise ValueError(f"Unknown provider domain: {domain}")


def find_provider(catalog: dict[str, Any], provider_id: str) -> dict[str, Any]:
    for provider in catalog.get("providers", []):
        if provider["id"] == provider_id:
            return provider
    raise LookupError(f"Provider '{provider_id}' not found in catalog")


def find_model(provider: dict[str, Any], model_id: str) -> dict[str, Any]:
    for model in provider.get("models", []):
        if model["id"] == model_id:
            return model
    raise LookupError(
        f"Model '{model_id}' not found on provider '{provider.get('id')}'"
    )


def _load(filename: str) -> dict[str, Any]:
    path = get_settings().providers_dir / filename
    cache_key = str(path)
    mtime_ns = path.stat().st_mtime_ns
    cached = _CATALOG_CACHE.get(cache_key)
    if cached and cached[0] == mtime_ns:
        return cached[1]
    with path.open("r", encoding="utf-8") as fh:
        catalog = json.load(fh)
    _CATALOG_CACHE[cache_key] = (mtime_ns, catalog)
    return catalog
