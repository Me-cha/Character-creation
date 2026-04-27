"""fal LoRA training driver: upload zip, submit training, poll status."""
from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import Any

from bson import ObjectId

from ..clients.fal import fal_result, fal_status, fal_submit, fal_upload_file
from ..config import get_settings
from ..db.mongo import get_db
from ..models.common import now_utc

logger = logging.getLogger(__name__)


DEFAULT_ENDPOINTS = {
    "image": "fal-ai/flux-lora-fast-training",
    "video": "fal-ai/wan-lora-training",
}


async def start_training(job_id: str) -> None:
    db = get_db()
    if db is None:
        raise RuntimeError("MongoDB is required for LoRA training jobs.")
    job = await db.lora_jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise LookupError("Job not found")

    settings = get_settings()
    api_key = settings.provider_api_key("fal")
    if not api_key:
        await _fail(db, job_id, "Missing FAL_KEY.")
        return

    dataset = await db.datasets.find_one({"_id": ObjectId(job["datasetId"])})
    if not dataset or not (dataset.get("zipUrl") or dataset.get("zipPath")):
        await _fail(db, job_id, "Dataset archive missing.")
        return

    endpoint = job.get("trainingEndpoint") or DEFAULT_ENDPOINTS[job["kind"]]
    url = str(dataset.get("zipUrl") or "").strip()
    if url:
        await _set(
            db,
            job_id,
            status="uploading",
            logs=["using hosted dataset archive"],
        )
    else:
        zip_path = Path(dataset["zipPath"])
        if not zip_path.exists():
            await _fail(db, job_id, f"Zip archive missing on disk: {zip_path}")
            return

        zip_bytes = zip_path.stat().st_size
        # fal single-URL upload currently accepts up to ~2 GiB. Hard-stop above that.
        FAL_SINGLE_FILE_LIMIT = int(1.9 * 1024 * 1024 * 1024)
        if zip_bytes > FAL_SINGLE_FILE_LIMIT:
            await _fail(
                db,
                job_id,
                f"Archive is {zip_bytes / 1024 / 1024:.0f} MB which exceeds fal's "
                "single-file upload limit. Split into smaller datasets or upload "
                "the pre-split .NNN parts to an external host and re-run.",
            )
            return

        await _set(
            db,
            job_id,
            status="uploading",
            logs=[f"uploading {zip_path.name} ({zip_bytes / 1024 / 1024:.1f} MB)"],
        )
        try:
            url = await fal_upload_file(str(zip_path), api_key)
        except Exception as exc:  # noqa: BLE001
            await _fail(db, job_id, f"Upload failed: {exc}")
            return

    arguments: dict[str, Any] = {
        "images_data_url": url,
        "trigger_word": dataset["triggerWord"],
    }
    if job["kind"] == "video":
        arguments["videos_data_url"] = url

    try:
        request_id = await fal_submit(endpoint, arguments, api_key)
    except Exception as exc:  # noqa: BLE001
        await _fail(db, job_id, f"Submit failed: {exc}")
        return

    await _set(
        db,
        job_id,
        status="in_progress",
        falRequestId=request_id,
        startedAt=now_utc(),
        logs=[f"submitted to {endpoint} id={request_id}"],
    )

    asyncio.create_task(_poll(job_id, endpoint, request_id, api_key))


async def _poll(job_id: str, endpoint: str, request_id: str, api_key: str) -> None:
    db = get_db()
    if db is None:
        return
    while True:
        await asyncio.sleep(10)
        try:
            status = await fal_status(endpoint, request_id, api_key)
        except Exception as exc:  # noqa: BLE001
            logger.exception("fal status failed")
            await _append_log(db, job_id, f"status error: {exc}")
            continue

        state = (status.get("status") or "").lower()
        logs = status.get("logs") or []
        if logs:
            await _append_logs(db, job_id, [str(l) for l in logs[-5:]])

        if state in {"completed", "ok", "successstatus"} or "completed" in state:
            try:
                result = await fal_result(endpoint, request_id, api_key)
            except Exception as exc:  # noqa: BLE001
                await _fail(db, job_id, f"fetch result failed: {exc}")
                return
            result_url = None
            if isinstance(result, dict):
                diffusers = result.get("diffusers_lora_file") or result.get("lora_file")
                if isinstance(diffusers, dict):
                    result_url = diffusers.get("url")
                elif isinstance(diffusers, str):
                    result_url = diffusers
            await db.lora_jobs.update_one(
                {"_id": ObjectId(job_id)},
                {
                    "$set": {
                        "status": "succeeded",
                        "progress": 1.0,
                        "resultUrl": result_url,
                        "resultMeta": result if isinstance(result, dict) else {"value": result},
                        "completedAt": now_utc(),
                        "updatedAt": now_utc(),
                    }
                },
            )
            return
        if "error" in state or "fail" in state or "cancel" in state:
            await _fail(db, job_id, f"Training ended with state={state}")
            return


async def _set(db, job_id: str, **fields) -> None:
    logs = fields.pop("logs", None)
    update: dict[str, Any] = {"$set": {**fields, "updatedAt": now_utc()}}
    if logs:
        update["$push"] = {"logs": {"$each": logs}}
    await db.lora_jobs.update_one({"_id": ObjectId(job_id)}, update)


async def _append_log(db, job_id: str, line: str) -> None:
    await db.lora_jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$push": {"logs": line}, "$set": {"updatedAt": now_utc()}},
    )


async def _append_logs(db, job_id: str, lines: list[str]) -> None:
    await db.lora_jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$push": {"logs": {"$each": lines}}, "$set": {"updatedAt": now_utc()}},
    )


async def _fail(db, job_id: str, message: str) -> None:
    await db.lora_jobs.update_one(
        {"_id": ObjectId(job_id)},
        {
            "$set": {
                "status": "failed",
                "errorMessage": message,
                "completedAt": now_utc(),
                "updatedAt": now_utc(),
            },
            "$push": {"logs": message},
        },
    )
