"""Google Gemini native text-to-speech via the Generative Language REST API.

Uses ``models/{model}:generateContent`` with ``responseModalities=["AUDIO"]``.
The response embeds raw 24kHz signed-16bit PCM as base64 inline data; we
wrap it in a WAV container so the browser can play it back directly.
"""

from __future__ import annotations

import base64
import io
import wave
from typing import Any

import httpx

from ..models.common import Artifact
from .base import GenerationRequestCtx, GenerationResult

BASE_URL = "https://generativelanguage.googleapis.com/v1beta"

# Gemini TTS always returns 24kHz, mono, signed 16-bit PCM.
_PCM_SAMPLE_RATE = 24000
_PCM_CHANNELS = 1
_PCM_SAMPLE_WIDTH = 2  # bytes


def _param(ctx: GenerationRequestCtx, key: str, default: Any = None) -> Any:
    v = ctx.parameters.get(key)
    if v is None or v == "":
        return default
    return v


def _pcm_to_wav(pcm: bytes) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(_PCM_CHANNELS)
        wf.setsampwidth(_PCM_SAMPLE_WIDTH)
        wf.setframerate(_PCM_SAMPLE_RATE)
        wf.writeframes(pcm)
    return buf.getvalue()


def _build_payload(ctx: GenerationRequestCtx) -> dict[str, Any]:
    voice = str(_param(ctx, "voice", "Kore"))
    second_voice = _param(ctx, "secondVoice")
    style = _param(ctx, "styleInstructions", "")
    language_code = _param(ctx, "languageCode")
    temperature = _param(ctx, "temperature")

    # Compose final text: prepend style instructions if provided.
    text = ctx.prompt
    if style:
        text = f"{style}\n\n{text}"

    speech_config: dict[str, Any] = {}
    if second_voice:
        # Multi-speaker: expects "Speaker 1: ..." / "Speaker 2: ..." in the prompt.
        speech_config["multiSpeakerVoiceConfig"] = {
            "speakerVoiceConfigs": [
                {
                    "speaker": "Speaker 1",
                    "voiceConfig": {
                        "prebuiltVoiceConfig": {"voiceName": voice},
                    },
                },
                {
                    "speaker": "Speaker 2",
                    "voiceConfig": {
                        "prebuiltVoiceConfig": {"voiceName": str(second_voice)},
                    },
                },
            ]
        }
    else:
        speech_config["voiceConfig"] = {
            "prebuiltVoiceConfig": {"voiceName": voice},
        }
    if language_code:
        speech_config["languageCode"] = str(language_code)

    generation_config: dict[str, Any] = {
        "responseModalities": ["AUDIO"],
        "speechConfig": speech_config,
    }
    if temperature is not None:
        try:
            generation_config["temperature"] = float(temperature)
        except (TypeError, ValueError):
            pass

    return {
        "contents": [{"parts": [{"text": text}]}],
        "generationConfig": generation_config,
    }


def _extract_pcm(result: dict[str, Any]) -> bytes:
    candidates = result.get("candidates") or []
    for cand in candidates:
        for part in (cand.get("content") or {}).get("parts") or []:
            inline = part.get("inlineData") or part.get("inline_data")
            if inline and inline.get("data"):
                return base64.b64decode(inline["data"])
    raise RuntimeError("Gemini TTS response did not include audio inlineData")


class GeminiTtsClient:
    async def generate(self, ctx: GenerationRequestCtx) -> GenerationResult:
        model_id = ctx.model["id"]
        payload = _build_payload(ctx)
        url = f"{BASE_URL}/models/{model_id}:generateContent"
        headers = {
            "x-goog-api-key": ctx.api_key,
            "Content-Type": "application/json",
        }

        async with httpx.AsyncClient(timeout=180) as client:
            resp = await client.post(url, json=payload, headers=headers)
            if resp.status_code >= 400:
                raise RuntimeError(
                    f"Gemini TTS error {resp.status_code}: {resp.text[:500]}"
                )
            result = resp.json()

        pcm = _extract_pcm(result)
        # Gemini returns PCM; wrap in WAV regardless of catalog audioFormat
        # request — downstream UI handles transcoding if needed.
        wav_bytes = _pcm_to_wav(pcm)
        b64 = base64.b64encode(wav_bytes).decode("ascii")
        artifact = Artifact(
            kind="audio",
            url=f"data:audio/wav;base64,{b64}",
            mimeType="audio/wav",
        )
        return GenerationResult(
            artifacts=[artifact],
            meta={
                "model": model_id,
                "format": "wav",
                "bytes": len(wav_bytes),
                "sampleRate": _PCM_SAMPLE_RATE,
            },
        )


geminiTtsClient = GeminiTtsClient()
