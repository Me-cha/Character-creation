"""Upload local output/datasets media to S3 and rewrite Mongo URLs.

Usage:
    cd server
    python3 -m scripts.migrate_media_to_s3 --dry-run
    python3 -m scripts.migrate_media_to_s3 --apply

The script is idempotent: files are uploaded to stable S3 keys derived from
their local relative paths, and Mongo documents are only updated when a value
changes. Local files are kept as a cache/fallback.
"""

from __future__ import annotations

import argparse
import asyncio
import copy
import logging
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote

_SERVER_DIR = Path(__file__).resolve().parents[1]
if str(_SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(_SERVER_DIR))

from app.config import get_settings  # noqa: E402
from app.db.mongo import connect, disconnect, get_db  # noqa: E402
from app.models.common import now_utc  # noqa: E402
from app.services.storage import (  # noqa: E402
    ensure_public_bucket,
    media_key_for_path,
    public_url,
    s3_enabled,
    upload_file,
)

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
log = logging.getLogger("migrate_media_to_s3")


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


@dataclass(frozen=True)
class MediaFile:
    source: str
    path: Path
    key: str
    url: str
    api_url: str
    encoded_api_url: str


def _api_prefix(source: str) -> str:
    return "/api/files/output" if source == "output" else "/api/files/datasets"


def _scan_local_media() -> list[MediaFile]:
    settings = get_settings()
    bucket = settings.aws_s3_bucket
    if not bucket:
        raise RuntimeError("AWS_S3_BUCKET is not configured.")

    files: list[MediaFile] = []
    for source, root in (
        ("output", settings.output_dir),
        ("datasets", settings.datasets_dir),
    ):
        root = root.resolve()
        if not root.exists():
            continue
        for path in sorted(p for p in root.rglob("*") if p.is_file()):
            key = media_key_for_path(path, source=source)
            if not key:
                continue
            rel = path.resolve().relative_to(root).as_posix()
            api_url = f"{_api_prefix(source)}/{rel}"
            encoded_api_url = f"{_api_prefix(source)}/{quote(rel)}"
            files.append(
                MediaFile(
                    source=source,
                    path=path,
                    key=key,
                    url=public_url(bucket, key),
                    api_url=api_url,
                    encoded_api_url=encoded_api_url,
                )
            )
    return files


def _mapping(files: list[MediaFile]) -> dict[str, tuple[str, str]]:
    values: dict[str, tuple[str, str]] = {}
    for item in files:
        for key in {
            str(item.path),
            item.path.resolve().as_posix(),
            item.api_url,
            item.encoded_api_url,
            unquote(item.encoded_api_url),
        }:
            values[key] = (item.url, item.key)
    return values


def _is_local_url(value: str) -> bool:
    return value.startswith("/api/files/output/") or value.startswith(
        "/api/files/datasets/"
    )


def _should_replace_url(value: Any) -> bool:
    if not isinstance(value, str) or not value.strip():
        return True
    return value.startswith("data:") or _is_local_url(value)


def _lookup(value: Any, mapping: dict[str, tuple[str, str]]) -> tuple[str, str] | None:
    if not isinstance(value, str) or not value.strip():
        return None
    return mapping.get(value.strip()) or mapping.get(unquote(value.strip()))


