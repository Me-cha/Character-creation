"""Google Gemini image client via REST (generativelanguage API).

Endpoint: https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
We return the first inline image data as a data URL.
"""

from __future__ import annotations

import base64
import logging
import mimetypes
from pathlib import Path
from typing import Any

import httpx

from ..config import get_settings
from ..models.common import Artifact
from .base import GenerationRequestCtx, GenerationResult

BASE_URL = "https://generativelanguage.googleapis.com/v1beta"

logger = logging.getLogger(__name__)


def _parse_data_url(value: str) -> tuple[str, str | None]:
    if not value.startswith("data:"):
        return "image/png", None
    try:
        header, payload = value.split(",", 1)
    except ValueError:
        return "image/png", None
    mime = header[5:].split(";")[0] or "image/png"
    return mime, payload


def _guess_mime(path: Path | str) -> str:
    mime, _ = mimetypes.guess_type(str(path))
    return mime or "image/png"


def _resolve_local(ref: str) -> Path | None:
    """Map a server-served URL back to its on-disk path."""
    settings = get_settings()
    mounts = {
        "/api/files/datasets/": Path(settings.datasets_dir),
        "/api/files/output/": Path(settings.output_dir),
    }
    for prefix, base in mounts.items():
        if ref.startswith(prefix):
            rel = ref[len(prefix) :].split("?", 1)[0].split("#", 1)[0]
            candidate = (base / rel).resolve()
            try:
                candidate.relative_to(base.resolve())
            except ValueError:
                return None
            if candidate.is_file():
                return candidate
            return None
    return None


async def _load_reference(
    client: httpx.AsyncClient, ref: str
) -> tuple[str, str] | None:
    """Return (mime_type, base64_data) for a reference, or None if unusable."""
    if not ref:
        return None
    if ref.startswith("data:"):
        mime, data = _parse_data_url(ref)
        return (mime, data) if data else None

    local = _resolve_local(ref)
    if local is None and Path(ref).is_file():
        local = Path(ref)
    if local is not None:
        try:
            payload = local.read_bytes()
        except OSError as exc:
            logger.warning("Gemini: failed to read local reference %s: %s", local, exc)
            return None
        return _guess_mime(local), base64.b64encode(payload).decode("ascii")

    if ref.startswith(("http://", "https://")):
        try:
            resp = await client.get(ref, timeout=30)
            resp.raise_for_status()
        except Exception as exc:  # noqa: BLE001
            logger.warning("Gemini: failed to fetch reference %s: %s", ref, exc)
            return None
        mime = resp.headers.get("content-type", "").split(";")[
            0
        ].strip() or _guess_mime(ref)
        return mime, base64.b64encode(resp.content).decode("ascii")

    logger.warning("Gemini: ignoring unrecognized reference %r", ref)
    return None


async def _build_parts(
    http: httpx.AsyncClient, prompt: str, reference_images: list[str]
) -> list[dict[str, Any]]:
    parts: list[dict[str, Any]] = [{"text": prompt}]
    for ref in reference_images or []:
        loaded = await _load_reference(http, ref)
        if not loaded:
            continue
        mime, data = loaded
        parts.append({"inline_data": {"mime_type": mime, "data": data}})
    return parts


class GeminiClient:
    async def generate(self, ctx: GenerationRequestCtx) -> GenerationResult:
        model_id = ctx.model["id"]
        url = f"{BASE_URL}/models/{model_id}:generateContent"

        async with httpx.AsyncClient(timeout=180) as client:
            parts = await _build_parts(client, ctx.prompt, ctx.reference_images)
            body: dict[str, Any] = {
                "contents": [{"role": "user", "parts": parts}],
                "generationConfig": {"responseModalities": ["IMAGE"]},
            }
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
                    mime = (
                        inline.get("mimeType") or inline.get("mime_type") or "image/png"
                    )
                    data_url = f"data:{mime};base64,{inline['data']}"
                    artifacts.append(
                        Artifact(kind="image", url=data_url, mimeType=mime)
                    )
                elif part.get("text"):
                    text_out = (text_out or "") + part["text"]
        return GenerationResult(artifacts=artifacts, text=text_out, meta={"raw": data})


geminiClient = GeminiClient()
