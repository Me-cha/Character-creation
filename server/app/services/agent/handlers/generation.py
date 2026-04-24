"""Generation tool handlers.

Wraps :func:`execute_generation` so the agent can call image/video/audio/speech
pipelines as discrete tools. Handler inputs are normalized so the LLM can pass
natural fields (``aspectRatio``, ``durationSec``) and we map them into
provider-specific parameter keys.
"""

from __future__ import annotations

import logging
from typing import Any

from ....clients.openrouter import openrouterClient
from ....config import get_settings
from ....models.common import Artifact
from ....models.generation import GenerateRequest
from ....providers.catalog import (
    find_model,
    find_provider,
    load_audio_catalog,
    load_image_catalog,
    load_speech_catalog,
    load_video_catalog,
)
from ...generation_runtime import execute_generation
from ..tools import AgentTool, ToolContext, ToolRegistry

logger = logging.getLogger(__name__)


_CATALOG_LOADERS = {
    "image": load_image_catalog,
    "video": load_video_catalog,
    "audio": load_audio_catalog,
    "speech": load_speech_catalog,
}


def _catalog(service: str) -> dict[str, Any]:
    return _CATALOG_LOADERS[service]()


def _default_provider_model(
    service: str,
    provider_id: str | None,
    model_id: str | None,
) -> tuple[str, str]:
    catalog = _catalog(service)
    providers = catalog.get("providers", []) or []
    if not providers:
        raise RuntimeError(f"No {service} providers configured")
    provider = next((p for p in providers if p.get("id") == provider_id), providers[0])
    models = provider.get("models", []) or []
    if not models:
        raise RuntimeError(
            f"No {service} models configured for provider {provider['id']}"
        )
    model = next((m for m in models if m.get("id") == model_id), models[0])
    return provider["id"], model["id"]


def _first_supported_generation_type(
    service: str, provider_id: str, model_id: str
) -> str:
    catalog = _catalog(service)
    provider = find_provider(catalog, provider_id)
    model = find_model(provider, model_id)
    supported = model.get("supportsGenerationTypes") or []
    if not supported:
        return "text-to-image" if service == "image" else f"text-to-{service}"
    return supported[0]


def _preferred_generation_type(
    service: str,
    provider_id: str,
    model_id: str,
    has_references: bool,
) -> str:
    """Pick generationType, preferring image-to-X when refs are supplied."""
    catalog = _catalog(service)
    provider = find_provider(catalog, provider_id)
    model = find_model(provider, model_id)
    supported: list[str] = model.get("supportsGenerationTypes") or []
    default = model.get("defaultGenerationType")

    if has_references:
        for candidate in (
            f"image-to-{service}",
            "image-to-image" if service == "image" else None,
            "reference-to-video" if service == "video" else None,
        ):
            if candidate and candidate in supported:
                return candidate

    if default and default in supported:
        return default
    if supported:
        return supported[0]
    return "text-to-image" if service == "image" else f"text-to-{service}"


def _merge_prompt(prompt: str, must: list[str], avoid: list[str]) -> tuple[str, str]:
    clean = prompt.strip()
    must_fragment = ", ".join(m.strip() for m in must if m.strip())
    if must_fragment:
        clean = f"{clean}. Must include: {must_fragment}"
    negative = ", ".join(a.strip() for a in avoid if a.strip()) or ""
    return clean, negative


def _apply_aspect_ratio(
    service: str, parameters: dict[str, Any], aspect: str | None
) -> None:
    if not aspect:
        return
    parameters.setdefault("aspect_ratio", aspect)
    parameters.setdefault("aspectRatio", aspect)
    if service == "image":
        parameters.setdefault("image_size", aspect)


def _apply_duration(
    service: str, parameters: dict[str, Any], duration: int | None
) -> None:
    if duration is None:
        return
    parameters.setdefault("duration", duration)
    if service == "video":
        parameters.setdefault("num_frames", int(duration) * 24)
        parameters.setdefault("seconds", duration)


