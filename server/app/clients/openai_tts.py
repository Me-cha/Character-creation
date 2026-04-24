"""OpenAI native text-to-speech via /v1/audio/speech."""

from __future__ import annotations

import base64
from typing import Any

import httpx

from ..models.common import Artifact
from .base import GenerationRequestCtx, GenerationResult

BASE_URL = "https://api.openai.com/v1"

_FORMAT_MIME = {
    "mp3": "audio/mpeg",
    "opus": "audio/ogg",
    "aac": "audio/aac",
    "flac": "audio/flac",
    "wav": "audio/wav",
    "pcm": "audio/wav",
}


def _param(ctx: GenerationRequestCtx, key: str, default: Any = None) -> Any:
    v = ctx.parameters.get(key)
    if v is None or v == "":
        return default
    return v


class OpenAITtsClient:
    async def generate(self, ctx: GenerationRequestCtx) -> GenerationResult:
        model_id = ctx.model["id"]
        fmt = str(_param(ctx, "audioFormat", "mp3")).lower()

        payload: dict[str, Any] = {
            "model": model_id,
            "voice": _param(ctx, "voice", "alloy"),
            "input": ctx.prompt,
            "response_format": fmt,
        }
        speed = _param(ctx, "speed")
        if speed is not None:
            try:
                payload["speed"] = float(speed)
            except (TypeError, ValueError):
                pass
        if model_id == "gpt-4o-mini-tts":
            instructions = _param(ctx, "instructions")
            if instructions:
                payload["instructions"] = str(instructions)

        headers = {
            "Authorization": f"Bearer {ctx.api_key}",
            "Content-Type": "application/json",
        }

        async with httpx.AsyncClient(timeout=180) as client:
            resp = await client.post(
                f"{BASE_URL}/audio/speech", json=payload, headers=headers
            )
            if resp.status_code >= 400:
                raise RuntimeError(
                    f"OpenAI TTS error {resp.status_code}: {resp.text[:500]}"
                )
            audio_bytes = resp.content

        mime = _FORMAT_MIME.get(fmt, "audio/mpeg")
        b64 = base64.b64encode(audio_bytes).decode("ascii")
        artifact = Artifact(
            kind="audio",
            url=f"data:{mime};base64,{b64}",
            mimeType=mime,
        )
        return GenerationResult(
            artifacts=[artifact],
            meta={"model": model_id, "format": fmt, "bytes": len(audio_bytes)},
        )


openaiTtsClient = OpenAITtsClient()
