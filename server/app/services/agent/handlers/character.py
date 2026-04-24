"""Character + dataset tool handlers.

Tools:
  - resolve_character_context: persona, postDefaults, LoRA urls, dataset summary.
  - list_dataset_shots: paginate dataset shots with optional filters.
  - select_dataset_references: two-stage picker (rule filter + keyword score) for
    identity references. LLM re-rank is deferred to Phase 3.
"""

from __future__ import annotations

import re
from typing import Any

from bson import ObjectId

from ....db.mongo import get_db
from ...dataset_assets import character_sheet_url_from_doc
from ..tools import AgentTool, ToolContext, ToolRegistry


async def _load_character(character_id: str) -> dict[str, Any] | None:
    db = get_db()
    if db is None or not character_id:
        return None
    try:
        oid = ObjectId(character_id)
    except Exception:
        return None
    return await db.characters.find_one({"_id": oid})


async def _load_dataset(character_id: str) -> dict[str, Any] | None:
    db = get_db()
    if db is None or not character_id:
        return None
    return await db.datasets.find_one({"characterId": character_id})


def _persona_summary(doc: dict[str, Any]) -> dict[str, Any]:
    inp = doc.get("input") or {}
    return {
        "name": inp.get("name"),
        "triggerWord": inp.get("triggerWord"),
        "concept": inp.get("concept"),
        "visualStyle": inp.get("visualStyle"),
        "targetAspectRatio": inp.get("targetAspectRatio"),
        "mustInclude": inp.get("mustInclude") or [],
        "avoid": inp.get("avoid") or [],
        "notes": inp.get("notes"),
        "postDefaults": inp.get("postDefaults") or {},
    }


async def _resolve_character_context(
    args: dict[str, Any], ctx: ToolContext
) -> dict[str, Any]:
    character_id = args.get("characterId") or ctx.character_id
    if not character_id:
        return {
            "found": False,
            "message": "No characterId provided; agent must rely on the brief only.",
        }
    doc = await _load_character(character_id)
    if doc is None:
        return {"found": False, "characterId": character_id}
    dataset = await _load_dataset(character_id)
    approved = [s for s in (dataset or {}).get("shots", []) if s.get("approved")]
    persona = _persona_summary(doc)
    return {
        "found": True,
        "characterId": character_id,
        "persona": persona,
        "postDefaults": persona.get("postDefaults") or {},
        "dataset": {
            "status": (dataset or {}).get("status"),
            "folderPath": (dataset or {}).get("folderPath"),
            "totalShots": len((dataset or {}).get("shots", [])),
            "approvedShots": len(approved),
            "characterSheetUrl": character_sheet_url_from_doc(dataset),
            "loraUrls": (persona.get("postDefaults") or {}).get("loraUrls") or [],
        },
    }


def _shot_to_dict(shot: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": shot.get("id"),
        "label": shot.get("label"),
        "category": shot.get("category"),
        "prompt": shot.get("prompt"),
        "caption": shot.get("caption"),
        "approved": bool(shot.get("approved")),
        "imageUrl": shot.get("imageUrl"),
    }


async def _list_dataset_shots(args: dict[str, Any], ctx: ToolContext) -> dict[str, Any]:
    character_id = args.get("characterId") or ctx.character_id
    approved_only = bool(args.get("approvedOnly", True))
    categories = args.get("categories") or []
    limit = int(args.get("limit") or 12)
    query = (args.get("query") or "").strip().lower()

    dataset = await _load_dataset(character_id) if character_id else None
    if dataset is None:
        return {"characterId": character_id, "shots": [], "total": 0}

    shots = dataset.get("shots", []) or []
    if approved_only:
        shots = [s for s in shots if s.get("approved")]
    if categories:
        allowed = {c.lower() for c in categories}
        shots = [s for s in shots if (s.get("category") or "").lower() in allowed]
    if query:
        terms = [t for t in re.split(r"\s+", query) if t]

        def matches(s: dict[str, Any]) -> bool:
            hay = " ".join(
                [
                    s.get("label") or "",
                    s.get("category") or "",
                    s.get("prompt") or "",
                    s.get("caption") or "",
                ]
            ).lower()
            return all(term in hay for term in terms)

        shots = [s for s in shots if matches(s)]

    total = len(shots)
    shots = shots[:limit]
    return {
        "characterId": character_id,
        "shots": [_shot_to_dict(s) for s in shots],
        "total": total,
        "characterSheetUrl": character_sheet_url_from_doc(dataset),
    }


