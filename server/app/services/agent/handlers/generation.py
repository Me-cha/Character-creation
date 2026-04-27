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
from ....db.mongo import get_db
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

_EXECUTABLE_PROVIDER_IDS: dict[str, set[str]] = {
    "image": {"fal", "gemini", "openai", "grok"},
    "video": {"fal", "openrouter"},
    "audio": {"fal", "openrouter"},
    "speech": {"fal", "gemini", "openai", "openrouter"},
}

_SERVICE_DEFAULT_KEYS: dict[str, tuple[str, str, str | None]] = {
    "image": ("imageProviderId", "imageModelId", None),
    "video": ("videoProviderId", "videoModelId", "defaultVideoGenerationType"),
    "audio": ("audioProviderId", "audioModelId", None),
    "speech": ("speechProviderId", "speechModelId", None),
}


def _catalog(service: str) -> dict[str, Any]:
    return _CATALOG_LOADERS[service]()


def _default_provider_model(
    service: str,
    provider_id: str | None,
    model_id: str | None,
    preferred_generation_types: list[str] | None = None,
) -> tuple[str, str]:
    catalog = _catalog(service)
    providers = [
        provider
        for provider in (catalog.get("providers", []) or [])
        if provider.get("id") in _EXECUTABLE_PROVIDER_IDS.get(service, set())
    ]
    if not providers:
        raise RuntimeError(f"No {service} providers configured")
    provider = next((p for p in providers if p.get("id") == provider_id), None)
    if provider is None and model_id:
        provider = next(
            (
                item
                for item in providers
                if any(model.get("id") == model_id for model in item.get("models", []))
            ),
            None,
        )
    if provider is None:
        provider = providers[0]
    models = provider.get("models", []) or []
    if not models:
        raise RuntimeError(
            f"No {service} models configured for provider {provider['id']}"
        )
    model = next((m for m in models if m.get("id") == model_id), None)
    if model is None and preferred_generation_types:
        for generation_type in preferred_generation_types:
            model = next(
                (
                    candidate
                    for candidate in models
                    if generation_type
                    in (candidate.get("supportsGenerationTypes") or [])
                ),
                None,
            )
            if model is not None:
                break
    if (
        model is None
        and preferred_generation_types
        and not provider_id
        and not model_id
    ):
        for generation_type in preferred_generation_types:
            for candidate_provider in providers:
                candidate_model = next(
                    (
                        candidate
                        for candidate in (candidate_provider.get("models", []) or [])
                        if generation_type
                        in (candidate.get("supportsGenerationTypes") or [])
                    ),
                    None,
                )
                if candidate_model is not None:
                    return candidate_provider["id"], candidate_model["id"]
    if model is None:
        model = models[0]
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
    preferred_generation_types: list[str],
) -> str:
    catalog = _catalog(service)
    provider = find_provider(catalog, provider_id)
    model = find_model(provider, model_id)
    supported: list[str] = model.get("supportsGenerationTypes") or []
    default = model.get("defaultGenerationType")

    for candidate in preferred_generation_types:
        if candidate and candidate in supported:
            return candidate

    if default and default in supported:
        return default
    if supported:
        return supported[0]
    return "text-to-image" if service == "image" else f"text-to-{service}"


def _split_url_list(value: Any) -> list[str]:
    if isinstance(value, list):
        return [str(item).strip() for item in value if str(item).strip()]
    if isinstance(value, str):
        return [
            chunk.strip()
            for chunk in value.replace("\n", ",").split(",")
            if chunk.strip()
        ]
    return []


def _unique_values(values: list[str | None]) -> list[str]:
    unique: list[str] = []
    for value in values:
        if not value or value in unique:
            continue
        unique.append(value)
    return unique


async def _fetch_character_defaults(character_id: str | None) -> dict[str, Any]:
    db = get_db()
    if db is None or not character_id:
        return {}
    from bson import ObjectId

    try:
        oid = ObjectId(character_id)
    except Exception:
        return {}
    doc = await db.characters.find_one({"_id": oid})
    if not doc:
        return {}
    return (doc.get("input") or {}).get("postDefaults") or {}


def _service_defaults(
    service: str,
    defaults: dict[str, Any],
) -> tuple[str | None, str | None, str | None]:
    provider_key, model_key, generation_type_key = _SERVICE_DEFAULT_KEYS[service]
    return (
        defaults.get(provider_key),
        defaults.get(model_key),
        defaults.get(generation_type_key) if generation_type_key else None,
    )


def _generation_type_candidates(
    service: str,
    *,
    explicit_generation_type: str | None,
    default_generation_type: str | None,
    reference_images: list[str],
    parameters: dict[str, Any],
) -> list[str]:
    reference_count = len(reference_images)
    has_video_references = bool(_split_url_list(parameters.get("videoUrls")))
    has_audio_references = bool(_split_url_list(parameters.get("audioUrls")))

    heuristic_candidates: list[str | None] = []
    if service == "video":
        if reference_count > 1 or has_video_references or has_audio_references:
            heuristic_candidates.append("reference-to-video")
        if reference_count > 0:
            heuristic_candidates.append("image-to-video")
        heuristic_candidates.append("text-to-video")
    elif service == "image":
        if reference_count > 0:
            heuristic_candidates.append("image-to-image")
        heuristic_candidates.append("text-to-image")
    elif service == "audio":
        if reference_count > 0:
            heuristic_candidates.append("image-to-audio")
        heuristic_candidates.append("text-to-audio")
    elif service == "speech":
        heuristic_candidates.append("text-to-speech")

    return _unique_values(
        [explicit_generation_type, default_generation_type, *heuristic_candidates]
    )


