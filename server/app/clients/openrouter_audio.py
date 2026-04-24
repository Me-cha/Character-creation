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
            "HTTP-Referer": "https://ai-persona-studio.local",
            "X-Title": "AI Persona Studio",
        }

        async with httpx.AsyncClient(timeout=300) as client:
            resp = await client.post(
                f"{BASE_URL}/chat/completions", headers=headers, json=body
            )
            try:
                resp.raise_for_status()
            except httpx.HTTPStatusError as exc:
                raise RuntimeError(
                    f"OpenRouter audio request failed ({resp.status_code}): {resp.text[:400]}"
                ) from exc
            data = resp.json()

        artifacts: list[Artifact] = []
        text_out: str | None = None

        for choice in data.get("choices", []):
            message = choice.get("message") or {}
            audio = message.get("audio") or {}
            audio_data = audio.get("data")
            audio_format = audio.get("format") or params.get("audioFormat") or "mp3"
            if audio_data:
                mime = _FORMAT_MIME.get(str(audio_format).lower(), "audio/mpeg")
                # Some providers return a URL instead of base64 bytes.
                if isinstance(audio_data, str) and audio_data.startswith("http"):
                    artifacts.append(
                        Artifact(kind="audio", url=audio_data, mimeType=mime)
                    )
                else:
                    # Assume base64-encoded raw bytes.
                    payload = audio_data
                    if isinstance(payload, str):
                        # Validate it decodes; re-emit canonical data URL.
                        try:
                            base64.b64decode(payload, validate=False)
                        except Exception:
                            pass
                    artifacts.append(
                        Artifact(
                            kind="audio",
                            url=f"data:{mime};base64,{payload}",
                            mimeType=mime,
                        )
                    )
            content = message.get("content")
            if isinstance(content, str) and content.strip():
                text_out = content

        if not artifacts:
            raise RuntimeError(
                "OpenRouter response did not include audio output. "
                "The selected model may not support audio output via chat completions."
            )

        return GenerationResult(artifacts=artifacts, text=text_out, meta={"raw": data})


openrouterAudioClient = OpenRouterAudioClient()
