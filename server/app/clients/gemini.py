"""Google Gemini image client via REST (generativelanguage API).

Endpoint: https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
We return the first inline image data as a data URL.
"""
from __future__ import annotations

import base64
from typing import Any

import httpx

from ..models.common import Artifact
from .base import GenerationRequestCtx, GenerationResult

BASE_URL = "https://generativelanguage.googleapis.com/v1beta"


def _to_parts(prompt: str, reference_images: list[str]) -> list[dict[str, Any]]:
    parts: list[dict[str, Any]] = [{"text": prompt}]
    for ref in reference_images:
        mime, data = _parse_data_url(ref)
        if data:
            parts.append({"inline_data": {"mime_type": mime, "data": data}})
    return parts


def _parse_data_url(value: str) -> tuple[str, str | None]:
    if value.startswith("data:"):
        try:
            header, payload = value.split(",", 1)
            mime = header[5:].split(";")[0] or "image/png"
            return mime, payload
        except ValueError:
            return "image/png", None
    return "image/png", None


class GeminiClient:
    async def generate(self, ctx: GenerationRequestCtx) -> GenerationResult:
        model_id = ctx.model["id"]
        url = f"{BASE_URL}/models/{model_id}:generateContent"
        body: dict[str, Any] = {
            "contents": [{"role": "user", "parts": _to_parts(ctx.prompt, ctx.reference_images)}],
            "generationConfig": {"responseModalities": ["IMAGE"]},
        }

        async with httpx.AsyncClient(timeout=180) as client:
            resp = await client.post(
                url,
                params={"key": ctx.api_key},
                json=body,
            )
            resp.raise_for_status()
            data = resp.json()

        artifacts: list[Artifact] = []
        text_out: str | None = None
        for cand in data.get("candidates", []):
            for part in cand.get("content", {}).get("parts", []):
                inline = part.get("inlineData") or part.get("inline_data")
                if inline and inline.get("data"):
                    mime = inline.get("mimeType") or inline.get("mime_type") or "image/png"
                    data_url = f"data:{mime};base64,{inline['data']}"
                    artifacts.append(Artifact(kind="image", url=data_url, mimeType=mime))
                elif part.get("text"):
                    text_out = (text_out or "") + part["text"]
        return GenerationResult(artifacts=artifacts, text=text_out, meta={"raw": data})


geminiClient = GeminiClient()
