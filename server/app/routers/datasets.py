from __future__ import annotations

import base64
import re
from pathlib import Path
from typing import Any
from urllib.parse import quote

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..config import get_settings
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
    folder = Path(out.get("folderPath") or "")
    out["characterSheetUrl"] = _character_sheet_url(folder)
    return out


def _character_input_from_doc(char_doc: dict[str, Any]) -> CharacterInput:
    return CharacterInput.model_validate(char_doc["input"])


_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}


def _parse_caption_file(text: str) -> tuple[str, str]:
    """Pull an optional '# Label' heading and '## Prompt' body out of a caption."""
    label = ""
    prompt = text.strip()
    for line in text.splitlines():
        if line.startswith("# "):
            label = line[2:].strip()
            break
    m = re.search(r"^##\s+Prompt\s*$", text, flags=re.MULTILINE)
    if m:
        prompt = text[m.end() :].strip()
    return label, prompt


def _slug(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return cleaned or "shot"


def _dataset_asset_url(path_value: str | Path | None) -> str | None:
    if not path_value:
        return None
    settings = get_settings()
    datasets_root = settings.datasets_dir.resolve()
    path = Path(path_value)
    if not path.is_absolute():
        path = datasets_root / path
    try:
        rel = path.resolve().relative_to(datasets_root)
    except Exception:
        return None
    return f"/api/files/datasets/{quote(rel.as_posix())}"


def _character_sheet_url(dataset_folder: Path) -> str | None:
    if not dataset_folder:
        return None
    sheet_dir = dataset_folder.parent / "character_sheet"
    if not sheet_dir.exists():
        return None
    preferred = sheet_dir / "CHARACTER_SHEET.png"
    if preferred.exists():
        return _dataset_asset_url(preferred)
    for candidate in sorted(sheet_dir.iterdir()):
        if candidate.is_file() and candidate.suffix.lower() in _IMAGE_EXTS:
            return _dataset_asset_url(candidate)
    return None


def _find_dataset_zip(dataset_folder: Path) -> Path | None:
    if not dataset_folder:
        return None
    char_dir = dataset_folder.parent.parent
    trigger = dataset_folder.name
    candidates = [
        char_dir / "zip" / f"{trigger}.zip",
        dataset_folder.with_suffix(".zip"),
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate
    return None


def _normalize_shots_for_serving(
    shots: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], bool]:
    normalized: list[dict[str, Any]] = []
    changed = False
    for shot in shots:
        item = dict(shot)
        local_url = _dataset_asset_url(item.get("imagePath"))
        current_url = item.get("imageUrl")
        if local_url and (
            not current_url or str(current_url).startswith("/api/files/datasets/")
        ):
            if current_url != local_url:
                item["imageUrl"] = local_url
                changed = True
        normalized.append(item)
    return normalized, changed


def _scan_dataset_shots(folder: Path) -> list[dict[str, Any]]:
    """Discover image+caption pairs inside an on-disk dataset folder."""
    if not folder.exists():
        return []
    images = sorted(
        p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in _IMAGE_EXTS
    )
    shots: list[dict[str, Any]] = []
    for img in images:
        stem = img.stem
        caption_path = folder / f"{stem}.txt"
        caption_text = (
            caption_path.read_text(encoding="utf-8") if caption_path.exists() else ""
        )
        label, prompt = _parse_caption_file(caption_text)
        if not label:
            label = stem.replace("_", " ").title()
        category = stem.split("_", 1)[1].rsplit("_", 1)[0] if "_" in stem else "shot"
        shots.append(
            {
                "id": _slug(stem),
                "label": label,
                "category": category,
                "prompt": prompt or label,
                "imagePath": str(img),
                "imageUrl": _dataset_asset_url(img),
                "caption": caption_text or None,
                "approved": True,
                "generationId": None,
            }
        )
    return shots


async def _backfill_from_disk(db, doc: dict[str, Any]) -> dict[str, Any]:
    """If the dataset record has no shots but the folder on disk does,
    hydrate the record from disk. Also promote status+zipPath when a zip
    already exists alongside the dataset folder."""
    folder = Path(doc.get("folderPath") or "")
    updates: dict[str, Any] = {}

    existing_shots = doc.get("shots") or []
    if existing_shots:
        normalized_shots, changed = _normalize_shots_for_serving(existing_shots)
        if changed:
            updates["shots"] = normalized_shots
    else:
        shots = _scan_dataset_shots(folder)
        if shots:
            updates["shots"] = shots

    zip_candidate = _find_dataset_zip(folder)
    if zip_candidate and (
        not doc.get("zipPath") or str(doc.get("zipPath")) != str(zip_candidate)
    ):
        updates["zipPath"] = str(zip_candidate)
        updates["zipSizeBytes"] = zip_candidate.stat().st_size
        if doc.get("status") == "building":
            updates["status"] = "ready"

    if updates:
        updates["updatedAt"] = now_utc()
        await db.datasets.update_one({"_id": doc["_id"]}, {"$set": updates})
        doc.update(updates)
    return doc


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
        existing = await _backfill_from_disk(db, existing)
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
    doc = await _backfill_from_disk(db, doc)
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
        "imageUrl": _dataset_asset_url(image_path) if image_path else payload.imageUrl,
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
