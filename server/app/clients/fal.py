"""fal.ai client: image-editing models + video models + LoRA training endpoints.

Uses fal_client's async interface. Keeps the call shape flexible because fal
model schemas vary per endpoint.
"""

from __future__ import annotations

import asyncio
import os
from typing import Any

import fal_client

from ..models.common import Artifact
from .base import GenerationRequestCtx, GenerationResult


def _ensure_env(api_key: str) -> None:
    # fal_client reads FAL_KEY from env at call time.
    if api_key:
        os.environ["FAL_KEY"] = api_key


def _coerce_number(value: Any) -> Any:
    if isinstance(value, str) and value.strip() == "":
        return None
    try:
        if isinstance(value, str) and "." in value:
            return float(value)
        return int(value) if value is not None else None
    except (TypeError, ValueError):
        return value


def _split_url_list(value: Any) -> list[str] | None:
    if isinstance(value, list):
        items = [str(v).strip() for v in value if str(v).strip()]
        return items or None
    if isinstance(value, str):
        items = [chunk.strip() for chunk in value.replace("\n", ",").split(",")]
        items = [chunk for chunk in items if chunk]
        return items or None
    return None


# fal endpoints whose primary text input is not "prompt".
_PROMPT_KEY_BY_ENDPOINT: dict[str, str] = {
    "fal-ai/elevenlabs/sound-effects/v2": "text",
    "fal-ai/f5-tts": "gen_text",
    "fal-ai/ace-step": "tags",
}

# Param keys that fal expects as booleans even though the catalog ships them
# as "true"/"false" select strings.
_BOOL_PARAM_KEYS: set[str] = {
    "instrumental",
    "is_instrumental",
    "force_instrumental",
    "lyrics_optimizer",
    "respect_sections_durations",
    "loop",
    "use_speaker_boost",
    "remove_silence",
    "mask_away_clip",
    "timestamps",
    "generate_audio",
    "enable_safety_checker",
}


def _coerce_bool_string(value: Any) -> Any:
    if isinstance(value, str):
        low = value.strip().lower()
        if low == "true":
            return True
        if low == "false":
            return False
    return value


def _build_arguments(ctx: GenerationRequestCtx, endpoint: str) -> dict[str, Any]:
    prompt_key = _PROMPT_KEY_BY_ENDPOINT.get(endpoint, "prompt")
    args: dict[str, Any] = {prompt_key: ctx.prompt}
    if ctx.negative_prompt:
        args["negative_prompt"] = ctx.negative_prompt
    # image inputs
    if ctx.reference_images:
        if ctx.generation_type == "reference-to-video":
            if endpoint == "xai/grok-imagine-video/reference-to-video":
                args["reference_image_urls"] = list(ctx.reference_images)
            else:
                args["image_urls"] = list(ctx.reference_images)
        else:
            args["image_url"] = ctx.reference_images[0]
            if len(ctx.reference_images) > 1:
                args["image_urls"] = ctx.reference_images

    # camelCase -> snake_case passthrough for common keys
    key_map = {
        "aspectRatio": "aspect_ratio",
        "negativePrompt": "negative_prompt",
        "generateAudio": "generate_audio",
        "cfgScale": "cfg_scale",
        "shotType": "shot_type",
        "multiPrompt": "multi_prompt",
        "numFrames": "num_frames",
        "stepMultiplier": "step_multiplier",
        "enableSafetyChecker": "enable_safety_checker",
        "outputFormat": "output_format",
        "numImages": "num_images",
        "endImageUrl": "end_image_url",
        "videoUrls": "video_urls",
        "audioUrls": "audio_urls",
    }

    for key, value in ctx.parameters.items():
        if value is None or value == "":
            continue
        target = key_map.get(key, _camel_to_snake(key))
        if key in {"seed", "duration", "numFrames", "stepMultiplier"}:
            value = _coerce_number(value)
            if value is None:
                continue
        if key in {"multiPrompt", "elements"} and isinstance(value, str):
            value = _try_parse_json(value)
            if value is None:
                continue
        if key in {"videoUrls", "audioUrls"}:
            value = _split_url_list(value)
            if value is None:
                continue
        if target in _BOOL_PARAM_KEYS:
            value = _coerce_bool_string(value)
        args[target] = value

    # Nest minimax-music sample_rate / bitrate / format into audio_setting.
    if "minimax-music" in endpoint:
        audio_setting: dict[str, Any] = {}
        if "sample_rate" in args:
            audio_setting["sample_rate"] = _coerce_number(args.pop("sample_rate"))
        if "bitrate" in args:
            audio_setting["bitrate"] = _coerce_number(args.pop("bitrate"))
        if "audio_format" in args:
            audio_setting["format"] = args.pop("audio_format")
        if audio_setting:
            args["audio_setting"] = audio_setting

    # f5-tts uses ref_audio_url + ref_text + model_type; rename our catalog keys.
    if endpoint == "fal-ai/f5-tts":
        if "ref_audio_url" in args:
            args["ref_audio_url"] = args["ref_audio_url"]
        if "model_type" not in args:
            args["model_type"] = "F5-TTS"

    return args


