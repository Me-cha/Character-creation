from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from typing import Any

from bson import ObjectId

from ..clients.openrouter import openrouterClient
from ..config import get_settings
from ..db.mongo import get_db
from ..models.character import CharacterInput, CharacterPostDefaults
from ..models.common import now_utc
from ..models.post_creator import (
    PostCreationPlan,
    PostCreatorChatDraft,
    PostCreatorChatMessage,
    PostCreatorChatSessionResponse,
    PostCreatorChatSessionSummary,
    PostCreatorRequest,
    PostCreatorResponse,
)
from ..providers.catalog import (
    load_image_catalog,
    load_llm_catalog,
    load_speech_catalog,
    load_video_catalog,
)
from .post_agent import reconcile_run_liveness, resume_run, start_run
from .dataset_assets import character_sheet_url_from_doc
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


DELIVERABLE_HINTS: dict[str, dict[str, str]] = {
    "instagram-reel": {
        "platform": "Instagram",
        "format": "Instagram Reel",
        "primaryService": "video",
    },
    "instagram-post": {
        "platform": "Instagram",
        "format": "Single image post",
        "primaryService": "image",
    },
    "instagram-carousel": {
        "platform": "Instagram",
        "format": "Carousel",
        "primaryService": "image",
    },
    "instagram-story": {
        "platform": "Instagram",
        "format": "Story sequence",
        "primaryService": "video",
    },
    "teaser-campaign": {
        "platform": "Social campaign",
        "format": "Teaser campaign",
        "primaryService": "video",
    },
}

FINAL_CHAT_STATES = {"completed", "failed"}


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


def _character_summary(char: CharacterInput | None) -> str:
    if char is None:
        return "\n".join(
            [
                "name: (not specified)",
                "triggerWord: (not specified)",
                "concept: infer from the user's request",
                "visualStyle: infer a strong social-first visual direction from the task",
                "targetAspectRatio: choose the best fit for the deliverable",
                "loraKind: (not specified)",
                "preferredBaseModel: (not specified)",
                "mustInclude: (none)",
                "avoid: (none)",
                "notes: no saved character was selected; rely on the user's prompt only",
            ]
        )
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


def _join_lines(values: list[str], empty: str = "(none)") -> list[str]:
    cleaned = [value.strip() for value in values if value and value.strip()]
    return cleaned if cleaned else [empty]


def _model_target(provider_id: str | None, model_id: str | None) -> str:
    if provider_id and model_id:
        return f"{provider_id} / {model_id}"
    if provider_id:
        return f"{provider_id} / (default model)"
    return "(planner chooses best fit)"


def _generation_type_target(value: str | None) -> str:
    return value or "(planner chooses best fit)"


def _build_user_message(
    req: PostCreatorRequest,
    char: CharacterInput | None,
    dataset_summary: dict[str, Any] | None,
) -> str:
    deliverable = DELIVERABLE_HINTS.get(req.deliverable, {})
    url_lines = _join_lines(req.referenceUrls[:8])
    asset_lines = _join_lines(req.referenceAssetUrls[:12])
    lora_lines = _join_lines(req.loraUrls[:8])
    image_count = len(req.referenceImages)
    ref_notes = _join_lines(req.referenceNotes[:8])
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
            f"platform: {deliverable.get('platform', '(inferred)')}",
            f"formatHint: {deliverable.get('format', req.deliverable)}",
            f"primaryServiceHint: {deliverable.get('primaryService', '(infer best)')}",
            f"objective: {req.objective or '(not specified)'}",
            f"personaOverride: {req.personaOverride or '(none)'}",
            f"targetImage: {_model_target(req.targetImageProviderId, req.targetImageModelId)}",
            f"targetVideo: {_model_target(req.targetVideoProviderId, req.targetVideoModelId)}",
            f"targetVideoGenerationType: {_generation_type_target(req.targetVideoGenerationType)}",
            f"targetSpeech: {_model_target(req.speechProviderId, req.speechModelId)}",
            f"targetSpeechVoice: {req.speechVoiceId or '(not specified)'}",
            "",
            "Reference inputs:",
            f"referenceUrlsCount: {len(req.referenceUrls)}",
            *[f"referenceUrl: {url}" for url in url_lines],
            f"referenceAssetUrlsCount: {len(req.referenceAssetUrls)}",
            *[f"referenceAssetUrl: {url}" for url in asset_lines],
            f"loraUrlsCount: {len(req.loraUrls)}",
            *[f"loraUrl: {url}" for url in lora_lines],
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


def _dedupe(values: list[str]) -> list[str]:
    return list(dict.fromkeys(value for value in values if value))


def _message(
    role: str,
    kind: str,
    text: str,
    plan: PostCreationPlan | None = None,
    post_package: dict[str, Any] | None = None,
    attachments: list[dict[str, Any]] | None = None,
    artifact_ids: list[str] | None = None,
    reference_ids: list[str] | None = None,
    metadata: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "id": uuid.uuid4().hex,
        "role": role,
        "kind": kind,
        "text": text,
        "createdAt": now_utc(),
    }
    if plan is not None:
        payload["plan"] = plan.model_dump()
    if post_package is not None:
        payload["postPackage"] = post_package
    if attachments:
        payload["attachments"] = attachments
    if artifact_ids:
        payload["artifactIds"] = artifact_ids
    if reference_ids:
        payload["referenceIds"] = reference_ids
    if metadata:
        payload["metadata"] = metadata
    return payload


def _parse_object_id(value: str, label: str) -> ObjectId:
    try:
        return ObjectId(value)
    except Exception as exc:
        raise PostCreatorError(f"Invalid {label}.") from exc


