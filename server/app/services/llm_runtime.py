from __future__ import annotations

from typing import Any

from ..config import get_settings
from ..providers.catalog import load_llm_catalog


class LlmRuntimeError(Exception):
    pass


def resolve_llm_api_key(provider_id: str, api_key_override: str | None = None) -> str:
    api_key = api_key_override or get_settings().provider_api_key(provider_id)
    if not api_key:
        raise LlmRuntimeError(f"Missing API key for LLM provider '{provider_id}'.")
    return api_key


def resolve_llm_model(
    provider_id: str,
    use_case: str,
    model_id: str | None = None,
    *,
    require_tools: bool = False,
) -> dict[str, Any]:
    catalog = load_llm_catalog()
    provider = next(
        (p for p in catalog.get("providers", []) if p["id"] == provider_id), None
    )
    if not provider:
        raise LlmRuntimeError(f"Unknown LLM provider '{provider_id}'")

    models = provider.get("models", [])
    if not models:
        raise LlmRuntimeError(f"No models configured for LLM provider '{provider_id}'")

    if model_id:
        match = next((m for m in models if m["id"] == model_id), None)
        if match:
            return match

    # Narrow to models that advertise this use case.
    supporting = [
        model
        for model in models
        if use_case in model.get("supportsUseCases", [])
        or not model.get("supportsUseCases")
    ]
    candidates = supporting or models

    if require_tools:
        tooled = [m for m in candidates if m.get("supportsTools")]
        if tooled:
            candidates = tooled

    # Prefer models that explicitly mark this use case as default.
    default_match = next(
        (m for m in candidates if use_case in (m.get("defaultForUseCases") or [])),
        None,
    )
    if default_match:
        return default_match

    return candidates[0]