def _try_parse_json(text: str) -> Any:
    import json

    text = text.strip()
    if not text or text.lower() == "null":
        return None
    try:
        return json.loads(text)
    except Exception:
        return None


def _camel_to_snake(name: str) -> str:
    result = []
    for ch in name:
        if ch.isupper():
            result.append("_")
            result.append(ch.lower())
        else:
            result.append(ch)
    return "".join(result).lstrip("_")


class FalClient:
    async def generate(self, ctx: GenerationRequestCtx) -> GenerationResult:
        _ensure_env(ctx.api_key)
        endpoints = ctx.model.get("endpoints") or {}
        endpoint = endpoints.get(ctx.generation_type) or ctx.model["id"]
        arguments = _build_arguments(ctx, endpoint)

        loop = asyncio.get_event_loop()
        result: dict[str, Any] = await loop.run_in_executor(
            None, lambda: fal_client.subscribe(endpoint, arguments=arguments)
        )

        artifacts = _extract_artifacts(result, default_kind=_default_kind(ctx))
        return GenerationResult(
            artifacts=artifacts,
            revised_prompt=result.get("revised_prompt"),
            meta={"raw": result},
        )


def _default_kind(ctx: GenerationRequestCtx) -> str:
    gt = ctx.generation_type or ""
    if (
        gt.startswith("text-to-audio")
        or gt.startswith("text-to-speech")
        or gt == "image-to-audio"
    ):
        return "audio"
    if "video" in gt:
        return "video"
    return "image"


def _extract_artifacts(result: dict[str, Any], default_kind: str) -> list[Artifact]:
    out: list[Artifact] = []
    # common fal shapes (image, video, and audio variants)
    audio_keys = {"audio", "audio_file", "audio_url", "audio_files"}
    for key in (
        "images",
        "video",
        "videos",
        "image",
        "audio",
        "audio_file",
        "audio_url",
        "audio_files",
    ):
        value = result.get(key)
        if not value:
            continue
        if isinstance(value, dict):
            value = [value]
        elif isinstance(value, str):
            # audio_url style: a bare URL string
            kind = "audio" if key in audio_keys else default_kind
            out.append(Artifact(kind=kind, url=value))  # type: ignore[arg-type]
            continue
        for item in value:
            if isinstance(item, str):
                kind = "audio" if key in audio_keys else default_kind
                out.append(Artifact(kind=kind, url=item))  # type: ignore[arg-type]
            elif isinstance(item, dict) and "url" in item:
                content_type = item.get("content_type") or ""
                if key in audio_keys or content_type.startswith("audio/"):
                    kind = "audio"
                elif key in {"video", "videos"} or content_type.startswith("video/"):
                    kind = "video"
                else:
                    kind = default_kind
                out.append(
                    Artifact(
                        kind=kind,  # type: ignore[arg-type]
                        url=item["url"],
                        mimeType=content_type or None,
                    )
                )
    if not out and "url" in result:
        out.append(Artifact(kind=default_kind, url=result["url"]))  # type: ignore[arg-type]
    # Dedupe: some fal endpoints surface the same media under multiple keys
    # (e.g. both "video" and "videos"). Collapse on URL while preserving order.
    seen: set[str] = set()
    deduped: list[Artifact] = []
    for art in out:
        if art.url in seen:
            continue
        seen.add(art.url)
        deduped.append(art)
    return deduped


falClient = FalClient()


async def fal_upload_file(path: str, api_key: str) -> str:
    _ensure_env(api_key)
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, lambda: fal_client.upload_file(path))


async def fal_submit(endpoint: str, arguments: dict[str, Any], api_key: str) -> str:
    _ensure_env(api_key)
    loop = asyncio.get_event_loop()
    handle = await loop.run_in_executor(
        None, lambda: fal_client.submit(endpoint, arguments=arguments)
    )
    return handle.request_id


async def fal_status(endpoint: str, request_id: str, api_key: str) -> dict[str, Any]:
    _ensure_env(api_key)
    loop = asyncio.get_event_loop()
    status = await loop.run_in_executor(
        None, lambda: fal_client.status(endpoint, request_id, with_logs=True)
    )
    # normalize to dict
    return _status_to_dict(status)


async def fal_result(endpoint: str, request_id: str, api_key: str) -> dict[str, Any]:
    _ensure_env(api_key)
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(
        None, lambda: fal_client.result(endpoint, request_id)
    )


def _status_to_dict(status: Any) -> dict[str, Any]:
    if isinstance(status, dict):
        return status
    data = {"status": type(status).__name__}
    for attr in ("logs", "metrics", "queue_position"):
        if hasattr(status, attr):
            data[attr] = getattr(status, attr)
    return data