def serialize_chat_session_doc(doc: dict[str, Any]) -> PostCreatorChatSessionResponse:
    payload = dict(doc)
    payload["id"] = str(payload.pop("_id"))
    payload.setdefault("workingBrief", {})
    return PostCreatorChatSessionResponse.model_validate(payload)


def _session_status_from_run_status(run_status: str, has_draft: bool) -> str:
    if run_status in {"planning", "executing"}:
        return "running"
    if run_status == "awaiting_user":
        return "awaiting_user"
    if run_status == "completed":
        return "completed"
    if run_status == "failed":
        return "failed"
    if run_status == "canceled":
        return "awaiting_confirmation" if has_draft else "idle"
    return "awaiting_confirmation" if has_draft else "idle"


async def _apply_run_state_to_session_doc(
    db: Any,
    doc: dict[str, Any],
) -> dict[str, Any]:
    session_id = str(doc.get("_id"))
    current_run_id = doc.get("currentRunId")
    run_doc: dict[str, Any] | None = None

    if current_run_id:
        run_doc = await reconcile_run_liveness(current_run_id)

    if run_doc is None:
        latest_run = await db.post_runs.find_one(
            {"sessionId": session_id},
            sort=[("updatedAt", -1)],
        )
        if latest_run is not None:
            latest_run = (
                await reconcile_run_liveness(str(latest_run.get("_id"))) or latest_run
            )
            run_updated_at = latest_run.get("updatedAt")
            session_updated_at = doc.get("updatedAt")
            if session_updated_at is None or (
                run_updated_at is not None and run_updated_at >= session_updated_at
            ):
                run_doc = latest_run

    if run_doc is None:
        return doc

    payload = dict(doc)
    payload["currentRunId"] = str(run_doc.get("_id"))
    payload["status"] = _session_status_from_run_status(
        str(run_doc.get("status") or ""),
        bool(doc.get("draft")),
    )

    run_status = str(run_doc.get("status") or "")
    if run_status == "completed":
        payload["draft"] = None
        payload["errorMessage"] = None
    elif run_status == "failed":
        payload["errorMessage"] = run_doc.get("errorMessage") or payload.get(
            "errorMessage"
        )

    return payload


def _extract_urls(text: str) -> list[str]:
    return _dedupe(re.findall(r"https?://[^\s)]+", text, flags=re.I))


def _infer_deliverable(text: str, fallback: str = "instagram-reel") -> str:
    normalized = text.lower()
    if "carousel" in normalized:
        return "instagram-carousel"
    if "story" in normalized:
        return "instagram-story"
    if "campaign" in normalized or "teaser" in normalized:
        return "teaser-campaign"
    if any(term in normalized for term in ["reel", "video", "motion"]):
        return "instagram-reel"
    if any(term in normalized for term in ["image", "poster", "still"]):
        return "instagram-post"
    return fallback


def _explicit_deliverable_from_text(
    text: str,
    fallback: str | None = None,
) -> str | None:
    normalized = text.lower()
    if "carousel" in normalized:
        return "instagram-carousel"
    if "story" in normalized:
        return "instagram-story"
    if "campaign" in normalized or "teaser" in normalized:
        return "teaser-campaign"
    if any(term in normalized for term in ["reel", "video", "motion"]):
        return "instagram-reel"
    if any(term in normalized for term in ["image", "poster", "still"]):
        return "instagram-post"
    return fallback


def _mentions_followup_reference(text: str) -> bool:
    normalized = text.lower()
    return any(
        phrase in normalized
        for phrase in [
            "same image",
            "same one",
            "this image",
            "that image",
            "generated image",
            "use this",
            "use that",
            "turn this",
            "turn it",
            "make it",
        ]
    )


def _media_url(media: dict[str, Any]) -> str:
    for key in ("url", "thumbnailUrl", "localPath"):
        value = media.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


def _local_output_file_url(path_value: Any) -> str:
    if not isinstance(path_value, str) or not path_value.strip():
        return ""
    try:
        settings = get_settings()
        path = Path(path_value).expanduser().resolve()
        output_root = settings.output_dir.expanduser().resolve()
        relative = path.relative_to(output_root)
    except Exception:
        return ""
    return "/api/files/output/" + "/".join(relative.parts)


def _artifact_url_for_context(artifact: dict[str, Any]) -> str:
    url = str(artifact.get("url") or artifact.get("thumbnailUrl") or "").strip()
    if url and not url.startswith("data:"):
        return url
    local_url = _local_output_file_url(artifact.get("localPath"))
    if local_url:
        return local_url
    return ""


def _media_kind(media: dict[str, Any]) -> str:
    kind = media.get("kind")
    if isinstance(kind, str) and kind:
        return kind
    mime = str(media.get("mimeType") or "").lower()
    if mime.startswith("video/"):
        return "video"
    if mime.startswith("audio/"):
        return "audio"
    return "image"


def _artifact_line(artifact: dict[str, Any], index: int) -> str | None:
    url = _artifact_url_for_context(artifact)
    if not url:
        return None
    artifact_id = str(
        artifact.get("artifactId") or artifact.get("id") or f"artifact-{index}"
    )
    kind = str(artifact.get("kind") or "media")
    source = str(artifact.get("source") or "unknown")
    flags: list[str] = []
    if artifact.get("selected") or artifact.get("active"):
        flags.append("selected")
    caption = str(artifact.get("caption") or artifact.get("label") or "").strip()
    suffix = f" caption={caption}" if caption else ""
    flag_text = f" {'/'.join(flags)}" if flags else ""
    return f"- {artifact_id}: kind={kind} source={source}{flag_text} url={url}{suffix}"


