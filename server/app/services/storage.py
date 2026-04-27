from __future__ import annotations

import asyncio
import mimetypes
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from ..config import get_settings
from ..models.storage import StorageMigrateResponse, StorageUploadResponse


@dataclass(frozen=True)
class StorageConfig:
    backend: str
    bucket: str | None
    region: str
    public_base_url: str | None


def storage_config() -> StorageConfig:
    settings = get_settings()
    return StorageConfig(
        backend=settings.storage_backend.lower(),
        bucket=settings.aws_s3_bucket,
        region=settings.aws_region,
        public_base_url=settings.s3_public_base_url,
    )


def s3_enabled() -> bool:
    config = storage_config()
    return config.backend == "s3" and bool(config.bucket)


def _require_boto3():
    try:
        import boto3  # type: ignore
    except ImportError as exc:
        raise HTTPException(
            status_code=500,
            detail="boto3 is not installed. Install server requirements first.",
        ) from exc
    return boto3


def _client():
    settings = get_settings()
    boto3 = _require_boto3()
    kwargs: dict[str, Any] = {"region_name": settings.aws_region}
    if settings.aws_access_key_id and settings.aws_secret_access_key:
        kwargs["aws_access_key_id"] = settings.aws_access_key_id
        kwargs["aws_secret_access_key"] = settings.aws_secret_access_key
    return boto3.client("s3", **kwargs)


def _bucket(bucket: str | None = None) -> str:
    value = bucket or get_settings().aws_s3_bucket
    if not value:
        raise HTTPException(status_code=400, detail="AWS_S3_BUCKET is not configured.")
    return value


def public_url(bucket: str, key: str) -> str:
    settings = get_settings()
    if settings.s3_public_base_url:
        return f"{settings.s3_public_base_url.rstrip('/')}/{key.lstrip('/')}"
    region = settings.aws_region or "us-east-1"
    if region == "us-east-1":
        return f"https://{bucket}.s3.amazonaws.com/{key}"
    return f"https://{bucket}.s3.{region}.amazonaws.com/{key}"


def media_key_for_path(path: Path, *, source: str | None = None) -> str | None:
    settings = get_settings()
    resolved = path.expanduser().resolve()
    candidates: list[tuple[str, Path, str]] = []
    if source in (None, "output"):
        candidates.append(
            ("output", settings.output_dir.expanduser().resolve(), "media/output")
        )
    if source in (None, "datasets"):
        candidates.append(
            ("datasets", settings.datasets_dir.expanduser().resolve(), "media/datasets")
        )
    for _source, root, prefix in candidates:
        try:
            rel = resolved.relative_to(root).as_posix()
        except ValueError:
            continue
        return f"{prefix}/{rel}"
    return None


def public_url_for_local_path(path: Path, *, source: str | None = None) -> str | None:
    if not s3_enabled() or not get_settings().aws_s3_bucket:
        return None
    key = media_key_for_path(path, source=source)
    if not key:
        return None
    return public_url(get_settings().aws_s3_bucket or "", key)


async def upload_local_media(
    path: Path, *, source: str | None = None
) -> StorageUploadResponse | None:
    key = media_key_for_path(path, source=source)
    if not key:
        return None
    return await upload_file(path, key=key)


def _clean_key(key: str) -> str:
    parts = [part for part in key.replace("\\", "/").split("/") if part and part != ".."]
    if not parts:
        raise HTTPException(status_code=400, detail="S3 key is empty.")
    return "/".join(parts)


async def ensure_public_bucket(
    *, bucket: str | None = None, region: str | None = None, make_public: bool = True
) -> dict[str, Any]:
    settings = get_settings()
    target_bucket = _bucket(bucket)
    target_region = region or settings.aws_region or "us-east-1"

    def _sync() -> dict[str, Any]:
        client = _client()
        try:
            client.head_bucket(Bucket=target_bucket)
        except Exception:
            create_args: dict[str, Any] = {"Bucket": target_bucket}
            if target_region != "us-east-1":
                create_args["CreateBucketConfiguration"] = {
                    "LocationConstraint": target_region
                }
            client.create_bucket(**create_args)

        if make_public:
            client.put_public_access_block(
                Bucket=target_bucket,
                PublicAccessBlockConfiguration={
                    "BlockPublicAcls": False,
                    "IgnorePublicAcls": False,
                    "BlockPublicPolicy": False,
                    "RestrictPublicBuckets": False,
                },
            )
            import json

            client.put_bucket_policy(
                Bucket=target_bucket,
                Policy=json.dumps(
                    {
                        "Version": "2012-10-17",
                        "Statement": [
                            {
                                "Sid": "PublicReadObjects",
                                "Effect": "Allow",
                                "Principal": "*",
                                "Action": "s3:GetObject",
                                "Resource": f"arn:aws:s3:::{target_bucket}/*",
                            }
                        ],
                    }
                ),
            )
        return {
            "bucket": target_bucket,
            "region": target_region,
            "publicBaseUrl": public_url(target_bucket, "").rstrip("/"),
            "public": make_public,
        }

    return await asyncio.to_thread(_sync)


async def upload_file(
    path: Path, *, key: str, bucket: str | None = None, content_type: str | None = None
) -> StorageUploadResponse:
    if not path.is_file():
        raise HTTPException(status_code=404, detail=f"File not found: {path}")
    target_bucket = _bucket(bucket)
    target_key = _clean_key(key)
    media_type = (
        content_type or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    )

    def _sync() -> StorageUploadResponse:
        client = _client()
        client.upload_file(
            str(path),
            target_bucket,
            target_key,
            ExtraArgs={"ContentType": media_type},
        )
        return StorageUploadResponse(
            bucket=target_bucket,
            key=target_key,
            url=public_url(target_bucket, target_key),
            contentType=media_type,
            bytes=path.stat().st_size,
        )

    return await asyncio.to_thread(_sync)


async def upload_bytes(
    body: bytes,
    *,
    key: str,
    bucket: str | None = None,
    content_type: str | None = None,
) -> StorageUploadResponse:
    target_bucket = _bucket(bucket)
    target_key = _clean_key(key)
    media_type = (
        content_type
        or mimetypes.guess_type(target_key)[0]
        or "application/octet-stream"
    )

    def _sync() -> StorageUploadResponse:
        client = _client()
        client.put_object(
            Bucket=target_bucket,
            Key=target_key,
            Body=body,
            ContentType=media_type,
        )
        return StorageUploadResponse(
            bucket=target_bucket,
            key=target_key,
            url=public_url(target_bucket, target_key),
            contentType=media_type,
            bytes=len(body),
        )

    return await asyncio.to_thread(_sync)


async def migrate_local_tree(
    source: str, prefix: str | None, limit: int | None
) -> StorageMigrateResponse:
    settings = get_settings()
    root = settings.output_dir if source == "output" else settings.datasets_dir
    base_prefix = prefix or ("media/output" if source == "output" else "media/datasets")
    files = [path for path in root.rglob("*") if path.is_file()]
    if limit is not None:
        files = files[:limit]

    uploaded: list[StorageUploadResponse] = []
    skipped = 0
    for path in files:
        try:
            rel = path.relative_to(root).as_posix()
            uploaded.append(await upload_file(path, key=f"{base_prefix}/{rel}"))
        except Exception:
            skipped += 1
    return StorageMigrateResponse(uploaded=len(uploaded), skipped=skipped, files=uploaded)