async def _invoke_generation(
    *,
    service: str,
    ctx: ToolContext,
    prompt: str,
    provider_id: str | None,
    model_id: str | None,
    generation_type: str | None,
    aspect_ratio: str | None,
    duration_sec: int | None,
    must_include: list[str] | None,
    avoid: list[str] | None,
    reference_images: list[str] | None,
    parameters: dict[str, Any] | None,
    negative_prompt: str | None,
) -> dict[str, Any]:
    provider_id, model_id = _default_provider_model(service, provider_id, model_id)
    refs = [u for u in (reference_images or []) if isinstance(u, str) and u]
    gen_type = generation_type or _preferred_generation_type(
        service, provider_id, model_id, has_references=bool(refs)
    )

    params = dict(parameters or {})
    _apply_aspect_ratio(service, params, aspect_ratio)
    _apply_duration(service, params, duration_sec)

    prompt_final, merged_neg = _merge_prompt(prompt, must_include or [], avoid or [])
    neg = negative_prompt or merged_neg or None

    req = GenerateRequest(
        service=service,  # type: ignore[arg-type]
        providerId=provider_id,
        modelId=model_id,
        generationType=gen_type,  # type: ignore[arg-type]
        prompt=prompt_final,
        negativePrompt=neg,
        referenceImages=refs,
        parameters=params,
        characterId=ctx.character_id,
    )
    resp = await execute_generation(req)
    return {
        "id": resp.id,
        "providerId": provider_id,
        "modelId": model_id,
        "generationType": gen_type,
        "artifacts": [a.model_dump() for a in resp.artifacts],
        "durationMs": resp.durationMs,
        "costUsd": resp.costUsd,
        "costInr": resp.costInr,
        "outputDir": resp.outputDir,
        "revisedPrompt": resp.revisedPrompt,
    }


def _kwargs_from_args(args: dict[str, Any]) -> dict[str, Any]:
    return {
        "prompt": args.get("prompt") or "",
        "provider_id": args.get("providerId"),
        "model_id": args.get("modelId"),
        "generation_type": args.get("generationType"),
        "aspect_ratio": args.get("aspectRatio"),
        "duration_sec": args.get("durationSec"),
        "must_include": args.get("mustInclude"),
        "avoid": args.get("avoid"),
        "reference_images": args.get("referenceImages"),
        "parameters": args.get("parameters"),
        "negative_prompt": args.get("negativePrompt"),
    }


async def _generate_image(args: dict[str, Any], ctx: ToolContext) -> dict[str, Any]:
    return await _invoke_generation(service="image", ctx=ctx, **_kwargs_from_args(args))


async def _generate_video(args: dict[str, Any], ctx: ToolContext) -> dict[str, Any]:
    return await _invoke_generation(service="video", ctx=ctx, **_kwargs_from_args(args))


async def _generate_audio(args: dict[str, Any], ctx: ToolContext) -> dict[str, Any]:
    return await _invoke_generation(service="audio", ctx=ctx, **_kwargs_from_args(args))


async def _generate_speech(args: dict[str, Any], ctx: ToolContext) -> dict[str, Any]:
    params = dict(args.get("parameters") or {})
    voice = args.get("voiceId")
    if voice:
        params.setdefault("voice", voice)
    merged = dict(args)
    merged["parameters"] = params
    return await _invoke_generation(
        service="speech", ctx=ctx, **_kwargs_from_args(merged)
    )


async def _enhance_prompt(args: dict[str, Any], ctx: ToolContext) -> dict[str, Any]:
    prompt = (args.get("prompt") or "").strip()
    instruction = (
        args.get("instruction")
        or "Rewrite this prompt for a diffusion model. Preserve subject and style; "
        "tighten lighting, lens, composition. Return prompt only."
    )
    if not prompt:
        return {"error": "prompt is required"}
    settings = get_settings()
    api_key = settings.provider_api_key("openrouter")
    if not api_key:
        return {"error": "OpenRouter API key missing"}
    model = args.get("model") or ctx.llm_model_id
    try:
        text = await openrouterClient.generate_text(
            api_key=api_key,
            model=model,
            system="You are a prompt engineer for image and video generation.",
            user=f"{instruction}\n\nPrompt:\n{prompt}",
            temperature=0.4,
            max_tokens=400,
        )
    except Exception as exc:  # noqa: BLE001
        return {"error": str(exc)}
    return {"prompt": text.strip(), "model": model}


