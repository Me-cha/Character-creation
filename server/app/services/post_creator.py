from __future__ import annotations

import json
import re
from typing import Any

from bson import ObjectId

from ..clients.openrouter import openrouterClient
from ..db.mongo import get_db
from ..models.character import CharacterInput
from ..models.common import now_utc
from ..models.post_creator import (
    PostCreationPlan,
    PostCreatorRequest,
    PostCreatorResponse,
)
from .llm_runtime import LlmRuntimeError, resolve_llm_api_key, resolve_llm_model


SYSTEM_PROMPT = """You are a social content strategist and production planner for AI character brands.

You receive a character persona plus a user task. Convert that into a practical post plan that can drive image, reel, voice, and caption generation.

Rules:
- Infer the user's intent and choose the most effective format if the request is ambiguous.
- Keep the character identity, tone, and consistency constraints central.
- If reference URLs or uploads are provided, treat them as directional inputs only. Do not claim you inspected them directly.
- Prefer concrete creative direction over generic marketing language.
- Asset prompts must be generation-ready and specific.
- Production checklists and next actions must be operational, not abstract.
- Return JSON only. No markdown, no prose outside JSON.

JSON schema:
{
  "userIntent": string,
  "recommendedFormat": string,
  "conceptTitle": string,
  "audience": string,
  "creativeDirection": string,
  "hook": string,
  "caption": string,
  "hashtags": string[],
  "voiceoverScript": string | null,
  "referenceStrategy": string[],
  "storyboard": [
    {
      "order": number,
      "title": string,
      "beat": string,
      "visualDirection": string,
      "onScreenText": string | null,
      "voiceoverLine": string | null
    }
  ],
  "assetPrompts": [
    {
      "label": string,
      "service": "image" | "video" | "audio" | "speech",
      "generationType": string,
      "aspectRatio": string | null,
      "durationSec": number | null,
      "prompt": string,
      "notes": string | null
    }
  ],
  "productionChecklist": string[],
  "nextActions": string[]
}
"""


class PostCreatorError(Exception):
    pass


def _sanitize(text: str) -> str:
    value = text.strip()
    value = re.sub(r"^```[a-zA-Z]*\n", "", value)
    value = re.sub(r"\n```$", "", value)
    return value.strip()


def _parse_plan(raw: str) -> PostCreationPlan:
    cleaned = _sanitize(raw)
    try:
        return PostCreationPlan.model_validate(json.loads(cleaned))
    except Exception:
        match = re.search(r"\{.*\}", cleaned, re.S)
        if not match:
            raise PostCreatorError("Post planner returned an invalid response.")
        try:
            return PostCreationPlan.model_validate(json.loads(match.group(0)))
        except Exception as exc:
            raise PostCreatorError("Post planner returned malformed JSON.") from exc


def _character_summary(char: CharacterInput) -> str:
    must_include = ", ".join(char.mustInclude) if char.mustInclude else "(none)"
    avoid = ", ".join(char.avoid) if char.avoid else "(none)"
    notes = char.notes.strip() if char.notes else "(none)"
    return "\n".join(
        [
            f"name: {char.name}",
            f"triggerWord: {char.triggerWord}",
            f"concept: {char.concept}",
            f"visualStyle: {char.visualStyle}",
            f"targetAspectRatio: {char.targetAspectRatio}",
            f"loraKind: {char.loraKind}",
            f"preferredBaseModel: {char.preferredBaseModel}",
            f"mustInclude: {must_include}",
            f"avoid: {avoid}",
            f"notes: {notes}",
        ]
    )


def _build_user_message(
    req: PostCreatorRequest,
    char: CharacterInput,
    dataset_summary: dict[str, Any] | None,
) -> str:
    urls = req.referenceUrls[:8]
    url_lines = urls if urls else ["(none)"]
    image_count = len(req.referenceImages)
    ref_notes = req.referenceNotes or ["(none)"]
    channels = req.channels or [req.deliverable]
    dataset_lines = ["dataset: none found"]
    if dataset_summary:
        dataset_lines = [
            f"datasetStatus: {dataset_summary.get('status') or 'unknown'}",
            f"datasetFolder: {dataset_summary.get('folderPath') or 'unknown'}",
            f"approvedShots: {dataset_summary.get('approvedShots', 0)}",
        ]

    return "\n".join(
        [
            "Character persona:",
            _character_summary(char),
            "",
            "Dataset context:",
            *dataset_lines,
            "",
            "User request:",
            f"task: {req.task}",
            f"deliverable: {req.deliverable}",
            f"channels: {', '.join(channels)}",
            f"objective: {req.objective or '(not specified)'}",
            f"personaOverride: {req.personaOverride or '(none)'}",
            f"voiceModel: {req.voiceModel or '(none)'}",
            "",
            "Reference inputs:",
            f"referenceUrlsCount: {len(req.referenceUrls)}",
            *[f"referenceUrl: {url}" for url in url_lines],
            f"uploadedReferenceImagesCount: {image_count}",
            *[f"referenceNote: {note}" for note in ref_notes[:8]],
            "",
            "Return the strongest single post plan for this request. If the task implies a reel, include both video and speech/audio prompts when useful.",
        ]
    )


def _dataset_snapshot(doc: dict[str, Any] | None) -> dict[str, Any] | None:
    if not doc:
        return None
    approved = sum(1 for shot in doc.get("shots", []) if shot.get("approved"))
    return {
        "status": doc.get("status"),
        "folderPath": doc.get("folderPath"),
        "approvedShots": approved,
    }


async def create_post_plan(req: PostCreatorRequest) -> PostCreatorResponse:
    if not req.task.strip():
        raise PostCreatorError("Enter a task before creating a post plan.")

    db = get_db()
    if db is None:
        raise PostCreatorError("MongoDB is required for character-aware post creation.")

    try:
        character_oid = ObjectId(req.characterId)
    except Exception as exc:
        raise PostCreatorError("Invalid character id.") from exc

    char_doc = await db.characters.find_one({"_id": character_oid})
    if not char_doc:
        raise PostCreatorError("Character not found.")

    char = CharacterInput.model_validate(char_doc["input"])
    dataset_doc = await db.datasets.find_one(
        {"characterId": req.characterId},
        sort=[("updatedAt", -1)],
    )

    try:
        api_key = resolve_llm_api_key(req.llmProviderId, req.apiKeyOverride)
        model = resolve_llm_model(
            req.llmProviderId, "post-creation-plan", req.llmModelId
        )
    except LlmRuntimeError as exc:
        raise PostCreatorError(str(exc)) from exc

    raw = await openrouterClient.generate_text(
        api_key=api_key,
        model=model["id"],
        system=SYSTEM_PROMPT,
        user=_build_user_message(req, char, _dataset_snapshot(dataset_doc)),
        temperature=model.get("defaultTemperature", 0.4),
        max_tokens=model.get("maxCompletionTokens", 1600),
    )
    plan = _parse_plan(raw)

    await db.post_creator_plans.insert_one(
        {
            "characterId": req.characterId,
            "llmProviderId": req.llmProviderId,
            "llmModelId": model["id"],
            "request": req.model_dump(),
            "plan": plan.model_dump(),
            "createdAt": now_utc(),
        }
    )

    return PostCreatorResponse(
        characterId=req.characterId,
        providerId=req.llmProviderId,
        modelId=model["id"],
        plan=plan,
        rawResponse=raw,
    )