def _model_option(provider: dict[str, Any], model: dict[str, Any]) -> dict[str, Any]:
    return {
        "providerId": provider.get("id"),
        "providerLabel": provider.get("label"),
        "modelId": model.get("id"),
        "modelLabel": model.get("label"),
        "description": model.get("description"),
        "supportsGenerationTypes": model.get("supportsGenerationTypes") or [],
        "defaultGenerationType": model.get("defaultGenerationType"),
    }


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
    defaults = await _fetch_character_defaults(ctx.character_id)
    default_provider_id, default_model_id, default_generation_type = _service_defaults(
        service, defaults
    )
    refs = [u for u in (reference_images or []) if isinstance(u, str) and u]
    params = dict(parameters or {})
    if aspect_ratio is None and service in {"image", "video"}:
        aspect_ratio = defaults.get("defaultAspectRatio") or aspect_ratio
    if duration_sec is None and service == "video":
        default_reel_seconds = defaults.get("defaultReelSeconds")
        if isinstance(default_reel_seconds, int):
            duration_sec = default_reel_seconds
    if negative_prompt is None:
        negative_prompt = defaults.get("defaultNegativePrompt") or None

    generation_type_candidates = _generation_type_candidates(
        service,
        explicit_generation_type=generation_type,
        default_generation_type=default_generation_type,
        reference_images=refs,
        parameters=params,
    )
    provider_id, model_id = _default_provider_model(
        service,
        provider_id or default_provider_id,
        model_id or default_model_id,
        generation_type_candidates,
    )
    gen_type = generation_type or _preferred_generation_type(
        service,
        provider_id,
        model_id,
        generation_type_candidates,
    )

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
        sessionId=f"post-session-{ctx.session_id}",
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


async def _list_generation_options(
    args: dict[str, Any],
    ctx: ToolContext,
) -> dict[str, Any]:
    service = str(args.get("service") or "").strip().lower()
    if service not in _CATALOG_LOADERS:
        return {
            "error": "service must be one of image, video, audio, or speech",
            "service": service,
        }

    requested_generation_type = str(args.get("generationType") or "").strip() or None
    limit = max(1, min(int(args.get("limit") or 24), 60))
    defaults = await _fetch_character_defaults(ctx.character_id)
    default_provider_id, default_model_id, default_generation_type = _service_defaults(
        service, defaults
    )

    options: list[dict[str, Any]] = []
    catalog = _catalog(service)
    for provider in catalog.get("providers", []) or []:
        if provider.get("id") not in _EXECUTABLE_PROVIDER_IDS.get(service, set()):
            continue
        for model in provider.get("models", []) or []:
            supported = model.get("supportsGenerationTypes") or []
            if requested_generation_type and requested_generation_type not in supported:
                continue
            options.append(
                {
                    **_model_option(provider, model),
                    "matchesCharacterDefault": bool(
                        provider.get("id") == default_provider_id
                        and model.get("id") == default_model_id
                    ),
                }
            )

    options.sort(
        key=lambda option: (
            not option.get("matchesCharacterDefault"),
            (
                requested_generation_type
                not in (option.get("supportsGenerationTypes") or [])
                if requested_generation_type
                else False
            ),
            option.get("providerLabel") or "",
            option.get("modelLabel") or "",
        )
    )

    return {
        "service": service,
        "requestedGenerationType": requested_generation_type,
        "characterDefaults": {
            "providerId": default_provider_id,
            "modelId": default_model_id,
            "generationType": default_generation_type,
        },
        "options": options[:limit],
        "total": len(options),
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
            session_id=f"post-session-{ctx.session_id}",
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
    description="Generate a video clip. Supports text-to-video, image-to-video, and reference-to-video. Honors character video defaults when args are omitted.",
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


LIST_GENERATION_OPTIONS = AgentTool(
    name="list_generation_options",
    description=(
        "List executable provider/model options for image, video, audio, or speech generation, "
        "including supported generation types and current character defaults."
    ),
    parameters={
        "type": "object",
        "properties": {
            "service": {
                "type": "string",
                "enum": ["image", "video", "audio", "speech"],
            },
            "generationType": {"type": "string"},
            "limit": {"type": "integer", "minimum": 1, "maximum": 60},
        },
        "required": ["service"],
    },
    handler=_list_generation_options,
)


def register(reg: ToolRegistry) -> None:
    reg.register(LIST_GENERATION_OPTIONS)
    reg.register(GENERATE_IMAGE)
    reg.register(GENERATE_VIDEO)
    reg.register(GENERATE_AUDIO)
    reg.register(GENERATE_SPEECH)
    reg.register(ENHANCE_PROMPT)
