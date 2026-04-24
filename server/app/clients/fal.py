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


def _build_arguments(ctx: GenerationRequestCtx) -> dict[str, Any]:
    args: dict[str, Any] = {"prompt": ctx.prompt}
    if ctx.negative_prompt:
        args["negative_prompt"] = ctx.negative_prompt
    # image inputs
    if ctx.reference_images:
        if ctx.generation_type == "reference-to-video":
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
        args[target] = value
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
        arguments = _build_arguments(ctx)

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
    if "video" in ctx.generation_type:
        return "video"
    return "image"


def _extract_artifacts(result: dict[str, Any], default_kind: str) -> list[Artifact]:
    out: list[Artifact] = []
    # common fal shapes
    for key in ("images", "video", "videos", "image"):
        value = result.get(key)
        if not value:
            continue
        if isinstance(value, dict):
            value = [value]
        for item in value:
            if isinstance(item, str):
                out.append(Artifact(kind=default_kind, url=item))
            elif isinstance(item, dict) and "url" in item:
                kind = (
                    "video"
                    if key in {"video", "videos"}
                    or item.get("content_type", "").startswith("video/")
                    else default_kind
                )
                out.append(
                    Artifact(
                        kind=kind,  # type: ignore[arg-type]
                        url=item["url"],
                        mimeType=item.get("content_type"),
                    )
                )
    if not out and "url" in result:
        out.append(Artifact(kind=default_kind, url=result["url"]))  # type: ignore[arg-type]
    return out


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
