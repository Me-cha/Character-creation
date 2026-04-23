"""Prompt enhancement via OpenRouter."""
from __future__ import annotations

import re
from typing import Any

from ..clients.openrouter import openrouterClient
from ..config import get_settings
from ..db.mongo import get_db
from ..models.common import now_utc
from ..models.prompt import PromptEnhanceRequest, PromptEnhanceResponse
from ..providers.catalog import load_llm_catalog


SYSTEM_PROMPT = (
    "You are a senior prompt director for professional image and video generation "
    "systems. Rewrite rough user prompts into polished production-ready prompts "
    "while preserving the user's intent.\n\n"
    "Rules:\n"
    "- Prefer concrete scene direction over keyword piles.\n"
    "- Weave in constraints implied by aspect ratio, duration, resolution, audio, "
    "reference-image count, and target provider/model.\n"
    "- Respect negative guidance as things to avoid.\n"
    "- Do not override explicit user requirements.\n"
    "- Return ONLY the final enhanced prompt text. No headings, no JSON, no quotes."
)


class PromptEnhancerError(Exception):
    pass


def _format_parameters(parameters: dict[str, Any]) -> str:
    if not parameters:
        return "(none)"
    return ", ".join(f"{k}={v}" for k, v in parameters.items() if v not in (None, ""))


def _build_user_message(req: PromptEnhanceRequest) -> str:
    lines = [
        f"generationType: {req.generationType}",
        f"parameters: {_format_parameters(req.parameters)}",
        f"referenceImages: {req.referenceImageCount}",
    ]
    if req.targetProviderId or req.targetModelId:
        lines.append(
            f"target: {req.targetProviderId or 'unspecified'} / {req.targetModelId or 'unspecified'}"
        )
    if req.negativePrompt:
        lines.append(f"avoid: {req.negativePrompt}")
    lines.append("")
    lines.append("Raw prompt:")
    lines.append(req.prompt.strip())
    return "\n".join(lines)


def _sanitize(text: str) -> str:
    t = text.strip()
    # strip surrounding code fences
    t = re.sub(r"^```[a-zA-Z]*\n", "", t)
    t = re.sub(r"\n```$", "", t)
    # strip surrounding quotes
    if len(t) >= 2 and ((t[0] == t[-1] == '"') or (t[0] == t[-1] == "'")):
        t = t[1:-1]
    return t.strip()


def _resolve_llm_model(provider_id: str, use_case: str, model_id: str | None) -> dict[str, Any]:
    catalog = load_llm_catalog()
    provider = next((p for p in catalog.get("providers", []) if p["id"] == provider_id), None)
    if not provider:
        raise PromptEnhancerError(f"Unknown LLM provider '{provider_id}'")
    candidates = [m for m in provider.get("models", []) if use_case in m.get("supportsUseCases", []) or not m.get("supportsUseCases")]
    if model_id:
        match = next((m for m in provider["models"] if m["id"] == model_id), None)
        if match:
            return match
    return candidates[0] if candidates else provider["models"][0]


async def enhance_prompt(req: PromptEnhanceRequest) -> PromptEnhanceResponse:
    if not req.prompt.strip():
        raise PromptEnhancerError("Enter a prompt before enhancing.")

    settings = get_settings()
    api_key = req.apiKeyOverride or settings.provider_api_key(req.llmProviderId)
    if not api_key:
        raise PromptEnhancerError(f"Missing API key for LLM provider '{req.llmProviderId}'.")

    model = _resolve_llm_model(req.llmProviderId, req.useCase, req.llmModelId)

    raw = await openrouterClient.generate_text(
        api_key=api_key,
        model=model["id"],
        system=SYSTEM_PROMPT,
        user=_build_user_message(req),
        temperature=model.get("defaultTemperature", 0.4),
        max_tokens=model.get("maxCompletionTokens", 1200),
    )
    enhanced = _sanitize(raw)

    db = get_db()
    if db is not None:
        await db.prompt_enhancements.insert_one(
            {
                "sourcePrompt": req.prompt,
                "enhancedPrompt": enhanced,
                "llmProviderId": req.llmProviderId,
                "llmModelId": model["id"],
                "context": {
                    "generationType": req.generationType,
                    "parameters": req.parameters,
                    "referenceImageCount": req.referenceImageCount,
                    "targetProviderId": req.targetProviderId,
                    "targetModelId": req.targetModelId,
                    "useCase": req.useCase,
                },
                "createdAt": now_utc(),
            }
        )

    return PromptEnhanceResponse(
        prompt=enhanced,
        providerId=req.llmProviderId,
        modelId=model["id"],
        rawResponse=raw,
    )