def _message_media_artifacts(message: dict[str, Any]) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    message_id = str(message.get("id") or "")
    created_at = message.get("createdAt")

    for idx, raw in enumerate(message.get("attachments") or []):
        if not isinstance(raw, dict):
            continue
        url = _artifact_url_for_context(raw)
        if not url:
            continue
        records.append(
            {
                "artifactId": str(
                    raw.get("artifactId")
                    or raw.get("id")
                    or f"attachment-{message_id}-{idx}"
                ),
                "kind": _media_kind(raw),
                "source": "message_attachment",
                "originMessageId": message_id,
                "url": url,
                "thumbnailUrl": raw.get("thumbnailUrl"),
                "mimeType": raw.get("mimeType"),
                "createdAt": created_at,
                "selected": True,
                "label": raw.get("label") or raw.get("name"),
            }
        )

    package = message.get("postPackage") or {}
    if isinstance(package, dict):
        deliverable = str(package.get("deliverable") or "post")
        caption = str(package.get("caption") or "")
        for idx, raw in enumerate(package.get("media") or []):
            if not isinstance(raw, dict):
                continue
            url = _artifact_url_for_context(raw) or _media_url(raw)
            if not url:
                continue
            records.append(
                {
                    "artifactId": f"package-{message_id}-{idx}",
                    "kind": _media_kind(raw),
                    "source": "package_media",
                    "originMessageId": message_id,
                    "url": url,
                    "thumbnailUrl": raw.get("thumbnailUrl"),
                    "mimeType": raw.get("mimeType"),
                    "createdAt": created_at,
                    "deliverable": deliverable,
                    "caption": caption,
                    "selected": False,
                }
            )

    metadata = message.get("metadata") or {}
    if isinstance(metadata, dict):
        for idx, raw in enumerate(metadata.get("artifacts") or []):
            if not isinstance(raw, dict):
                continue
            url = _artifact_url_for_context(raw) or _media_url(raw)
            if not url:
                continue
            records.append(
                {
                    "artifactId": str(
                        raw.get("artifactId")
                        or raw.get("id")
                        or f"metadata-{message_id}-{idx}"
                    ),
                    "kind": _media_kind(raw),
                    "source": str(raw.get("source") or "message_metadata"),
                    "originMessageId": message_id,
                    "url": url,
                    "thumbnailUrl": raw.get("thumbnailUrl"),
                    "mimeType": raw.get("mimeType"),
                    "createdAt": created_at,
                    "selected": bool(raw.get("selected") or raw.get("active")),
                    "label": raw.get("label"),
                }
            )

    return records


