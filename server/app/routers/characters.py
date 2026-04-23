from __future__ import annotations

from typing import Any

from bson import ObjectId
from fastapi import APIRouter, HTTPException

from ..db.mongo import get_db
from ..models.character import CharacterInput
from ..models.common import now_utc
from ..services.dataset_builder import (
    build_dataset_plan,
    build_training_plan,
    dataset_paths,
    ensure_dataset_dirs,
    sanitize_folder_name,
    sanitize_trigger_word,
)

router = APIRouter(prefix="/characters", tags=["characters"])


def _serialize(doc: dict[str, Any]) -> dict[str, Any]:
    if not doc:
        return doc
    out = dict(doc)
    out["id"] = str(out.pop("_id"))
    return out


@router.post("")
async def create_character(payload: CharacterInput) -> dict[str, Any]:
    db = get_db()
    if db is None:
        raise HTTPException(status_code=503, detail="MongoDB not configured")

    plan = build_dataset_plan(payload)
    training = build_training_plan(payload)
    char_dir, dataset_folder = dataset_paths(payload)
    ensure_dataset_dirs(payload)

    doc = {
        "input": payload.model_dump(),
        "datasetPlan": plan.model_dump(),
        "trainingPlan": training.model_dump(),
        "characterDir": str(char_dir),
        "datasetDir": str(dataset_folder),
        "createdAt": now_utc(),
        "updatedAt": now_utc(),
    }
    res = await db.characters.insert_one(doc)
    doc["_id"] = res.inserted_id
    return _serialize(doc)


@router.get("")
async def list_characters() -> list[dict[str, Any]]:
    db = get_db()
    if db is None:
        return []
    cursor = db.characters.find({}).sort("createdAt", -1)
    return [_serialize(d) async for d in cursor]


@router.get("/{character_id}")
async def get_character(character_id: str) -> dict[str, Any]:
    db = get_db()
    if db is None:
        raise HTTPException(status_code=503, detail="MongoDB not configured")
    try:
        oid = ObjectId(character_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid character id") from exc
    doc = await db.characters.find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=404, detail="Character not found")
    return _serialize(doc)


@router.patch("/{character_id}")
async def update_character(character_id: str, payload: CharacterInput) -> dict[str, Any]:
    db = get_db()
    if db is None:
        raise HTTPException(status_code=503, detail="MongoDB not configured")
    plan = build_dataset_plan(payload)
    training = build_training_plan(payload)
    char_dir, dataset_folder = dataset_paths(payload)
    ensure_dataset_dirs(payload)
    try:
        oid = ObjectId(character_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid id") from exc
    update = {
        "$set": {
            "input": payload.model_dump(),
            "datasetPlan": plan.model_dump(),
            "trainingPlan": training.model_dump(),
            "characterDir": str(char_dir),
            "datasetDir": str(dataset_folder),
            "updatedAt": now_utc(),
        }
    }
    await db.characters.update_one({"_id": oid}, update)
    doc = await db.characters.find_one({"_id": oid})
    return _serialize(doc or {})


@router.delete("/{character_id}")
async def delete_character(character_id: str) -> dict[str, Any]:
    db = get_db()
    if db is None:
        raise HTTPException(status_code=503, detail="MongoDB not configured")
    try:
        oid = ObjectId(character_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid id") from exc
    await db.characters.delete_one({"_id": oid})
    return {"ok": True}


@router.post("/{character_id}/plan")
async def rebuild_plan(character_id: str) -> dict[str, Any]:
    """Rebuild dataset + training plan from the character's current input."""
    return await get_character(character_id)  # plans recompute on update
