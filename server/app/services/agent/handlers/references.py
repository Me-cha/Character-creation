"""Reference ingestion + vision analysis tool handlers."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from ....clients.openrouter import openrouterClient
from ....config import get_settings
from ...reference_ingest import (
    ReferenceIngestError,
    download_media,
    ingest_url,
)
from ..schemas import DEFAULT_VISION_LLM_MODEL
from ..tools import AgentTool, ToolContext, ToolRegistry

logger = logging.getLogger(__name__)


async def _ingest_reference_url(
    args: dict[str, Any], ctx: ToolContext
) -> dict[str, Any]:
    url = (args.get("url") or "").strip()
    if not url:
        return {"error": "url is required"}
    try:
        bundle = await ingest_url(url)
    except ReferenceIngestError as exc:
        return {"url": url, "error": str(exc)}
    except Exception as exc:  # noqa: BLE001
        logger.exception("ingest_reference_url failed for %s", url)
        return {"url": url, "error": str(exc)}
    return bundle.to_dict()


def _run_refs_dir(ctx: ToolContext) -> Path:
    settings = get_settings()
    base = settings.datasets_dir
    char = ctx.character_id or "_shared"
    return base / char / "posts" / ctx.run_id / "refs"


async def _download_reference_media(
    args: dict[str, Any], ctx: ToolContext
) -> dict[str, Any]:
    url = (args.get("url") or "").strip()
    if not url:
        return {"error": "url is required"}
    try:
        meta = await download_media(url, _run_refs_dir(ctx))
    except ReferenceIngestError as exc:
        return {"url": url, "error": str(exc)}
    except Exception as exc:  # noqa: BLE001
        logger.exception("download_reference_media failed for %s", url)
        return {"url": url, "error": str(exc)}
    return meta


async def _analyze_reference_images(
    args: dict[str, Any], ctx: ToolContext
) -> dict[str, Any]:
    urls = [u for u in (args.get("imageUrls") or []) if isinstance(u, str) and u]
    if not urls:
        return {"error": "imageUrls is required"}
    prompt = (
        args.get("instruction")
        or "Describe the composition, subject framing, lighting, colour palette, "
        "and any on-screen text. Be concise and concrete."
    )
    model = args.get("model") or DEFAULT_VISION_LLM_MODEL
    settings = get_settings()
    api_key = settings.provider_api_key("openrouter")
    if not api_key:
        return {"error": "OpenRouter API key missing; cannot run vision analysis."}

    content: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
    for url in urls[:4]:
        content.append({"type": "image_url", "image_url": {"url": url}})

    try:
        turn = await openrouterClient.chat_with_tools(
            api_key=api_key,
            model=model,
            messages=[{"role": "user", "content": content}],
            tool_choice="none",
            temperature=0.2,
            max_tokens=1024,
            session_id=f"post-session-{ctx.session_id}",
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("analyze_reference_images failed")
        return {"error": str(exc)}

    text = (turn.get("message", {}).get("content") or "").strip()
    return {"analysis": text, "model": model, "imageUrls": urls}


INGEST_REFERENCE_URL = AgentTool(
    name="ingest_reference_url",
    description=(
        "Fetch public metadata (title, description, thumbnail, author) for a URL. "
        "Use on every https link the user supplies so the agent understands the reference."
    ),
    parameters={
        "type": "object",
        "properties": {"url": {"type": "string"}},
        "required": ["url"],
    },
    handler=_ingest_reference_url,
)


DOWNLOAD_REFERENCE_MEDIA = AgentTool(
    name="download_reference_media",
    description=(
        "Download a reference media asset (image/video/audio) to the current run's "
        "refs/ folder. Returns a served URL suitable for later tool inputs."
    ),
    parameters={
        "type": "object",
        "properties": {"url": {"type": "string"}},
        "required": ["url"],
    },
    handler=_download_reference_media,
    side_effect=True,
)


ANALYZE_REFERENCE_IMAGES = AgentTool(
    name="analyze_reference_images",
    description=(
        "Run a vision model on one or more reference images and return a concise "
        "description of composition, lighting, palette, and on-screen text."
    ),
    parameters={
        "type": "object",
        "properties": {
            "imageUrls": {"type": "array", "items": {"type": "string"}},
            "instruction": {"type": "string"},
            "model": {"type": "string"},
        },
        "required": ["imageUrls"],
    },
    handler=_analyze_reference_images,
    side_effect=True,
)


def register(reg: ToolRegistry) -> None:
    reg.register(INGEST_REFERENCE_URL)
    reg.register(DOWNLOAD_REFERENCE_MEDIA)
    reg.register(ANALYZE_REFERENCE_IMAGES)
