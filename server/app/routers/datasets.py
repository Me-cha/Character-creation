from __future__ import annotations

import base64
import mimetypes
import re
import shutil
import tempfile
from pathlib import Path
from typing import Any

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, HTTPException
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import BaseModel

from ..db.mongo import get_db
from ..models.character import CharacterInput
from ..models.common import now_utc
from ..services.dataset_assets import (
    _IMAGE_EXTS,
    character_sheet_url_for_folder,
    dataset_asset_url as _dataset_asset_url,
)
from ..services.dataset_archiver import package_dataset
from ..services.dataset_builder import (
    dataset_paths,
    ensure_dataset_dirs,
    sanitize_trigger_word,
    zip_path_for,
)
from ..services.storage import s3_enabled, upload_bytes, upload_local_media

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
    out["characterSheetUrl"] = out.get(
        "characterSheetUrl"
    ) or character_sheet_url_for_folder(folder)
    return out


def _character_input_from_doc(char_doc: dict[str, Any]) -> CharacterInput:
    return CharacterInput.model_validate(char_doc["input"])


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
    folder_value = doc.get("folderPath")
    if s3_enabled() and not folder_value:
        return doc
    folder = Path(folder_value or "")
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
        if s3_enabled():
            try:
                uploaded = await upload_local_media(zip_candidate, source="datasets")
                if uploaded:
                    updates["zipUrl"] = uploaded.url
                    updates["zipS3Key"] = uploaded.key
            except Exception:
                pass
        if doc.get("status") == "building":
            updates["status"] = "ready"

    sheet_url = character_sheet_url_for_folder(folder)
    if sheet_url and doc.get("characterSheetUrl") != sheet_url:
        updates["characterSheetUrl"] = sheet_url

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
    if not s3_enabled():
        ensure_dataset_dirs(char_input)

    doc = {
        "characterId": character_id,
        "triggerWord": sanitize_trigger_word(char_input.triggerWord),
        "loraKind": char_input.loraKind,
        "zipParts": [],
        "zipSizeBytes": None,
        "shots": [],
        "status": "building",
        "createdAt": now_utc(),
        "updatedAt": now_utc(),
    }
    if not s3_enabled():
        doc["folderPath"] = str(dataset_folder)
        doc["zipPath"] = None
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
    image_url = payload.imageUrl
    image_s3_key = None
    if payload.imageUrl and s3_enabled():
        body, content_type, ext = _read_media(payload.imageUrl)
        uploaded = await upload_bytes(
            body,
            key=f"media/datasets/{doc['triggerWord']}/shots/{doc['triggerWord']}_{payload.shotId}{ext}",
            content_type=content_type,
        )
        image_url = uploaded.url
        image_s3_key = uploaded.key
    elif payload.imageUrl:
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

    if image_path and s3_enabled():
        uploaded = await upload_local_media(image_path, source="datasets")
        if uploaded:
            image_url = uploaded.url
            image_s3_key = uploaded.key
        caption_path = image_path.with_suffix(".txt")
        if caption_path.is_file():
            await upload_local_media(caption_path, source="datasets")

    shot_entry = {
        "id": payload.shotId,
        "label": blueprint["label"],
        "category": blueprint["category"],
        "prompt": blueprint.get("enhancedPrompt") or blueprint["basePrompt"],
        "imageUrl": image_url,
        "caption": caption,
        "approved": payload.approved,
        "generationId": payload.generationId,
    }
    if image_path and not s3_enabled():
        shot_entry["imagePath"] = str(image_path)
    if image_s3_key:
        shot_entry["imageS3Key"] = image_s3_key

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

    if s3_enabled() and doc.get("zipUrl"):
        await db.datasets.update_one(
            {"_id": doc["_id"]},
            {"$set": {"status": "ready", "updatedAt": now_utc()}},
        )
        updated = await db.datasets.find_one({"_id": doc["_id"]})
        return _serialize(updated or {})

    temp_package_root = None
    if s3_enabled():
        result, temp_package_root = _package_s3_dataset(doc)
    else:
        folder = Path(doc["folderPath"])
        zip_out = zip_path_for(char_input)
        result = package_dataset(folder, zip_out)

    zip_url = None
    zip_s3_key = None
    zip_parts: list[str] = [str(p) for p in result.parts]
    zip_part_urls: list[dict[str, Any]] = []
    if s3_enabled():
        uploaded = await upload_bytes(
            result.zip_path.read_bytes(),
            key=f"media/datasets/{doc['triggerWord']}/zip/{doc['triggerWord']}_dataset.zip",
            content_type="application/zip",
        )
        if uploaded:
            zip_url = uploaded.url
            zip_s3_key = uploaded.key
        for index, part in enumerate(result.parts, start=1):
            uploaded_part = await upload_bytes(
                part.read_bytes(),
                key=(
                    f"media/datasets/{doc['triggerWord']}/zip/"
                    f"{doc['triggerWord']}_dataset.zip.{index:03d}"
                ),
                content_type="application/octet-stream",
            )
            if uploaded_part:
                zip_part_urls.append(
                    {
                        "path": str(part),
                        "url": uploaded_part.url,
                        "s3Key": uploaded_part.key,
                        "bytes": uploaded_part.bytes,
                    }
                )

    await db.datasets.update_one(
        {"_id": doc["_id"]},
        {
            "$set": {
                "status": "ready",
                "zipParts": zip_parts,
                "zipSizeBytes": result.total_bytes,
                "zipUrl": zip_url or doc.get("zipUrl"),
                "zipS3Key": zip_s3_key or doc.get("zipS3Key"),
                "zipPartUrls": zip_part_urls or doc.get("zipPartUrls", []),
                "updatedAt": now_utc(),
            }
        },
    )
    if not s3_enabled():
        await db.datasets.update_one(
            {"_id": doc["_id"]}, {"$set": {"zipPath": str(result.zip_path)}}
        )
    if temp_package_root:
        shutil.rmtree(temp_package_root, ignore_errors=True)
    updated = await db.datasets.find_one({"_id": doc["_id"]})
    return _serialize(updated or {})


