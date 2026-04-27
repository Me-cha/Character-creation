"""OpenRouter video generation client.

Uses OpenRouter's asynchronous ``/api/v1/videos`` workflow for text-to-video,
image-to-video, and reference-to-video models.
"""

from __future__ import annotations

import asyncio
from typing import Any

import httpx

from ..models.common import Artifact
from .base import GenerationRequestCtx, GenerationResult

BASE_URL = "https://openrouter.ai/api/v1"

_COMMON_HEADERS = {
    "HTTP-Referer": "https://ai-persona-studio.local",
    "X-Title": "AI Persona Studio",
}

_TOP_LEVEL_PARAM_MAP = {
    "aspectRatio": "aspect_ratio",
    "resolution": "resolution",
    "size": "size",
    "generateAudio": "generate_audio",
    "callbackUrl": "callback_url",
    "seed": "seed",
    "duration": "duration",
}

_RESERVED_PARAM_KEYS = {
    "aspectRatio",
    "resolution",
    "size",
    "generateAudio",
    "callbackUrl",
    "seed",
    "duration",
    "seconds",
    "numFrames",
    "endImageUrl",
}


def _clean_urls(value: Any) -> list[str]:
    if isinstance(value, list):
        return [str(item).strip() for item in value if str(item).strip()]
    if isinstance(value, str):
        return [
            chunk.strip()
            for chunk in value.replace("\n", ",").split(",")
            if chunk.strip()
        ]
    return []


def _coerce_value(value: Any) -> Any:
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered == "true":
            return True
        if lowered == "false":
            return False
        if lowered.isdigit():
            try:
                return int(lowered)
            except ValueError:
                return value
    return value


def _camel_to_snake(name: str) -> str:
    result: list[str] = []
    for ch in name:
        if ch.isupper():
            result.append("_")
            result.append(ch.lower())
        else:
            result.append(ch)
    return "".join(result).lstrip("_")


def _provider_slug(model_id: str) -> str:
    return model_id.split("/", 1)[0]


def _image_part(url: str) -> dict[str, Any]:
    return {"type": "image_url", "image_url": {"url": url}}


def _frame_part(url: str, frame_type: str) -> dict[str, Any]:
    part = _image_part(url)
    part["frame_type"] = frame_type
    return part


def _absolute_url(url: str) -> str:
    if url.startswith("http://") or url.startswith("https://"):
        return url
    if url.startswith("/"):
        return f"{BASE_URL}{url}"
    return f"{BASE_URL}/{url.lstrip('/')}"


def _build_payload(ctx: GenerationRequestCtx) -> dict[str, Any]:
    params = dict(ctx.parameters or {})
    payload: dict[str, Any] = {
        "model": ctx.model["id"],
        "prompt": ctx.prompt,
    }
    if ctx.session_id:
        payload["session_id"] = ctx.session_id

    for source_key, target_key in _TOP_LEVEL_PARAM_MAP.items():
        value = params.get(source_key)
        if value in (None, ""):
            continue
        payload[target_key] = _coerce_value(value)

    if ctx.generation_type == "image-to-video":
        frame_images: list[dict[str, Any]] = []
        if ctx.reference_images:
            frame_images.append(_frame_part(ctx.reference_images[0], "first_frame"))
        end_image = str(params.get("endImageUrl") or "").strip()
        if end_image:
            frame_images.append(_frame_part(end_image, "last_frame"))
        elif len(ctx.reference_images) > 1:
            frame_images.append(_frame_part(ctx.reference_images[1], "last_frame"))
        if frame_images:
            payload["frame_images"] = frame_images
    elif ctx.generation_type == "reference-to-video" and ctx.reference_images:
        payload["input_references"] = [
            _image_part(url)
            for url in ctx.reference_images
            if isinstance(url, str) and url
        ]

    provider_options: dict[str, Any] = {}
    if ctx.negative_prompt:
        provider_options["negative_prompt"] = ctx.negative_prompt

    for key, value in params.items():
        if value in (None, "") or key in _RESERVED_PARAM_KEYS:
            continue
        if key == "videoUrls":
            media_urls = _clean_urls(value)
            if media_urls:
                provider_options["video_urls"] = media_urls
            continue
        if key == "audioUrls":
            media_urls = _clean_urls(value)
            if media_urls:
                provider_options["audio_urls"] = media_urls
            continue

        provider_options[_camel_to_snake(key)] = _coerce_value(value)

    if provider_options:
        payload["provider"] = {
            "options": {
                _provider_slug(ctx.model["id"]): provider_options,
            }
        }

    return payload


class OpenRouterVideoClient:
    async def generate(self, ctx: GenerationRequestCtx) -> GenerationResult:
        if not ctx.api_key:
            raise RuntimeError("OpenRouter API key is required.")

        headers = {
            "Authorization": f"Bearer {ctx.api_key}",
            "Content-Type": "application/json",
            **_COMMON_HEADERS,
        }
        payload = _build_payload(ctx)

        async with httpx.AsyncClient(timeout=300) as client:
            submit = await client.post(
                f"{BASE_URL}/videos", headers=headers, json=payload
            )
            if submit.status_code >= 400:
                body_text = submit.text[:500]
                raise RuntimeError(
                    f"OpenRouter video submit failed ({submit.status_code}): {body_text}"
                )

            job = submit.json()
            poll_url = _absolute_url(
                str(job.get("polling_url") or f"/videos/{job.get('id')}")
            )

            for _ in range(120):
                poll = await client.get(poll_url, headers=headers)
                if poll.status_code >= 400:
                    body_text = poll.text[:500]
                    raise RuntimeError(
                        f"OpenRouter video polling failed ({poll.status_code}): {body_text}"
                    )

                status_payload = poll.json()
                status = str(status_payload.get("status") or "").lower()
                if status == "completed":
                    urls = [
                        str(url).strip()
                        for url in (status_payload.get("unsigned_urls") or [])
                        if str(url).strip()
                    ]
                    if not urls:
                        raise RuntimeError(
                            "OpenRouter video job completed but returned no video URLs."
                        )
                    return GenerationResult(
                        artifacts=[Artifact(kind="video", url=url) for url in urls],
                        meta={"job": status_payload},
                    )
                if status in {"failed", "cancelled", "canceled", "expired"}:
                    error = (
                        status_payload.get("error") or "Unknown video generation error."
                    )
                    raise RuntimeError(str(error))

                await asyncio.sleep(5)

        raise RuntimeError("OpenRouter video generation timed out before completion.")


openrouterVideoClient = OpenRouterVideoClient()
