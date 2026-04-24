"""Seed local Mongo from the on-disk workspace.

Run once (or repeatedly — it is idempotent) to:

  1. Import the Myra character + dataset + LoRA training records from
     `datasets/Myra/` (after you copied them over from `_temp/Myra/`).
  2. Backfill the `generations` collection from every `output/<stamp>/`
     folder so existing renders show up under History.

Usage:
    cd server
    .venv/bin/python -m scripts.seed_local
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

# Allow running as a script: `python server/scripts/seed_local.py`
import sys

_SERVER_DIR = Path(__file__).resolve().parents[1]
if str(_SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(_SERVER_DIR))

from app.config import get_settings  # noqa: E402
from app.db.mongo import connect, disconnect, get_db  # noqa: E402
from app.models.common import now_utc  # noqa: E402
from app.services.dataset_builder import (  # noqa: E402
    build_dataset_plan,
    build_training_plan,
    sanitize_folder_name,
    sanitize_trigger_word,
)
from app.models.character import CharacterInput  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
log = logging.getLogger("seed_local")


# ---------- Myra character + dataset + LoRA seed ----------

MYRA_CHARACTER = CharacterInput(
    name="Myra",
    triggerWord="Myra",
    concept=(
        "22-year-old Indian woman, warm intimate glam archetype inspired by "
        "Deepika Padukone × Kriti Sanon × Triptii Dimri × Kiara Advani. "
        "Sensual, dreamy, effortlessly magnetic."
    ),
    visualStyle=(
        "Soft round-to-oval face with high cheekbones and youthful softness. "
        "Warm deep brown doe eyes with heavy lids and a languid dreamy gaze. "
        "Naturally pouty berry-nude lips with a faint half-smile. Warm "
        "medium golden-brown dewy glass skin with faint freckles across the "
        "nose bridge. Very long dark espresso-brown wavy hair to mid-back, "
        "side-parted with curtain bangs. Petite-to-medium lean build, ~5'5\". "
        "Photorealistic, shot on Sony A7R V 85mm f/1.4, golden hour studio "
        "warmth, natural skin texture."
    ),
    referenceImageCount=34,
    targetAspectRatio="3:4",
    mustInclude=[
        "warm golden-brown skin",
        "doe eyes",
        "curtain bangs",
        "pouty lips",
    ],
    avoid=[
        "pale porcelain skin",
        "blue eyes",
        "blonde hair",
        "plastic skin",
        "cartoon",
        "3d render",
    ],
    preferredBaseModel="fal-ai/flux-lora-fast-training",
    loraKind="image",
    notes=(
        "Trained twice on fal-ai/flux-lora-fast-training. Use trigger word "
        "'Myra' in captions and prompts."
    ),
)

def _parse_caption(text: str) -> tuple[str, str]:
    """Return (label, prompt) from a markdown-style caption file."""
    label = ""
    prompt = text.strip()
    lines = text.splitlines()
    for line in lines:
        if line.startswith("# "):
            label = line[2:].strip()
            break
    # Prompt body is whatever comes after a `## Prompt` heading, else the body.
    m = re.search(r"^##\s+Prompt\s*$", text, flags=re.MULTILINE)
    if m:
        prompt = text[m.end() :].strip()
    return label, prompt


def _slug(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return cleaned or "shot"


def _dataset_asset_url(path: Path | None, datasets_root: Path) -> str | None:
    if path is None:
        return None
    try:
        rel = path.resolve().relative_to(datasets_root.resolve())
    except Exception:
        return None
    return f"/api/files/datasets/{quote(rel.as_posix())}"


def _workspace_rel(path: Path, workspace_root: Path) -> str:
    try:
        return path.resolve().relative_to(workspace_root.resolve()).as_posix()
    except Exception:
        return str(path)


def _read_link(path: Path) -> str | None:
    if not path.exists() or not path.is_file():
        return None
    text = path.read_text(encoding="utf-8").strip()
    return text or None


def _scan_dataset_shots(folder: Path, datasets_root: Path) -> list[dict[str, Any]]:
    shots: list[dict[str, Any]] = []
    if not folder.exists():
        return shots
    images = sorted(
        p
        for p in folder.iterdir()
        if p.is_file() and p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}
    )
    for img in images:
        stem = img.stem
        caption_path = folder / f"{stem}.txt"
        caption_text = (
            caption_path.read_text(encoding="utf-8") if caption_path.exists() else ""
        )
        label, prompt = _parse_caption(caption_text)
        if not label:
            label = stem.replace("_", " ").title()
        shots.append(
            {
                "id": _slug(stem),
                "label": label,
                "category": (
                    stem.split("_", 1)[1].rsplit("_", 1)[0] if "_" in stem else "shot"
                ),
                "prompt": prompt or label,
                "imagePath": str(img),
                "imageUrl": _dataset_asset_url(img, datasets_root),
                "caption": caption_text or None,
                "approved": True,
                "generationId": None,
            }
        )
    return shots


def _scan_lora_runs(
    lora_root: Path,
    *,
    datasets_root: Path,
    workspace_root: Path,
) -> list[dict[str, str | None]]:
    runs: list[dict[str, str | None]] = []
    if not lora_root.exists():
        return runs
    for run_dir in sorted(p for p in lora_root.iterdir() if p.is_dir()):
        config_path = next(
            (p for p in sorted((run_dir / "config").glob("*.json")) if p.is_file()),
            None,
        )
        weights_path = next(
            (
                p
                for p in sorted((run_dir / "diffuser").glob("*.safetensors"))
                if p.is_file()
            ),
            None,
        )
        config_source_url = _read_link(run_dir / "config" / "link")
        result_source_url = _read_link(run_dir / "diffuser" / "link")
        result_url = _dataset_asset_url(weights_path, datasets_root) or result_source_url
        if not result_url:
            log.warning("Skipping LoRA run without weights: %s", run_dir)
            continue
        runs.append(
            {
                "label": run_dir.name,
                "folder_path": str(run_dir),
                "folder_rel_path": _workspace_rel(run_dir, workspace_root),
                "config_path": str(config_path) if config_path else None,
                "config_url": _dataset_asset_url(config_path, datasets_root)
                or config_source_url,
                "config_source_url": config_source_url,
                "result_path": str(weights_path) if weights_path else None,
                "result_url": result_url,
                "result_source_url": result_source_url,
            }
        )
    return runs


async def _seed_myra() -> None:
    db = get_db()
    if db is None:
        raise RuntimeError("MongoDB is required. Set MONGODB_URI in .env.")

    settings = get_settings()
    char_dir = settings.datasets_dir / sanitize_folder_name(MYRA_CHARACTER.name)
    dataset_folder = (
        char_dir
        / "Dataset"
        / f"{sanitize_trigger_word(MYRA_CHARACTER.triggerWord)}_dataset"
    )
    lora_folder = char_dir / "Lora"
    zip_path = (
        char_dir
        / "Dataset"
        / f"{sanitize_trigger_word(MYRA_CHARACTER.triggerWord)}_dataset.zip"
    )

    if not dataset_folder.exists():
        log.warning(
            "Dataset folder %s missing — copy `_temp/Myra` to `datasets/Myra` first.",
            dataset_folder,
        )

    plan = build_dataset_plan(MYRA_CHARACTER)
    training = build_training_plan(MYRA_CHARACTER)

    # 1) Character upsert (unique sparse index on triggerWord).
    char_doc = {
        "input": MYRA_CHARACTER.model_dump(),
        "datasetPlan": plan.model_dump(),
        "trainingPlan": training.model_dump(),
        "characterDir": str(char_dir),
        "datasetDir": str(dataset_folder),
        "updatedAt": now_utc(),
    }
    existing = await db.characters.find_one({"input.name": MYRA_CHARACTER.name})
    if existing:
        await db.characters.update_one({"_id": existing["_id"]}, {"$set": char_doc})
        char_id = existing["_id"]
        log.info("Updated character Myra (%s)", char_id)
    else:
        char_doc["createdAt"] = now_utc()
        res = await db.characters.insert_one(char_doc)
        char_id = res.inserted_id
        log.info("Inserted character Myra (%s)", char_id)

    # 2) Dataset upsert (one record, status=trained, with curated shots).
    shots = _scan_dataset_shots(dataset_folder, settings.datasets_dir)
    zip_size = zip_path.stat().st_size if zip_path.exists() else None
    dataset_doc = {
        "characterId": str(char_id),
        "triggerWord": sanitize_trigger_word(MYRA_CHARACTER.triggerWord),
        "loraKind": "image",
        "folderPath": str(dataset_folder),
        "zipPath": str(zip_path) if zip_path.exists() else None,
        "zipParts": [],
        "zipSizeBytes": zip_size,
        "shots": shots,
        "status": "trained",
        "updatedAt": now_utc(),
    }
    existing_ds = await db.datasets.find_one({"characterId": str(char_id)})
    if existing_ds:
        await db.datasets.update_one({"_id": existing_ds["_id"]}, {"$set": dataset_doc})
        dataset_id = existing_ds["_id"]
        log.info("Updated dataset for Myra (%s) with %d shots", dataset_id, len(shots))
    else:
        dataset_doc["createdAt"] = now_utc()
        res = await db.datasets.insert_one(dataset_doc)
        dataset_id = res.inserted_id
        log.info("Inserted dataset for Myra (%s) with %d shots", dataset_id, len(shots))

    # 3) LoRA jobs upsert — one per training output.
    lora_runs = _scan_lora_runs(
        lora_folder,
        datasets_root=settings.datasets_dir,
        workspace_root=settings.workspace_root,
    )
    for run in lora_runs:
        result_url = run["result_url"]
        job_doc = {
            "datasetId": str(dataset_id),
            "characterId": str(char_id),
            "kind": "image",
            "provider": "fal",
            "trainingEndpoint": "fal-ai/flux-lora-fast-training",
            "falRequestId": None,
            "status": "succeeded",
            "progress": 1.0,
            "resultUrl": result_url,
            "resultMeta": {
                "label": run["label"],
                "local_folder_path": run["folder_path"],
                "diffusers_lora_file": {
                    "url": result_url,
                    "path": run["result_path"],
                    "source_url": run["result_source_url"],
                },
                "config_file": {
                    "url": run["config_url"],
                    "path": run["config_path"],
                    "source_url": run["config_source_url"],
                },
            },
            "logs": [f"imported from {run['folder_rel_path']}"],
            "errorMessage": None,
            "completedAt": now_utc(),
            "updatedAt": now_utc(),
        }
        existing_job = await db.lora_jobs.find_one(
            {"characterId": str(char_id), "resultMeta.label": run["label"]}
        )
        if not existing_job and run["result_source_url"]:
            existing_job = await db.lora_jobs.find_one(
                {"resultUrl": run["result_source_url"]}
            )
        if not existing_job and result_url:
            existing_job = await db.lora_jobs.find_one({"resultUrl": result_url})
        if existing_job:
            await db.lora_jobs.update_one(
                {"_id": existing_job["_id"]}, {"$set": job_doc}
            )
            log.info("Updated LoRA job %s (%s)", run["label"], existing_job["_id"])
        else:
            job_doc["createdAt"] = now_utc()
            res = await db.lora_jobs.insert_one(job_doc)
            log.info("Inserted LoRA job %s (%s)", run["label"], res.inserted_id)


# ---------- output/ folder → generations backfill ----------


_MEDIA_KIND_BY_EXT = {
    ".png": "image",
    ".jpg": "image",
    ".jpeg": "image",
    ".webp": "image",
    ".gif": "image",
    ".mp4": "video",
    ".mov": "video",
    ".webm": "video",
    ".mp3": "audio",
    ".wav": "audio",
    ".flac": "audio",
    ".opus": "audio",
    ".aac": "audio",
}

_MIME_BY_EXT = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".opus": "audio/opus",
    ".aac": "audio/aac",
}


def _service_from(payload: dict[str, Any], artifacts: list[dict[str, Any]]) -> str:
    kinds = {a["kind"] for a in artifacts}
    if "video" in kinds:
        return "video"
    if "audio" in kinds:
        return "audio"
    gtype = payload.get("generationType") or ""
    if gtype.endswith("-video"):
        return "video"
    if gtype.endswith("-speech"):
        return "speech"
    if gtype.endswith("-audio"):
        return "audio"
    return "image"


def _parse_stamp_to_dt(stamp: str) -> datetime:
    # Folder format: 2026-04-10_05-29-33-205
    try:
        return datetime.strptime(stamp, "%Y-%m-%d_%H-%M-%S-%f").replace(
            tzinfo=timezone.utc
        )
    except Exception:
        return datetime.now(timezone.utc)


async def _backfill_history() -> int:
    db = get_db()
    if db is None:
        raise RuntimeError("MongoDB is required.")

    settings = get_settings()
    output_root = settings.output_dir
    if not output_root.exists():
        log.warning("Output dir missing: %s", output_root)
        return 0

    inserted = 0
    skipped = 0
    for stamp_dir in sorted(p for p in output_root.iterdir() if p.is_dir()):
        stamp = stamp_dir.name
        payload_file = stamp_dir / "payload.json"
        if not payload_file.exists():
            continue
        try:
            payload = json.loads(payload_file.read_text(encoding="utf-8"))
        except Exception as exc:  # noqa: BLE001
            log.warning("Skipping %s: bad payload.json (%s)", stamp, exc)
            continue

        # Collect media siblings
        media_files = sorted(
            p
            for p in stamp_dir.iterdir()
            if p.is_file()
            and p.name != "payload.json"
            and p.suffix.lower() in _MEDIA_KIND_BY_EXT
        )
        artifacts = []
        for f in media_files:
            ext = f.suffix.lower()
            artifacts.append(
                {
                    "kind": _MEDIA_KIND_BY_EXT[ext],
                    "url": f"/api/files/output/{stamp}/{f.name}",
                    "mimeType": _MIME_BY_EXT.get(ext),
                    "thumbnailUrl": None,
                    "localPath": str(f),
                }
            )
        if not artifacts:
            continue

        # Dedupe by stamp
        existing = await db.generations.find_one({"legacyOutputStamp": stamp})
        if existing:
            skipped += 1
            continue

        service = _service_from(payload, artifacts)
        provider_id = payload.get("provider") or "unknown"
        doc = {
            "service": service,
            "providerId": provider_id,
            "providerLabel": payload.get("providerLabel") or provider_id,
            "modelId": payload.get("model") or "",
            "modelLabel": payload.get("modelLabel") or payload.get("model") or "",
            "generationType": payload.get("generationType")
            or ("text-to-video" if service == "video" else "text-to-image"),
            "prompt": payload.get("prompt") or "",
            "negativePrompt": payload.get("negativePrompt"),
            "parameters": payload.get("parameters") or {},
            "referenceImages": [],
            "artifacts": artifacts,
            "status": "succeeded",
            "durationMs": int(payload.get("durationMs") or 0),
            "characterId": payload.get("characterId"),
            "shotId": payload.get("shotId"),
            "outputDir": str(stamp_dir),
            "costUsd": payload.get("costUsd"),
            "costInr": payload.get("costInr"),
            "inrRate": payload.get("inrRate"),
            "pricedBy": payload.get("pricedBy"),
            "legacyOutputStamp": stamp,
            "createdAt": _parse_stamp_to_dt(stamp),
        }
        await db.generations.insert_one(doc)
        inserted += 1

    log.info("History backfill: inserted=%d, skipped(existing)=%d", inserted, skipped)
    return inserted


async def main() -> None:
    db = await connect()
    if db is None:
        raise SystemExit("Set MONGODB_URI in .env to seed local data.")
    try:
        await _seed_myra()
        await _backfill_history()
    finally:
        await disconnect()


if __name__ == "__main__":
    asyncio.run(main())
