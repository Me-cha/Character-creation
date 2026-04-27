"""Remove repo-local storage references from Mongo documents.

Run after media has been migrated to S3:

    cd server
    python3 -m scripts.scrub_local_storage_refs --dry-run
    python3 -m scripts.scrub_local_storage_refs --apply

The scrubber removes local path fields, uploads valid inline data URLs to S3,
and drops stripped data URL placeholders that cannot be reconstructed.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import copy
import logging
import mimetypes
import re
import sys
from pathlib import Path
from typing import Any

_SERVER_DIR = Path(__file__).resolve().parents[1]
if str(_SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(_SERVER_DIR))

from app.config import get_settings  # noqa: E402
from app.db.mongo import connect, disconnect, get_db  # noqa: E402
from app.models.common import now_utc  # noqa: E402
from app.services.storage import s3_enabled, upload_bytes  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
log = logging.getLogger("scrub_local_storage_refs")


COLLECTIONS = [
    "generations",
    "datasets",
    "characters",
    "lora_jobs",
    "post_creator_chat_sessions",
    "post_runs",
    "post_packages",
    "post_run_events",
    "post_artifacts",
    "post_references",
]

LOCAL_PATH_FIELDS = {
    "localPath",
    "outputDir",
    "folderPath",
    "zipPath",
    "imagePath",
    "characterDir",
    "datasetDir",
    "local_folder_path",
    "result_path",
    "config_path",
}

URL_FIELDS = {
    "url",
    "thumbnailUrl",
    "imageUrl",
    "characterSheetUrl",
    "zipUrl",
    "resultUrl",
    "source_url",
    "config_url",
}


def _safe_key_part(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "-", value).strip("-._")
    return cleaned[:96] or "value"


def _parse_data_url(value: str) -> tuple[bytes, str, str] | None:
    if not value.startswith("data:") or "," not in value or "<stripped>" in value:
        return None
    header, body = value.split(",", 1)
    mime = header[5:].split(";")[0] or "application/octet-stream"
    try:
        payload = base64.b64decode(body)
    except Exception:
        return None
    ext = mimetypes.guess_extension(mime) or ".bin"
    return payload, mime, ext


async def _scrub_value(
    value: Any,
    *,
    collection: str,
    doc_id: str,
    path: str,
    apply: bool,
    stats: dict[str, int],
) -> Any:
    if isinstance(value, list):
        cleaned = []
        for index, item in enumerate(value):
            next_value = await _scrub_value(
                item,
                collection=collection,
                doc_id=doc_id,
                path=f"{path}[{index}]",
                apply=apply,
                stats=stats,
            )
            if next_value is not _DROP:
                cleaned.append(next_value)
        return cleaned

    if isinstance(value, dict):
        cleaned: dict[str, Any] = {}
        for key, item in value.items():
            if key in LOCAL_PATH_FIELDS:
                stats["removed_path_fields"] += 1
                continue
            if key == "path" and isinstance(item, str) and _is_repo_local_path(item):
                stats["removed_path_fields"] += 1
                continue
            next_value = await _scrub_value(
                item,
                collection=collection,
                doc_id=doc_id,
                path=f"{path}.{key}" if path else key,
                apply=apply,
                stats=stats,
            )
            if next_value is not _DROP:
                cleaned[key] = next_value
        return cleaned

    if isinstance(value, str) and value.startswith("data:"):
        parsed = _parse_data_url(value)
        if parsed is None:
            stats["dropped_data_placeholders"] += 1
            return _DROP
        body, mime, ext = parsed
        key = (
            f"media/scrubbed/{collection}/{doc_id}/"
            f"{_safe_key_part(path or 'data')}{ext}"
        )
        stats["uploaded_data_urls"] += 1
        if not apply:
            return f"s3://pending/{key}"
        uploaded = await upload_bytes(body, key=key, content_type=mime)
        return uploaded.url

    return value


class _Drop:
    pass


_DROP = _Drop()


def _is_repo_local_path(value: str) -> bool:
    settings = get_settings()
    return value.startswith(str(settings.workspace_root)) or value.startswith(
        ("/api/files/output/", "/api/files/datasets/")
    )


def _top_level_updates(
    original: dict[str, Any], scrubbed: dict[str, Any]
) -> tuple[dict[str, Any], list[str]]:
    set_fields: dict[str, Any] = {}
    unset_fields: list[str] = []
    keys = set(original) | set(scrubbed)
    for key in keys:
        if key == "_id":
            continue
        if key not in scrubbed:
            unset_fields.append(key)
        elif original.get(key) != scrubbed.get(key):
            set_fields[key] = scrubbed[key]
    if set_fields or unset_fields:
        set_fields["updatedAt"] = now_utc()
    return set_fields, unset_fields


async def _scrub_collection(collection_name: str, *, apply: bool) -> dict[str, int]:
    db = get_db()
    if db is None:
        raise RuntimeError("MongoDB is required. Set MONGODB_URI in .env.")
    stats = {
        "docs_changed": 0,
        "removed_path_fields": 0,
        "uploaded_data_urls": 0,
        "dropped_data_placeholders": 0,
    }
    collection = db[collection_name]
    async for doc in collection.find({}):
        original = copy.deepcopy(doc)
        scrubbed = await _scrub_value(
            doc,
            collection=collection_name,
            doc_id=str(doc.get("_id")),
            path="",
            apply=apply,
            stats=stats,
        )
        if not isinstance(scrubbed, dict):
            continue
        set_fields, unset_fields = _top_level_updates(original, scrubbed)
        if not set_fields and not unset_fields:
            continue
        stats["docs_changed"] += 1
        if apply:
            update: dict[str, Any] = {}
            if set_fields:
                update["$set"] = set_fields
            if unset_fields:
                update["$unset"] = {field: "" for field in unset_fields}
            await collection.update_one({"_id": doc["_id"]}, update)
    return stats


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    apply_changes = bool(args.apply and not args.dry_run)
    if not s3_enabled():
        raise SystemExit("Set STORAGE_BACKEND=s3 and AWS_S3_BUCKET before scrubbing.")
    db = await connect()
    if db is None:
        raise SystemExit("Set MONGODB_URI in .env before scrubbing.")
    try:
        mode = "APPLY" if apply_changes else "DRY RUN"
        for collection in COLLECTIONS:
            stats = await _scrub_collection(collection, apply=apply_changes)
            if any(stats.values()):
                log.info("%s %s %s", mode, collection, stats)
    finally:
        await disconnect()


if __name__ == "__main__":
    asyncio.run(main())
