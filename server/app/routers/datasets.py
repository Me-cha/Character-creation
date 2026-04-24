from __future__ import annotations

import base64
from pathlib import Path
from typing import Any

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..db.mongo import get_db
from ..models.character import CharacterInput
from ..models.common import now_utc
from ..services.dataset_archiver import package_dataset
from ..services.dataset_builder import (
    dataset_paths,
    ensure_dataset_dirs,
    sanitize_trigger_word,
    zip_path_for,
)

router = APIRouter(prefix="/datasets", tags=["datasets"])


class AttachShotRequest(BaseModel):
    shotId: str
    generationId: str | None = None
    imageUrl: str | None = None  # data url or http url of selected artifact
    caption: str | None = None
    approved: bool = True


def _serialize(doc: dict[str, Any]) -> dict[str, Any]:
    if not doc:
        return doc
    out = dict(doc)
    out["id"] = str(out.pop("_id"))
    return out


def _character_input_from_doc(char_doc: dict[str, Any]) -> CharacterInput:
    return CharacterInput.model_validate(char_doc["input"])


@router.post("/by-character/{character_id}")
async def ensure_dataset_for_character(character_id: str) -> dict[str, Any]:
    """Return the most recent dataset for this character, creating an empty
    building-state record only if none exists."""
    db = get_db()
    if db is None:
        raise HTTPException(status_code=503, detail="MongoDB not configured")
    char = await db.characters.find_one({"_id": ObjectId(character_id)})
    if not char:
        raise HTTPException(status_code=404, detail="Character not found")

    # Prefer the most recently updated dataset for this character regardless of
    # status — otherwise a previously trained dataset would get shadowed by a
    # brand-new empty "building" doc on every page load.
    existing = await db.datasets.find_one(
        {"characterId": character_id},
        sort=[("updatedAt", -1)],
    )
    if existing:
        return _serialize(existing)

    char_input = _character_input_from_doc(char)
    char_dir, dataset_folder = dataset_paths(char_input)
    ensure_dataset_dirs(char_input)

    doc = {
        "characterId": character_id,
        "triggerWord": sanitize_trigger_word(char_input.triggerWord),
        "loraKind": char_input.loraKind,
        "folderPath": str(dataset_folder),
        "zipPath": None,
        "zipParts": [],
        "zipSizeBytes": None,
        "shots": [],
        "status": "building",
        "createdAt": now_utc(),
        "updatedAt": now_utc(),
    }
    res = await db.datasets.insert_one(doc)
    doc["_id"] = res.inserted_id
    return _serialize(doc)


@router.get("/{dataset_id}")
async def get_dataset(dataset_id: str) -> dict[str, Any]:
    db = get_db()
    if db is None:
        raise HTTPException(status_code=503)
    doc = await db.datasets.find_one({"_id": ObjectId(dataset_id)})
    if not doc:
        raise HTTPException(404, "Dataset not found")
    return _serialize(doc)


@router.post("/{dataset_id}/shots")
async def attach_shot(dataset_id: str, payload: AttachShotRequest) -> dict[str, Any]:
    db = get_db()
    if db is None:
        raise HTTPException(503)
    doc = await db.datasets.find_one({"_id": ObjectId(dataset_id)})
    if not doc:
        raise HTTPException(404, "Dataset not found")
    char = await db.characters.find_one({"_id": ObjectId(doc["characterId"])})
    if not char:
        raise HTTPException(404, "Character not found")

    plan = char["datasetPlan"]
    blueprint = next((s for s in plan["shots"] if s["id"] == payload.shotId), None)
    if not blueprint:
        raise HTTPException(400, f"Unknown shot id {payload.shotId}")

    image_path = None
    if payload.imageUrl:
        image_path = _write_shot_image(
            Path(doc["folderPath"]),
            doc["triggerWord"],
            payload.shotId,
            payload.imageUrl,
        )
    caption = payload.caption or _default_caption(doc["triggerWord"], blueprint)
    if image_path:
        txt_path = image_path.with_suffix(".txt")
        txt_path.write_text(caption, encoding="utf-8")

    shot_entry = {
        "id": payload.shotId,
        "label": blueprint["label"],
        "category": blueprint["category"],
        "prompt": blueprint.get("enhancedPrompt") or blueprint["basePrompt"],
        "imagePath": str(image_path) if image_path else None,
        "imageUrl": payload.imageUrl if not image_path else None,
        "caption": caption,
        "approved": payload.approved,
        "generationId": payload.generationId,
    }

    existing_shots = [s for s in doc.get("shots", []) if s["id"] != payload.shotId]
    existing_shots.append(shot_entry)

    await db.datasets.update_one(
        {"_id": doc["_id"]},
        {"$set": {"shots": existing_shots, "updatedAt": now_utc()}},
    )
    updated = await db.datasets.find_one({"_id": doc["_id"]})
    return _serialize(updated or {})


