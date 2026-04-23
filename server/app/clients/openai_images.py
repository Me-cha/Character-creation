"""OpenAI images client (gpt-image-1*) via REST."""
from __future__ import annotations

import base64
from typing import Any

import httpx

from ..models.common import Artifact
from .base import GenerationRequestCtx, GenerationResult

BASE_URL = "https://api.openai.com/v1"


def _param(ctx: GenerationRequestCtx, key: str, default: Any = None) -> Any:
    v = ctx.parameters.get(key)
    if v is None or v == "":
        return default
    return v


class OpenAIImageClient:
    async def generate(self, ctx: GenerationRequestCtx) -> GenerationResult:
        model_id = ctx.model["id"]
        payload: dict[str, Any] = {
            "model": model_id,
            "prompt": ctx.prompt,
            "size": _param(ctx, "size", "auto"),
            "quality": _param(ctx, "quality", "auto"),
            "output_format": _param(ctx, "outputFormat", "png"),
        }
        if (bg := _param(ctx, "background")) and bg != "auto":
            payload["background"] = bg
        if (moderation := _param(ctx, "moderation")) and moderation != "auto":
            payload["moderation"] = moderation
        if (compression := _param(ctx, "outputCompression")) is not None:
            payload["output_compression"] = int(compression)

        headers = {"Authorization": f"Bearer {ctx.api_key}"}
        endpoint = (
            f"{BASE_URL}/images/edits"
            if ctx.generation_type == "image-to-image" and ctx.reference_images
            else f"{BASE_URL}/images/generations"
        )

        async with httpx.AsyncClient(timeout=180) as client:
            if endpoint.endswith("/edits"):
                files = _build_edit_files(ctx.reference_images)
                data = {k: str(v) for k, v in payload.items() if v is not None}
                resp = await client.post(endpoint, headers=headers, data=data, files=files)
            else:
                resp = await client.post(endpoint, headers=headers, json=payload)
            resp.raise_for_status()
            body = resp.json()

        artifacts: list[Artifact] = []
        for item in body.get("data", []):
            if "b64_json" in item:
                mime = f"image/{payload['output_format']}"
                artifacts.append(
                    Artifact(
                        kind="image",
                        url=f"data:{mime};base64,{item['b64_json']}",
                        mimeType=mime,
                    )
                )
            elif item.get("url"):
                artifacts.append(Artifact(kind="image", url=item["url"]))
        return GenerationResult(
            artifacts=artifacts,
            revised_prompt=(body.get("data", [{}])[0].get("revised_prompt")),
            meta={"raw": body},
        )


def _build_edit_files(reference_images: list[str]) -> list[tuple[str, tuple[str, bytes, str]]]:
    files: list[tuple[str, tuple[str, bytes, str]]] = []
    for i, ref in enumerate(reference_images):
        if not ref.startswith("data:"):
            continue
        header, b64 = ref.split(",", 1)
        mime = header[5:].split(";")[0] or "image/png"
        ext = mime.split("/")[-1]
        files.append(("image[]", (f"ref_{i}.{ext}", base64.b64decode(b64), mime)))
    return files


openaiImageClient = OpenAIImageClient()
