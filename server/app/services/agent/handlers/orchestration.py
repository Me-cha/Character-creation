"""Orchestration tool handlers (ask_user, compose_post_package)."""

from __future__ import annotations

import logging
from typing import Any

from ....models.common import Artifact
from ..schemas import PostPackage
from ..tools import AgentTool, ToolContext, ToolRegistry

logger = logging.getLogger(__name__)


async def _ask_user(args: dict[str, Any], ctx: ToolContext) -> dict[str, Any]:
    """Pause the run and ask the user a question.

    The loop sink surfaces this as an ``ask_user`` SSE event; the router then
    transitions the run to ``awaiting_user`` until ``/resume`` is called.
    """

    question = (args.get("question") or "").strip()
    if not question:
        return {"error": "question is required"}
    return {
        "askUser": True,
        "question": question,
        "choices": args.get("choices") or [],
        "context": args.get("context"),
    }


def _as_artifact(value: Any) -> Artifact | None:
    if not isinstance(value, dict):
        return None
    try:
        return Artifact.model_validate(value)
    except Exception:
        url = value.get("url")
        if not url:
            return None
        return Artifact(
            kind=value.get("kind") or "image",
            url=url,
            mimeType=value.get("mimeType"),
            thumbnailUrl=value.get("thumbnailUrl"),
            localPath=value.get("localPath"),
        )


async def _compose_post_package(
    args: dict[str, Any], ctx: ToolContext
) -> dict[str, Any]:
    deliverable = args.get("deliverable") or "instagram-post"
    aspect = args.get("aspectRatio")
    media_inputs = args.get("media") or []
    media: list[Artifact] = []
    for item in media_inputs:
        artifact = _as_artifact(item)
        if artifact is not None:
            media.append(artifact)

    package = PostPackage(
        deliverable=deliverable,
        aspectRatio=aspect,
        media=media,
        caption=(args.get("caption") or "").strip(),
        captionVariants=[
            str(v).strip()
            for v in (args.get("captionVariants") or [])
            if str(v).strip()
        ],
        hashtags=[
            str(h).strip() for h in (args.get("hashtags") or []) if str(h).strip()
        ],
        altText=args.get("altText"),
        safeArea=args.get("safeArea"),
        voiceoverScript=args.get("voiceoverScript"),
    )
    return {"package": package.model_dump(mode="json")}


ASK_USER = AgentTool(
    name="ask_user",
    description=(
        "Pause execution and ask the user a single clarifying question. Use "
        "sparingly; only when the brief is ambiguous enough to block planning."
    ),
    parameters={
        "type": "object",
        "properties": {
            "question": {"type": "string"},
            "choices": {"type": "array", "items": {"type": "string"}},
            "context": {"type": "string"},
        },
        "required": ["question"],
    },
    handler=_ask_user,
)


COMPOSE_POST_PACKAGE = AgentTool(
    name="compose_post_package",
    description=(
        "Assemble the final post package (media, caption, hashtags, alt text) "
        "from prior generation outputs. Call once at the end of a run."
    ),
    parameters={
        "type": "object",
        "properties": {
            "deliverable": {"type": "string"},
            "aspectRatio": {"type": "string"},
            "media": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "kind": {"type": "string"},
                        "url": {"type": "string"},
                        "mimeType": {"type": "string"},
                        "thumbnailUrl": {"type": "string"},
                    },
                    "required": ["kind", "url"],
                },
            },
            "caption": {"type": "string"},
            "captionVariants": {"type": "array", "items": {"type": "string"}},
            "hashtags": {"type": "array", "items": {"type": "string"}},
            "altText": {"type": "string"},
            "safeArea": {"type": "string"},
            "voiceoverScript": {"type": "string"},
        },
        "required": ["deliverable", "media"],
    },
    handler=_compose_post_package,
    side_effect=True,
    planner_visible=False,
)


def register(reg: ToolRegistry) -> None:
    reg.register(ASK_USER)
    reg.register(COMPOSE_POST_PACKAGE)