def _score_shot(shot: dict[str, Any], keywords: list[str]) -> int:
    if not keywords:
        return 0
    hay = " ".join(
        [
            shot.get("label") or "",
            shot.get("category") or "",
            shot.get("prompt") or "",
            shot.get("caption") or "",
        ]
    ).lower()
    return sum(1 for k in keywords if k and k in hay)


async def _select_dataset_references(
    args: dict[str, Any], ctx: ToolContext
) -> dict[str, Any]:
    character_id = args.get("characterId") or ctx.character_id
    goal = (args.get("goal") or "").lower()
    desired = [c.lower() for c in (args.get("desiredCategories") or [])]
    must_show = [w.lower() for w in (args.get("mustShow") or [])]
    avoid = [w.lower() for w in (args.get("avoid") or [])]
    count = max(1, min(int(args.get("count") or 3), 6))

    dataset = await _load_dataset(character_id) if character_id else None
    sheet_url = character_sheet_url_from_doc(dataset) if dataset else None

    picks: list[dict[str, Any]] = []
    if sheet_url:
        picks.append(
            {
                "id": "character-sheet",
                "label": "Character Sheet",
                "category": "reference-sheet",
                "imageUrl": sheet_url,
                "prompt": "Canonical character sheet.",
                "score": 100,
            }
        )

    if dataset:
        shots = [s for s in dataset.get("shots", []) if s.get("imageUrl")]
        approved = [s for s in shots if s.get("approved")] or shots
        # Rule filter
        filtered = approved
        if desired:
            tagged = [
                s for s in approved if (s.get("category") or "").lower() in desired
            ]
            if tagged:
                filtered = tagged
        if avoid:
            filtered = [
                s
                for s in filtered
                if not any(
                    a
                    in ((s.get("prompt") or "") + " " + (s.get("label") or "")).lower()
                    for a in avoid
                )
            ]
        keywords = [w for w in re.split(r"\s+", goal) if w] + must_show
        ranked = sorted(filtered, key=lambda s: _score_shot(s, keywords), reverse=True)
        for shot in ranked:
            if len([p for p in picks if p.get("id") != "character-sheet"]) >= count:
                break
            picks.append({**_shot_to_dict(shot), "score": _score_shot(shot, keywords)})

    return {
        "characterId": character_id,
        "picks": picks,
        "count": len(picks),
    }


RESOLVE_CHARACTER_CONTEXT = AgentTool(
    name="resolve_character_context",
    description=(
        "Load persona, postDefaults, LoRA URLs, and dataset summary for the "
        "active character. Call first when a characterId is provided."
    ),
    parameters={
        "type": "object",
        "properties": {
            "characterId": {
                "type": "string",
                "description": "Mongo ObjectId of the character",
            },
        },
    },
    handler=_resolve_character_context,
)


LIST_DATASET_SHOTS = AgentTool(
    name="list_dataset_shots",
    description="List dataset shots for a character, optionally filtered by category or keyword.",
    parameters={
        "type": "object",
        "properties": {
            "characterId": {"type": "string"},
            "approvedOnly": {"type": "boolean", "default": True},
            "categories": {"type": "array", "items": {"type": "string"}},
            "limit": {"type": "integer", "minimum": 1, "maximum": 40, "default": 12},
            "query": {"type": "string"},
        },
    },
    handler=_list_dataset_shots,
)


SELECT_DATASET_REFERENCES = AgentTool(
    name="select_dataset_references",
    description=(
        "Pick the strongest dataset shots (plus the character sheet when "
        "available) to use as identity references for a generation step."
    ),
    parameters={
        "type": "object",
        "properties": {
            "characterId": {"type": "string"},
            "goal": {
                "type": "string",
                "description": "Short natural-language goal (e.g. 'sunset rooftop reel').",
            },
            "deliverable": {"type": "string"},
            "desiredCategories": {"type": "array", "items": {"type": "string"}},
            "mustShow": {"type": "array", "items": {"type": "string"}},
            "avoid": {"type": "array", "items": {"type": "string"}},
            "aspectRatio": {"type": "string"},
            "count": {"type": "integer", "minimum": 1, "maximum": 6, "default": 3},
        },
        "required": ["goal"],
    },
    handler=_select_dataset_references,
)


def register(reg: ToolRegistry) -> None:
    reg.register(RESOLVE_CHARACTER_CONTEXT)
    reg.register(LIST_DATASET_SHOTS)
    reg.register(SELECT_DATASET_REFERENCES)