GENERATE_IMAGE = AgentTool(
    name="generate_image",
    description=(
        "Generate an image. Use dataset reference URLs from "
        "select_dataset_references for identity consistency."
    ),
    parameters={
        "type": "object",
        "properties": {
            "prompt": {"type": "string"},
            "providerId": {"type": "string"},
            "modelId": {"type": "string"},
            "generationType": {"type": "string"},
            "aspectRatio": {"type": "string"},
            "referenceImages": {"type": "array", "items": {"type": "string"}},
            "mustInclude": {"type": "array", "items": {"type": "string"}},
            "avoid": {"type": "array", "items": {"type": "string"}},
            "negativePrompt": {"type": "string"},
            "parameters": {"type": "object"},
        },
        "required": ["prompt"],
    },
    handler=_generate_image,
    side_effect=True,
    planner_visible=False,
)


GENERATE_VIDEO = AgentTool(
    name="generate_video",
    description="Generate a video clip. Supports text-to-video, image-to-video, and reference-to-video.",
    parameters={
        "type": "object",
        "properties": {
            "prompt": {"type": "string"},
            "providerId": {"type": "string"},
            "modelId": {"type": "string"},
            "generationType": {"type": "string"},
            "aspectRatio": {"type": "string"},
            "durationSec": {"type": "integer", "minimum": 1, "maximum": 30},
            "referenceImages": {"type": "array", "items": {"type": "string"}},
            "mustInclude": {"type": "array", "items": {"type": "string"}},
            "avoid": {"type": "array", "items": {"type": "string"}},
            "negativePrompt": {"type": "string"},
            "parameters": {"type": "object"},
        },
        "required": ["prompt"],
    },
    handler=_generate_video,
    side_effect=True,
    planner_visible=False,
)


GENERATE_AUDIO = AgentTool(
    name="generate_audio",
    description="Generate background music or SFX.",
    parameters={
        "type": "object",
        "properties": {
            "prompt": {"type": "string"},
            "providerId": {"type": "string"},
            "modelId": {"type": "string"},
            "generationType": {"type": "string"},
            "durationSec": {"type": "integer", "minimum": 1, "maximum": 120},
            "parameters": {"type": "object"},
        },
        "required": ["prompt"],
    },
    handler=_generate_audio,
    side_effect=True,
    planner_visible=False,
)


GENERATE_SPEECH = AgentTool(
    name="generate_speech",
    description="Synthesize a voiceover line. Honors character postDefaults.speechVoiceId when unset.",
    parameters={
        "type": "object",
        "properties": {
            "prompt": {"type": "string", "description": "Text to speak"},
            "providerId": {"type": "string"},
            "modelId": {"type": "string"},
            "voiceId": {"type": "string"},
            "generationType": {"type": "string"},
            "parameters": {"type": "object"},
        },
        "required": ["prompt"],
    },
    handler=_generate_speech,
    side_effect=True,
    planner_visible=False,
)


ENHANCE_PROMPT = AgentTool(
    name="enhance_prompt",
    description="Rewrite a prompt for image/video generation, preserving intent.",
    parameters={
        "type": "object",
        "properties": {
            "prompt": {"type": "string"},
            "instruction": {"type": "string"},
            "model": {"type": "string"},
        },
        "required": ["prompt"],
    },
    handler=_enhance_prompt,
)


def register(reg: ToolRegistry) -> None:
    reg.register(GENERATE_IMAGE)
    reg.register(GENERATE_VIDEO)
    reg.register(GENERATE_AUDIO)
    reg.register(GENERATE_SPEECH)
    reg.register(ENHANCE_PROMPT)