@router.post("/{dataset_id}/package")
async def package(dataset_id: str) -> dict[str, Any]:
    db = get_db()
    if db is None:
        raise HTTPException(503)
    doc = await db.datasets.find_one({"_id": ObjectId(dataset_id)})
    if not doc:
        raise HTTPException(404, "Dataset not found")
    if not any(s.get("approved") for s in doc.get("shots", [])):
        raise HTTPException(400, "No approved shots to package.")

    char = await db.characters.find_one({"_id": ObjectId(doc["characterId"])})
    if not char:
        raise HTTPException(404, "Character not found")
    char_input = _character_input_from_doc(char)

    await db.datasets.update_one(
        {"_id": doc["_id"]},
        {"$set": {"status": "packaging", "updatedAt": now_utc()}},
    )

    folder = Path(doc["folderPath"])
    zip_out = zip_path_for(char_input)
    result = package_dataset(folder, zip_out)

    await db.datasets.update_one(
        {"_id": doc["_id"]},
        {
            "$set": {
                "status": "ready",
                "zipPath": str(result.zip_path),
                "zipParts": [str(p) for p in result.parts],
                "zipSizeBytes": result.total_bytes,
                "updatedAt": now_utc(),
            }
        },
    )
    updated = await db.datasets.find_one({"_id": doc["_id"]})
    return _serialize(updated or {})


@router.get("/{dataset_id}/archive")
async def download_archive(dataset_id: str):
    db = get_db()
    if db is None:
        raise HTTPException(503)
    doc = await db.datasets.find_one({"_id": ObjectId(dataset_id)})
    if not doc or not doc.get("zipPath"):
        raise HTTPException(404, "Archive not ready")
    path = Path(doc["zipPath"])
    if not path.exists():
        raise HTTPException(404, "Archive file missing on disk")
    return FileResponse(path, filename=path.name, media_type="application/zip")


def _write_shot_image(folder: Path, trigger: str, shot_id: str, image_url: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    fname_base = f"{trigger}_{shot_id}"
    if image_url.startswith("data:"):
        header, b64 = image_url.split(",", 1)
        mime = header[5:].split(";")[0]
        ext = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}.get(
            mime, ".png"
        )
        path = folder / f"{fname_base}{ext}"
        path.write_bytes(base64.b64decode(b64))
        return path
    # http url: fetch synchronously
    import httpx

    with httpx.Client(timeout=120) as client:
        resp = client.get(image_url)
        resp.raise_for_status()
        mime = resp.headers.get("content-type", "image/png").split(";")[0]
        ext = {
            "image/png": ".png",
            "image/jpeg": ".jpg",
            "image/webp": ".webp",
            "video/mp4": ".mp4",
        }.get(mime, ".png")
        path = folder / f"{fname_base}{ext}"
        path.write_bytes(resp.content)
    return path


def _default_caption(trigger: str, blueprint: dict) -> str:
    return f"{trigger}, {blueprint['framing']}, {blueprint['intent']}"