@router.get("/{dataset_id}/archive")
async def download_archive(dataset_id: str):
    db = get_db()
    if db is None:
        raise HTTPException(503)
    doc = await db.datasets.find_one({"_id": ObjectId(dataset_id)})
    if not doc or not (doc.get("zipUrl") or doc.get("zipPath")):
        raise HTTPException(404, "Archive not ready")
    if doc.get("zipUrl"):
        return RedirectResponse(str(doc["zipUrl"]))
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


def _read_media(image_url: str) -> tuple[bytes, str, str]:
    if image_url.startswith("data:"):
        header, b64 = image_url.split(",", 1)
        mime = header[5:].split(";")[0] or "image/png"
        ext = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}.get(
            mime, mimetypes.guess_extension(mime) or ".bin"
        )
        return base64.b64decode(b64), mime, ext
    import httpx

    with httpx.Client(timeout=120) as client:
        resp = client.get(image_url)
        resp.raise_for_status()
        mime = resp.headers.get("content-type", "application/octet-stream").split(";")[
            0
        ]
        ext = mimetypes.guess_extension(mime) or Path(image_url).suffix or ".bin"
        return resp.content, mime, ext


def _package_s3_dataset(doc: dict[str, Any]):
    root = Path(tempfile.mkdtemp(prefix="dataset-package-"))
    dataset_folder = root / f"{doc['triggerWord']}_dataset"
    dataset_folder.mkdir(parents=True, exist_ok=True)
    for shot in doc.get("shots", []):
        if not shot.get("approved") or not shot.get("imageUrl"):
            continue
        body, _mime, ext = _read_media(str(shot["imageUrl"]))
        stem = f"{doc['triggerWord']}_{shot['id']}"
        image_path = dataset_folder / f"{stem}{ext}"
        image_path.write_bytes(body)
        caption = shot.get("caption") or _default_caption(doc["triggerWord"], shot)
        image_path.with_suffix(".txt").write_text(str(caption), encoding="utf-8")
    zip_out = root / f"{doc['triggerWord']}_dataset.zip"
    return package_dataset(dataset_folder, zip_out), root


def _default_caption(trigger: str, blueprint: dict) -> str:
    return f"{trigger}, {blueprint['framing']}, {blueprint['intent']}"