def _collect_message_artifacts(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    artifacts: list[dict[str, Any]] = []
    seen: set[str] = set()
    for message in messages:
        for artifact in _message_media_artifacts(message):
            key = str(artifact.get("url") or artifact.get("artifactId") or "")
            if not key or key in seen:
                continue
            seen.add(key)
            artifacts.append(artifact)
    return artifacts


async def _recent_generation_artifacts(
    db: Any,
    character_id: str | None,
    limit: int = 8,
) -> list[dict[str, Any]]:
    query: dict[str, Any] = {"status": "succeeded"}
    if character_id:
        query["characterId"] = character_id

    cursor = db.generations.find(query).sort("createdAt", -1).limit(max(1, limit))
    records: list[dict[str, Any]] = []
    seen: set[str] = set()
    async for generation in cursor:
        generation_id = str(generation.get("_id") or "")
        generation_type = str(generation.get("generationType") or "")
        service = str(generation.get("service") or "")
        prompt = str(generation.get("prompt") or "").strip()
        created_at = generation.get("createdAt")
        for index, raw in enumerate(generation.get("artifacts") or []):
            if not isinstance(raw, dict):
                continue
            url = _artifact_url_for_context(raw)
            if not url or url in seen:
                continue
            seen.add(url)
            kind = _media_kind(raw)
            records.append(
                {
                    "artifactId": f"history-{generation_id}-{index}",
                    "kind": kind,
                    "source": "generation_history",
                    "generationId": generation_id,
                    "url": url,
                    "thumbnailUrl": raw.get("thumbnailUrl"),
                    "mimeType": raw.get("mimeType"),
                    "createdAt": created_at,
                    "generationType": generation_type,
                    "service": service,
                    "label": prompt[:140] if prompt else generation_type or service,
                    "selected": False,
                }
            )
    return records


def _resolve_active_artifacts(
    messages: list[dict[str, Any]],
    latest_text: str,
    history_artifacts: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    message_artifacts = _collect_message_artifacts(messages)
    history_artifacts = history_artifacts or []
    artifacts = [*message_artifacts, *history_artifacts]
    if not artifacts:
        return []
    selected = [artifact for artifact in message_artifacts if artifact.get("selected")]
    if selected:
        return selected[-4:]
    if _mentions_followup_reference(latest_text):
        images = [artifact for artifact in message_artifacts if artifact.get("kind") == "image"]
        if images:
            return images[-2:]
        history_images = [
            artifact for artifact in history_artifacts if artifact.get("kind") == "image"
        ]
        if history_images:
            return history_images[:2]
    return artifacts[-3:]


def _updated_working_brief(
    existing: dict[str, Any] | None,
    messages: list[dict[str, Any]],
    latest_text: str,
) -> dict[str, Any]:
    brief = dict(existing or {})
    user_messages = [
        str(message.get("text") or "").strip()
        for message in messages
        if message.get("role") == "user" and str(message.get("text") or "").strip()
    ]
    if latest_text.strip() and (
        not brief.get("currentGoal") or not _mentions_followup_reference(latest_text)
    ):
        brief["currentGoal"] = latest_text.strip()
    elif not brief.get("currentGoal") and user_messages:
        brief["currentGoal"] = user_messages[0]

    deliverable = _explicit_deliverable_from_text(latest_text)
    if deliverable:
        brief["currentDeliverable"] = deliverable
    elif not brief.get("currentDeliverable"):
        for text in reversed(user_messages):
            deliverable = _explicit_deliverable_from_text(text)
            if deliverable:
                brief["currentDeliverable"] = deliverable
                break
    brief.setdefault("currentDeliverable", "instagram-reel")
    brief["updatedAt"] = now_utc()
    return brief


def _infer_speech_enabled(text: str, fallback: bool = True) -> bool:
    normalized = text.lower()
    if any(
        term in normalized
        for term in ["no voice", "silent", "without narration", "no narration"]
    ):
        return False
    if any(
        term in normalized
        for term in ["voice", "voiceover", "narration", "spoken", "tts"]
    ):
        return True
    return fallback


def _deliverable_label(deliverable: str) -> str:
    hint = DELIVERABLE_HINTS.get(deliverable, {})
    return hint.get("format", deliverable.replace("-", " ").title())


def _resolve_catalog_selection(
    catalog: dict[str, Any],
    provider_id: str | None = None,
    model_id: str | None = None,
    *,
    fallback_to_first: bool = True,
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    providers = catalog.get("providers", [])
    if not providers:
        return None, None
    provider = next((item for item in providers if item["id"] == provider_id), None)
    if provider is None and model_id:
        provider = next(
            (
                item
                for item in providers
                if any(model.get("id") == model_id for model in item.get("models", []))
            ),
            None,
        )
    if provider is None and fallback_to_first:
        provider = providers[0]
    if provider is None:
        return None, None
    models = provider.get("models", [])
    if not models:
        return provider, None
    model = next((item for item in models if item["id"] == model_id), None)
    if model is None and fallback_to_first:
        model = models[0]
    return provider, model


def _resolve_generation_type(
    model: dict[str, Any] | None,
    preferred: str | None,
) -> str | None:
    if model is None:
        return preferred
    supported = model.get("supportsGenerationTypes") or []
    if preferred and preferred in supported:
        return preferred
    default_generation_type = model.get("defaultGenerationType")
    if default_generation_type in supported:
        return str(default_generation_type)
    if supported:
        return str(supported[0])
    return preferred


def _default_voice_id(model: dict[str, Any] | None) -> str | None:
    if not model:
        return None
    for parameter in model.get("parameters", []):
        if parameter.get("key") != "voice" or parameter.get("type") != "select":
            continue
        default_value = parameter.get("defaultValue")
        if isinstance(default_value, str) and default_value:
            return default_value
        options = parameter.get("options") or []
        if options:
            return options[0].get("value")
    return None


def _label(value: dict[str, Any] | None, fallback: str) -> str:
    if not value:
        return fallback
    return str(value.get("label") or value.get("id") or fallback)


def _enrich_dataset_doc(dataset_doc: dict[str, Any] | None) -> dict[str, Any] | None:
    if not dataset_doc:
        return None
    character_sheet_url = character_sheet_url_from_doc(dataset_doc)
    if not character_sheet_url:
        return dataset_doc
    if dataset_doc.get("characterSheetUrl") == character_sheet_url:
        return dataset_doc
    enriched = dict(dataset_doc)
    enriched["characterSheetUrl"] = character_sheet_url
    return enriched


def _auto_reference_asset_urls(dataset_doc: dict[str, Any] | None) -> list[str]:
    if not dataset_doc:
        return []
    urls: list[str] = []
    character_sheet_url = dataset_doc.get("characterSheetUrl")
    if isinstance(character_sheet_url, str) and character_sheet_url:
        urls.append(character_sheet_url)
    shots = dataset_doc.get("shots", [])
    approved = [shot for shot in shots if shot.get("approved") and shot.get("imageUrl")]
    fallback = [shot for shot in shots if shot.get("imageUrl")]
    for shot in (approved or fallback)[:3]:
        image_url = shot.get("imageUrl")
        if isinstance(image_url, str) and image_url:
            urls.append(image_url)
    return _dedupe(urls)


async def _recent_lora_urls(db: Any, character_id: str) -> list[str]:
    cursor = (
        db.lora_jobs.find({"characterId": character_id, "status": "succeeded"})
        .sort("updatedAt", -1)
        .limit(4)
    )
    urls: list[str] = []
    async for job in cursor:
        result_url = job.get("resultUrl")
        if isinstance(result_url, str) and result_url:
            urls.append(result_url)
    return _dedupe(urls)


def _reference_summary(
    dataset_doc: dict[str, Any] | None,
    reference_urls: list[str],
    lora_urls: list[str],
    has_character: bool,
) -> str:
    parts: list[str] = []
    if dataset_doc and dataset_doc.get("characterSheetUrl"):
        parts.append("character sheet")
    approved_shots = 0
    if dataset_doc:
        approved_shots = sum(
            1
            for shot in dataset_doc.get("shots", [])
            if shot.get("approved") and shot.get("imageUrl")
        )
    if approved_shots > 0:
        parts.append(f"{min(3, approved_shots)} approved dataset shot(s)")
    if reference_urls:
        parts.append(f"{len(reference_urls)} link(s) from your message")
    if lora_urls:
        parts.append(f"{len(lora_urls)} LoRA source(s)")
    if parts:
        return ", ".join(parts)
    return "character persona only" if has_character else "message context only"


def _build_draft_summary(
    draft: PostCreatorChatDraft,
    visual_provider: dict[str, Any] | None,
    visual_model: dict[str, Any] | None,
    speech_provider: dict[str, Any] | None,
    speech_model: dict[str, Any] | None,
    dataset_doc: dict[str, Any] | None,
    character: CharacterInput | None,
) -> str:
    deliverable_label = _deliverable_label(draft.deliverable)
    visual_label = f"{_label(visual_provider, 'Auto-select provider')} / {_label(visual_model, 'best-fit model')}"
    video_mode_text = (
        f" via {draft.targetVideoGenerationType}"
        if draft.targetVideoGenerationType
        and DELIVERABLE_HINTS.get(draft.deliverable, {}).get("primaryService") == "video"
        else ""
    )
    speech_text = "without a speech pass"
    if draft.speechEnabled:
        voice_text = f" with voice {draft.speechVoiceId}" if draft.speechVoiceId else ""
        speech_text = (
            f"and {_label(speech_provider, 'Auto-select provider')} / "
            f"{_label(speech_model, 'best-fit model')}{voice_text} for voice"
        )
    references = _reference_summary(
        dataset_doc,
        draft.referenceUrls,
        draft.loraUrls,
        bool(character),
    )
    return (
        f"{deliverable_label} using {visual_label}{video_mode_text} {speech_text}. "
        f"References: {references}."
    )


async def _load_character_context(
    db: Any,
    character_id: str | None,
) -> tuple[CharacterInput | None, dict[str, Any] | None, list[str]]:
    if not character_id:
        return None, None, []
    character_doc = await db.characters.find_one(
        {"_id": _parse_object_id(character_id, "character id")}
    )
    if not character_doc:
        raise PostCreatorError("Character not found.")
    character = CharacterInput.model_validate(character_doc["input"])
    dataset_doc = await db.datasets.find_one(
        {"characterId": character_id},
        sort=[("updatedAt", -1)],
    )
    dataset_doc = _enrich_dataset_doc(dataset_doc)
    lora_urls = await _recent_lora_urls(db, character_id)
    return character, dataset_doc, lora_urls


def _draft_from_message(
    content: str,
    character: CharacterInput | None,
    dataset_doc: dict[str, Any] | None,
    lora_urls: list[str],
) -> PostCreatorChatDraft:
    defaults = character.postDefaults if character else CharacterPostDefaults()
    defaults = defaults or CharacterPostDefaults()
    deliverable = _infer_deliverable(content)
    speech_enabled = _infer_speech_enabled(
        content,
        bool(
            defaults.speechProviderId
            or defaults.speechModelId
            or defaults.speechVoiceId
            or DELIVERABLE_HINTS.get(deliverable, {}).get("primaryService") == "video"
        ),
    )

    image_provider, image_model = _resolve_catalog_selection(
        load_image_catalog(),
        defaults.imageProviderId,
        defaults.imageModelId,
        fallback_to_first=False,
    )
    video_provider, video_model = _resolve_catalog_selection(
        load_video_catalog(),
        defaults.videoProviderId,
        defaults.videoModelId,
        fallback_to_first=False,
    )
    speech_provider, speech_model = _resolve_catalog_selection(
        load_speech_catalog(),
        defaults.speechProviderId,
        defaults.speechModelId,
        fallback_to_first=False,
    )
    llm_catalog = load_llm_catalog()
    llm_provider = next(
        (
            provider
            for provider in llm_catalog.get("providers", [])
            if provider.get("id") == "openrouter"
        ),
        llm_catalog.get("providers", [None])[0],
    )
    llm_provider_id = (
        str(llm_provider.get("id", "openrouter")) if llm_provider else "openrouter"
    )
    llm_model = resolve_llm_model(llm_provider_id, "post-creation-plan", None)

    selected_lora_urls = defaults.loraUrls or lora_urls[:2]
    draft = PostCreatorChatDraft(
        task=content.strip(),
        deliverable=deliverable,
        speechEnabled=speech_enabled,
        speechProviderId=(
            speech_provider.get("id") if speech_enabled and speech_provider else None
        ),
        speechModelId=(
            speech_model.get("id") if speech_enabled and speech_model else None
        ),
        speechVoiceId=(
            defaults.speechVoiceId or _default_voice_id(speech_model)
            if speech_enabled
            else None
        ),
        targetImageProviderId=image_provider.get("id") if image_provider else None,
        targetImageModelId=image_model.get("id") if image_model else None,
        targetVideoProviderId=video_provider.get("id") if video_provider else None,
        targetVideoModelId=video_model.get("id") if video_model else None,
        targetVideoGenerationType=_resolve_generation_type(
            video_model,
            defaults.defaultVideoGenerationType,
        ),
        referenceUrls=_extract_urls(content),
        referenceAssetUrls=_auto_reference_asset_urls(dataset_doc),
        loraUrls=_dedupe(selected_lora_urls),
        llmProviderId=llm_provider_id,
        llmModelId=llm_model.get("id"),
    )

    primary_service = DELIVERABLE_HINTS.get(deliverable, {}).get(
        "primaryService", "image"
    )
    visual_provider = video_provider if primary_service == "video" else image_provider
    visual_model = video_model if primary_service == "video" else image_model
    draft.summary = _build_draft_summary(
        draft,
        visual_provider,
        visual_model,
        speech_provider,
        speech_model,
        dataset_doc,
        character,
    )
    return draft


def _confirmation_text(
    character_name: str | None,
    draft: PostCreatorChatDraft,
) -> str:
    subject = f" for {character_name}" if character_name else ""
    return (
        f"I inferred this workflow{subject}: {draft.summary} "
        "Confirm to run it, or send a follow-up message and I will revise the draft."
    )


def _message_to_prompt_line(message: dict[str, Any]) -> str | None:
    role = "Assistant" if message.get("role") == "assistant" else "User"
    kind = message.get("kind") or "text"

    if kind == "status":
        return None

    if kind == "plan":
        plan = message.get("plan") or {}
        concept = str(plan.get("conceptTitle") or "").strip()
        summary = str(message.get("text") or "").strip()
        content = concept or summary
        return f"{role}: {content}" if content else None

    if kind == "package":
        package = message.get("postPackage") or {}
        deliverable = str(package.get("deliverable") or "post").strip()
        caption = str(package.get("caption") or "").strip()
        media = package.get("media") or []
        summary = f"Completed {deliverable} package"
        if media:
            summary += f" with {len(media)} media item(s)"
            media_lines: list[str] = []
            for index, item in enumerate(media[:6], start=1):
                if not isinstance(item, dict):
                    continue
                url = _media_url(item)
                kind_label = _media_kind(item)
                if url:
                    media_lines.append(f"media {index}: {kind_label} {url}")
            if media_lines:
                summary += ". " + "; ".join(media_lines)
        if caption:
            summary += f". Caption: {caption}"
        return f"Assistant: {summary.strip()}"

    text = str(message.get("text") or "").strip()
    if not text:
        return None
    return f"{role}: {text}"


def _build_conversation_prompt(messages: list[dict[str, Any]]) -> str:
    lines = [
        line
        for line in (_message_to_prompt_line(message) for message in messages)
        if line
    ]
    if not lines:
        return ""
    trimmed = lines[-12:]
    return (
        "Conversation transcript:\n"
        + "\n".join(trimmed)
        + "\n\nUse the existing conversation context when planning the next step. "
        "Ask a clarifying question if the creative brief is still underspecified."
    )


def _build_session_context_pack(
    session_doc: dict[str, Any],
    latest_text: str,
    history_artifacts: list[dict[str, Any]] | None = None,
) -> tuple[str, dict[str, Any]]:
    messages = session_doc.get("messages") or []
    history_artifacts = history_artifacts or []
    working_brief = _updated_working_brief(
        session_doc.get("workingBrief"),
        messages,
        latest_text,
    )
    transcript = [
        line
        for line in (_message_to_prompt_line(message) for message in messages)
        if line
    ][-16:]
    message_artifacts = _collect_message_artifacts(messages)
    artifacts = [*message_artifacts, *history_artifacts]
    active_artifacts = _resolve_active_artifacts(
        messages,
        latest_text,
        history_artifacts,
    )

    artifact_lines = [
        line
        for line in (
            _artifact_line(artifact, index)
            for index, artifact in enumerate(artifacts[-12:], start=1)
        )
        if line
    ]
    active_lines = [
        line
        for line in (
            _artifact_line(artifact, index)
            for index, artifact in enumerate(active_artifacts, start=1)
        )
        if line
    ]

    reference_instruction = (
        "The latest user message appears to reference prior media. Resolve it using "
        "active/selected artifacts first, then recent generation history image artifacts. "
        "If no suitable artifact is listed, ask a clarifying question."
        if _mentions_followup_reference(latest_text)
        else "No implicit media reference was detected in the latest user message."
    )

    sections = [
        "Session context pack:",
        "Working brief:",
        f"- currentGoal: {working_brief.get('currentGoal') or '(unknown)'}",
        f"- currentDeliverable: {working_brief.get('currentDeliverable') or '(unknown)'}",
        f"- openRouterSessionId: {session_doc.get('openRouterSessionId') or '(not set)'}",
        "",
        "Recent transcript:",
        *(transcript or ["(none)"]),
        "",
        "Active/selected artifacts:",
        *(active_lines or ["(none)"]),
        "",
        "All relevant artifacts:",
        *(artifact_lines or ["(none)"]),
        "",
        "Reference resolution:",
        reference_instruction,
        "",
        "Instruction:",
        "Use the working brief, transcript, and artifact URLs/IDs when planning the next step. Preserve the user's original deliverable unless they clearly change it. If the user asks to turn an image into a reel/video and an image artifact is active or recent, propose an image-to-video or reference-to-video workflow instead of asking what reel means.",
    ]
    return "\n".join(sections), working_brief


async def create_post_plan(req: PostCreatorRequest) -> PostCreatorResponse:
    if not req.task.strip():
        raise PostCreatorError("Enter a task before creating a post plan.")

    db = get_db()
    if db is None and req.characterId:
        raise PostCreatorError("MongoDB is required for character-aware post creation.")

    char: CharacterInput | None = None
    dataset_doc: dict[str, Any] | None = None
    if req.characterId:
        if db is None:
            raise PostCreatorError(
                "MongoDB is required for character-aware post creation."
            )
        character_oid = _parse_object_id(req.characterId, "character id")
        char_doc = await db.characters.find_one({"_id": character_oid})
        if not char_doc:
            raise PostCreatorError("Character not found.")

        char = CharacterInput.model_validate(char_doc["input"])
        dataset_doc = await db.datasets.find_one(
            {"characterId": req.characterId},
            sort=[("updatedAt", -1)],
        )

    try:
        api_key = resolve_llm_api_key(req.llmProviderId)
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

    if db is not None:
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
    )


async def create_chat_session(
    character_id: str | None,
) -> PostCreatorChatSessionResponse:
    db = get_db()
    if db is None:
        raise PostCreatorError("MongoDB is required for chat-based post creation.")

    await _load_character_context(db, character_id)
    timestamp = now_utc()
    doc = {
        "characterId": character_id,
        "currentRunId": None,
        "openRouterSessionId": None,
        "title": "",
        "status": "idle",
        "messages": [],
        "draft": None,
        "workingBrief": {},
        "errorMessage": None,
        "createdAt": timestamp,
        "updatedAt": timestamp,
    }
    res = await db.post_creator_chat_sessions.insert_one(doc)
    doc["_id"] = res.inserted_id
    doc["openRouterSessionId"] = f"post-session-{res.inserted_id}"
    await db.post_creator_chat_sessions.update_one(
        {"_id": res.inserted_id},
        {"$set": {"openRouterSessionId": doc["openRouterSessionId"]}},
    )
    return serialize_chat_session_doc(doc)


async def list_chat_sessions(
    character_id: str | None = None,
    limit: int = 100,
) -> list[PostCreatorChatSessionSummary]:
    db = get_db()
    if db is None:
        raise PostCreatorError("MongoDB is required for chat-based post creation.")

    query: dict[str, Any] = {}
    if character_id:
        query["characterId"] = character_id

    cursor = (
        db.post_creator_chat_sessions.find(query)
        .sort("updatedAt", -1)
        .limit(max(1, min(limit, 200)))
    )
    docs = await cursor.to_list(length=max(1, min(limit, 200)))

    character_names: dict[str, str] = {}
    char_ids = {doc.get("characterId") for doc in docs if doc.get("characterId")}
    for cid in char_ids:
        try:
            char_doc = await db.characters.find_one({"_id": ObjectId(cid)})
        except Exception:
            char_doc = None
        if char_doc:
            name = (char_doc.get("input") or {}).get("name") or ""
            if name:
                character_names[cid] = name

    summaries: list[PostCreatorChatSessionSummary] = []
    for doc in docs:
        doc = await _apply_run_state_to_session_doc(db, doc)
        messages = doc.get("messages") or []
        stored_title = (doc.get("title") or "").strip()
        first_user = next(
            (m for m in messages if m.get("role") == "user"),
            None,
        )
        last = messages[-1] if messages else None
        if stored_title:
            title = stored_title
        else:
            source = (first_user or {}).get("text") or ""
            title = source.strip().splitlines()[0] if source else ""
        if not title:
            title = "New chat"
        if len(title) > 80:
            title = title[:77].rstrip() + "\u2026"
        preview = (last or {}).get("text") or ""
        preview = preview.strip().replace("\n", " ")
        if len(preview) > 140:
            preview = preview[:137].rstrip() + "\u2026"
        cid = doc.get("characterId")
        summaries.append(
            PostCreatorChatSessionSummary(
                id=str(doc.get("_id")),
                characterId=cid,
                characterName=character_names.get(cid) if cid else None,
                status=doc.get("status") or "idle",
                title=title or "New chat",
                preview=preview,
                messageCount=len(messages),
                createdAt=doc.get("createdAt"),
                updatedAt=doc.get("updatedAt"),
            )
        )
    return summaries


async def get_chat_session(session_id: str) -> PostCreatorChatSessionResponse:
    db = get_db()
    if db is None:
        raise PostCreatorError("MongoDB is required for chat-based post creation.")

    doc = await db.post_creator_chat_sessions.find_one(
        {"_id": _parse_object_id(session_id, "session id")}
    )
    if not doc:
        raise PostCreatorError("Chat session not found.")
    doc = await _apply_run_state_to_session_doc(db, doc)
    return serialize_chat_session_doc(doc)


async def delete_chat_session(session_id: str) -> None:
    db = get_db()
    if db is None:
        raise PostCreatorError("MongoDB is required for chat-based post creation.")
    await db.post_creator_chat_sessions.delete_one(
        {"_id": _parse_object_id(session_id, "session id")}
    )


async def delete_all_chat_sessions_except_latest() -> int:
    db = get_db()
    if db is None:
        raise PostCreatorError("MongoDB is required for chat-based post creation.")
    latest = await db.post_creator_chat_sessions.find_one({}, sort=[("updatedAt", -1)])
    if not latest:
        return 0
    result = await db.post_creator_chat_sessions.delete_many(
        {"_id": {"$ne": latest["_id"]}}
    )
    return int(result.deleted_count or 0)


async def submit_chat_message(
    session_id: str,
    content: str,
    llm_model_id: str | None = None,
    attachments: list[dict[str, Any]] | None = None,
    artifact_ids: list[str] | None = None,
    reference_ids: list[str] | None = None,
    metadata: dict[str, Any] | None = None,
) -> PostCreatorChatSessionResponse:
    if not content.strip():
        raise PostCreatorError("Enter a message before sending it to the agent.")

    db = get_db()
    if db is None:
        raise PostCreatorError("MongoDB is required for chat-based post creation.")

    session_oid = _parse_object_id(session_id, "session id")
    session_doc = await db.post_creator_chat_sessions.find_one({"_id": session_oid})
    if not session_doc:
        raise PostCreatorError("Chat session not found.")
    session_doc = await _apply_run_state_to_session_doc(db, session_doc)
    if session_doc.get("status") == "running":
        raise PostCreatorError("The agent is already working. Wait for it to finish.")

    message_payload = _message(
        "user",
        "text",
        content.strip(),
        attachments=attachments,
        artifact_ids=artifact_ids,
        reference_ids=reference_ids,
        metadata=metadata,
    )
    working_brief = _updated_working_brief(
        session_doc.get("workingBrief"),
        [*(session_doc.get("messages") or []), message_payload],
        content.strip(),
    )
    set_fields: dict[str, Any] = {
        "draft": None,
        "workingBrief": working_brief,
        "errorMessage": None,
        "updatedAt": now_utc(),
    }
    if not session_doc.get("openRouterSessionId"):
        set_fields["openRouterSessionId"] = f"post-session-{session_oid}"
    if not session_doc.get("title"):
        title = content.strip().splitlines()[0] if content.strip() else ""
        if len(title) > 60:
            title = title[:57].rstrip() + "\u2026"
        if title:
            set_fields["title"] = title
    await db.post_creator_chat_sessions.update_one(
        {"_id": session_oid},
        {
            "$push": {"messages": message_payload},
            "$set": set_fields,
        },
    )

    updated_session = await db.post_creator_chat_sessions.find_one({"_id": session_oid})
    if not updated_session:
        raise PostCreatorError("Chat session not found.")

    history_artifacts = await _recent_generation_artifacts(
        db,
        updated_session.get("characterId"),
    )
    prompt, working_brief = _build_session_context_pack(
        updated_session,
        content.strip(),
        history_artifacts,
    )
    await db.post_creator_chat_sessions.update_one(
        {"_id": session_oid},
        {"$set": {"workingBrief": working_brief, "updatedAt": now_utc()}},
    )
    if not prompt:
        prompt = content.strip()

    current_run_id = updated_session.get("currentRunId")
    current_run = None
    if current_run_id:
        current_run = await reconcile_run_liveness(current_run_id)

    if current_run and current_run.get("status") == "awaiting_user":
        await resume_run(
            current_run_id,
            content.strip(),
            persist_reply_to_session=False,
            conversation_prompt=prompt,
        )
    else:
        await start_run(
            session_id=session_id,
            prompt=prompt,
            character_id=updated_session.get("characterId"),
            llm_model_id=llm_model_id,
        )

    return await get_chat_session(session_id)


async def start_chat_workflow(
    session_id: str, llm_model_id: str | None = None
) -> PostCreatorChatSessionResponse:
    db = get_db()
    if db is None:
        raise PostCreatorError("MongoDB is required for chat-based post creation.")

    session_oid = _parse_object_id(session_id, "session id")
    session_doc = await db.post_creator_chat_sessions.find_one({"_id": session_oid})
    if not session_doc:
        raise PostCreatorError("Chat session not found.")
    session_doc = await _apply_run_state_to_session_doc(db, session_doc)
    if session_doc.get("status") == "running":
        raise PostCreatorError("The agent is already working.")
    if not session_doc.get("draft"):
        raise PostCreatorError(
            "Send a request first so the agent has something to confirm."
        )

    if llm_model_id and "draft" in session_doc:
        session_doc["draft"]["llmModelId"] = llm_model_id
        await db.post_creator_chat_sessions.update_one(
            {"_id": session_oid}, {"$set": {"draft": session_doc["draft"]}}
        )

    await db.post_creator_chat_sessions.update_one(
        {"_id": session_oid},
        {
            "$push": {
                "messages": _message(
                    "assistant",
                    "status",
                    "Starting the workflow.",
                )
            },
            "$set": {
                "status": "running",
                "errorMessage": None,
                "updatedAt": now_utc(),
            },
        },
    )
    return await get_chat_session(session_id)


def _request_from_draft(
    character_id: str | None,
    draft: PostCreatorChatDraft,
) -> PostCreatorRequest:
    return PostCreatorRequest(
        characterId=character_id,
        task=draft.task,
        deliverable=draft.deliverable,
        objective=draft.objective,
        personaOverride=draft.personaOverride,
        speechProviderId=draft.speechProviderId if draft.speechEnabled else None,
        speechModelId=draft.speechModelId if draft.speechEnabled else None,
        speechVoiceId=draft.speechVoiceId if draft.speechEnabled else None,
        targetImageProviderId=draft.targetImageProviderId,
        targetImageModelId=draft.targetImageModelId,
        targetVideoProviderId=draft.targetVideoProviderId,
        targetVideoModelId=draft.targetVideoModelId,
        targetVideoGenerationType=draft.targetVideoGenerationType,
        referenceUrls=draft.referenceUrls,
        referenceAssetUrls=draft.referenceAssetUrls,
        referenceImages=draft.referenceImages,
        loraUrls=draft.loraUrls,
        referenceNotes=draft.referenceNotes,
        llmProviderId=draft.llmProviderId,
        llmModelId=draft.llmModelId,
    )


async def _push_session_message(
    session_id: str,
    role: str,
    kind: str,
    text: str,
    *,
    plan: PostCreationPlan | None = None,
    status: str | None = None,
    clear_draft: bool = False,
    error_message: str | None = None,
) -> None:
    db = get_db()
    if db is None:
        return

    set_payload: dict[str, Any] = {"updatedAt": now_utc()}
    if status is not None:
        set_payload["status"] = status
    if clear_draft:
        set_payload["draft"] = None
    if error_message is not None:
        set_payload["errorMessage"] = error_message

    await db.post_creator_chat_sessions.update_one(
        {"_id": _parse_object_id(session_id, "session id")},
        {
            "$push": {"messages": _message(role, kind, text, plan=plan)},
            "$set": set_payload,
        },
    )


async def run_chat_workflow(
    session_id: str,
) -> None:
    db = get_db()
    if db is None:
        return

    session_oid = _parse_object_id(session_id, "session id")
    session_doc = await db.post_creator_chat_sessions.find_one({"_id": session_oid})
    if not session_doc or not session_doc.get("draft"):
        return

    draft = PostCreatorChatDraft.model_validate(session_doc["draft"])
    try:
        await _push_session_message(
            session_id,
            "assistant",
            "status",
            "Resolving character context and latest dataset references.",
            status="running",
        )
        await _push_session_message(
            session_id,
            "assistant",
            "status",
            "Preparing the confirmed workflow and model targets.",
            status="running",
        )
        await _push_session_message(
            session_id,
            "assistant",
            "status",
            "Generating the final production brief.",
            status="running",
        )

        response = await create_post_plan(
            _request_from_draft(session_doc.get("characterId"), draft)
        )

        await _push_session_message(
            session_id,
            "assistant",
            "plan",
            (
                f"Final output ready: {response.plan.conceptTitle}. "
                "I returned the caption, storyboard, asset prompts, and next actions."
            ),
            plan=response.plan,
            status="completed",
            clear_draft=True,
            error_message=None,
        )
    except Exception as exc:  # noqa: BLE001
        await _push_session_message(
            session_id,
            "assistant",
            "text",
            f"I couldn't finish the workflow: {exc}",
            status="failed",
            error_message=str(exc),
        )
