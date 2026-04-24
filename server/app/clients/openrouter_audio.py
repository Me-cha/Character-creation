"""OpenRouter audio + speech client.

Routes through the OpenRouter chat-completions endpoint with
modalities=["text","audio"], which works for OpenAI gpt-audio family,
Google Gemini 3.x TTS, and most TTS-style models. Returns a single
audio Artifact (data URL) so the rest of the runtime can persist it
to disk like any other artifact.

For models that require provider-native parameters (Lyria 3 song
duration, Voxtral cloning reference, Kokoro voice, etc.), we map the
catalog parameter keys into the chat-completions request body — extra
fields are forwarded under the optional ``extra_body`` payload that
OpenRouter passes through to the upstream provider.
"""

from __future__ import annotations

import base64
import json
from typing import Any

import httpx

from ..models.common import Artifact
from .base import GenerationRequestCtx, GenerationResult

BASE_URL = "https://openrouter.ai/api/v1"

_FORMAT_MIME = {
    "mp3": "audio/mpeg",
    "wav": "audio/wav",
    "flac": "audio/flac",
    "opus": "audio/opus",
    "aac": "audio/aac",
    "pcm16": "audio/wav",
}


def _voice_payload(params: dict[str, Any]) -> dict[str, Any]:
    voice = str(params.get("voice") or "alloy")
    fmt = str(params.get("audioFormat") or "mp3").lower()
    return {"voice": voice, "format": fmt}


def _user_content(prompt: str, params: dict[str, Any]) -> str:
    instructions = (params.get("instructions") or "").strip()
    if not instructions:
        return prompt
    return f"{instructions}\n\n{prompt}"


def _extra_body(ctx: GenerationRequestCtx) -> dict[str, Any]:
    """Provider-native passthrough fields (Lyria seed/lyrics, Voxtral cloning, etc.)."""
    p = ctx.parameters or {}
    extra: dict[str, Any] = {}

    seed = p.get("seed")
    if seed not in (None, "", 0):
        try:
            extra["seed"] = int(seed)
        except (TypeError, ValueError):
            extra["seed"] = seed

    for key in (
        "lyrics",
        "negativePrompt",
        "language",
        "speed",
        "secondVoice",
        "referenceAudioUrl",
    ):
        value = p.get(key)
        if value not in (None, "", 0):
            extra[key] = value

    if ctx.generation_type == "image-to-audio" and ctx.reference_images:
        extra["image_urls"] = ctx.reference_images

    return extra


class OpenRouterAudioClient:
    async def generate(self, ctx: GenerationRequestCtx) -> GenerationResult:
        if not ctx.api_key:
            raise RuntimeError("OpenRouter API key is required.")

        params = ctx.parameters or {}
        modalities = ["text", "audio"]

        body: dict[str, Any] = {
            "model": ctx.model["id"],
            "modalities": modalities,
            "audio": _voice_payload(params),
            "messages": [
                {"role": "user", "content": _user_content(ctx.prompt, params)}
            ],
            # OpenRouter now requires stream=true for audio-output modalities.
            "stream": True,
        }

        if "temperature" in params and params["temperature"] not in (None, ""):
            try:
                body["temperature"] = float(params["temperature"])
            except (TypeError, ValueError):
                pass
        if "topP" in params and params["topP"] not in (None, ""):
            try:
                body["top_p"] = float(params["topP"])
            except (TypeError, ValueError):
                pass
        if "maxTokens" in params and params["maxTokens"] not in (None, ""):
            try:
                body["max_tokens"] = int(params["maxTokens"])
            except (TypeError, ValueError):
                pass

        extra = _extra_body(ctx)
        if extra:
            body["extra_body"] = extra

        headers = {
            "Authorization": f"Bearer {ctx.api_key}",
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
            "HTTP-Referer": "https://ai-persona-studio.local",
            "X-Title": "AI Persona Studio",
        }

        audio_chunks: list[str] = []
        audio_format: str | None = None
        audio_url: str | None = None
        text_parts: list[str] = []

        async with httpx.AsyncClient(timeout=300) as client:
            async with client.stream(
                "POST",
                f"{BASE_URL}/chat/completions",
                headers=headers,
                json=body,
            ) as resp:
                if resp.status_code >= 400:
                    body_text = (await resp.aread()).decode("utf-8", "replace")
                    raise RuntimeError(
                        f"OpenRouter audio request failed ({resp.status_code}): {body_text[:400]}"
                    )
                async for raw in resp.aiter_lines():
                    if not raw or not raw.startswith("data:"):
                        continue
                    payload = raw[len("data:") :].strip()
                    if payload == "[DONE]" or not payload:
                        continue
                    try:
                        chunk = json.loads(payload)
                    except json.JSONDecodeError:
                        continue
                    for choice in chunk.get("choices", []) or []:
                        delta = choice.get("delta") or choice.get("message") or {}
                        audio_piece = delta.get("audio") or {}
                        data_piece = audio_piece.get("data")
                        if isinstance(data_piece, str) and data_piece:
                            if data_piece.startswith("http"):
                                audio_url = data_piece
                            else:
                                audio_chunks.append(data_piece)
                        fmt = audio_piece.get("format")
                        if fmt:
                            audio_format = str(fmt)
                        content = delta.get("content")
                        if isinstance(content, str) and content:
                            text_parts.append(content)

        fmt = (audio_format or params.get("audioFormat") or "mp3").lower()
        mime = _FORMAT_MIME.get(fmt, "audio/mpeg")

        artifacts: list[Artifact] = []
        if audio_url:
            artifacts.append(Artifact(kind="audio", url=audio_url, mimeType=mime))
        elif audio_chunks:
            combined = "".join(audio_chunks)
            # Validate base64 (best-effort); don't re-encode so we preserve the provider bytes.
            try:
                base64.b64decode(combined, validate=False)
            except Exception:
                pass
            artifacts.append(
                Artifact(
                    kind="audio",
                    url=f"data:{mime};base64,{combined}",
                    mimeType=mime,
                )
            )

        if not artifacts:
            raise RuntimeError(
                "OpenRouter response did not include audio output. "
                "The selected model may not support audio output via chat completions."
            )

        text_out = "".join(text_parts).strip() or None
        return GenerationResult(
            artifacts=artifacts, text=text_out, meta={"streamed": True}
        )


openrouterAudioClient = OpenRouterAudioClient()