def _rewrite_value(value: Any, mapping: dict[str, tuple[str, str]]) -> Any:
    if isinstance(value, list):
        return [_rewrite_value(item, mapping) for item in value]
    if not isinstance(value, dict):
        found = _lookup(value, mapping)
        return found[0] if found and _is_local_url(str(value)) else value

    rewritten = {key: _rewrite_value(item, mapping) for key, item in value.items()}

    local_path = rewritten.get("localPath") or rewritten.get("path")
    found = _lookup(local_path, mapping)
    if found and _should_replace_url(rewritten.get("url")):
        rewritten["url"] = found[0]
        rewritten.setdefault("s3Key", found[1])
        if rewritten.get("kind") == "image" and _should_replace_url(
            rewritten.get("thumbnailUrl")
        ):
            rewritten["thumbnailUrl"] = found[0]

    image_path = rewritten.get("imagePath")
    found = _lookup(image_path, mapping)
    if found and _should_replace_url(rewritten.get("imageUrl")):
        rewritten["imageUrl"] = found[0]
        rewritten.setdefault("imageS3Key", found[1])

    zip_path = rewritten.get("zipPath")
    found = _lookup(zip_path, mapping)
    if found and _should_replace_url(rewritten.get("zipUrl")):
        rewritten["zipUrl"] = found[0]
        rewritten.setdefault("zipS3Key", found[1])

    result_path = rewritten.get("resultPath") or rewritten.get("result_path")
    found = _lookup(result_path, mapping)
    if found and _should_replace_url(rewritten.get("resultUrl")):
        rewritten["resultUrl"] = found[0]
        rewritten.setdefault("resultS3Key", found[1])

    character_sheet = rewritten.get("folderPath")
    if isinstance(character_sheet, str):
        sheet_path = (
            Path(character_sheet).parent / "character_sheet" / "CHARACTER_SHEET.png"
        )
        found = _lookup(str(sheet_path), mapping)
        if found and _should_replace_url(rewritten.get("characterSheetUrl")):
            rewritten["characterSheetUrl"] = found[0]
            rewritten.setdefault("characterSheetS3Key", found[1])

    return rewritten


def _changed_top_level(
    original: dict[str, Any], rewritten: dict[str, Any]
) -> dict[str, Any]:
    updates: dict[str, Any] = {}
    for key, value in rewritten.items():
        if key == "_id":
            continue
        if original.get(key) != value:
            updates[key] = value
    if updates:
        updates["updatedAt"] = now_utc()
    return updates


async def _upload(
    files: list[MediaFile], *, apply: bool, limit: int | None
) -> tuple[int, int]:
    selected = files[:limit] if limit else files
    if not apply:
        return 0, 0
    uploaded = 0
    failed = 0
    await ensure_public_bucket(make_public=True)
    for item in selected:
        try:
            await upload_file(item.path, key=item.key)
            uploaded += 1
            if uploaded % 25 == 0:
                log.info("Uploaded %d/%d files", uploaded, len(selected))
        except Exception as exc:  # noqa: BLE001
            failed += 1
            log.warning("Upload failed for %s: %s", item.path, exc)
    return uploaded, failed


async def _patch_mongo(
    mapping: dict[str, tuple[str, str]], *, apply: bool
) -> dict[str, int]:
    db = get_db()
    if db is None:
        raise RuntimeError("MongoDB is required. Set MONGODB_URI in .env.")

    summary: dict[str, int] = {}
    for name in COLLECTIONS:
        collection = db[name]
        changed = 0
        async for doc in collection.find({}):
            original = copy.deepcopy(doc)
            rewritten = _rewrite_value(doc, mapping)
            updates = _changed_top_level(original, rewritten)
            if not updates:
                continue
            changed += 1
            if apply:
                await collection.update_one({"_id": doc["_id"]}, {"$set": updates})
        summary[name] = changed
    return summary


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--apply", action="store_true", help="upload files and patch Mongo"
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="preview changes without writes"
    )
    parser.add_argument("--limit-upload", type=int, default=None)
    args = parser.parse_args()
    apply_changes = bool(args.apply and not args.dry_run)

    settings = get_settings()
    if not s3_enabled():
        raise SystemExit("Set STORAGE_BACKEND=s3 and AWS_S3_BUCKET before migrating.")
    files = _scan_local_media()
    total_bytes = sum(item.path.stat().st_size for item in files)
    log.info(
        "Found %d files (%.1f MB) for bucket=%s",
        len(files),
        total_bytes / 1024 / 1024,
        settings.aws_s3_bucket,
    )

    db = await connect()
    if db is None:
        raise SystemExit("Set MONGODB_URI in .env before migrating.")
    try:
        uploaded, upload_failed = await _upload(
            files,
            apply=apply_changes,
            limit=args.limit_upload,
        )
        summary = await _patch_mongo(_mapping(files), apply=apply_changes)
    finally:
        await disconnect()

    mode = "APPLY" if apply_changes else "DRY RUN"
    log.info("%s upload summary: uploaded=%d failed=%d", mode, uploaded, upload_failed)
    for collection, count in summary.items():
        if count:
            log.info("%s Mongo changes: %s=%d docs", mode, collection, count)


if __name__ == "__main__":
    asyncio.run(main())
