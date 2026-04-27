from __future__ import annotations

from fastapi import APIRouter, File, Form, UploadFile

from ..models.storage import (
    StorageBucketRequest,
    StorageMigrateRequest,
    StorageMigrateResponse,
    StorageStatusResponse,
    StorageUploadResponse,
)
from ..services.storage import (
    ensure_public_bucket,
    migrate_local_tree,
    storage_config,
    upload_bytes,
)

router = APIRouter(prefix="/storage", tags=["storage"])


@router.get("/status", response_model=StorageStatusResponse)
async def status() -> StorageStatusResponse:
    config = storage_config()
    return StorageStatusResponse(
        backend=config.backend,
        enabled=config.backend == "s3" and bool(config.bucket),
        bucket=config.bucket,
        region=config.region,
        publicBaseUrl=config.public_base_url,
    )


@router.post("/buckets/public")
async def create_public_bucket(payload: StorageBucketRequest) -> dict:
    return await ensure_public_bucket(
        bucket=payload.bucket,
        region=payload.region,
        make_public=payload.makePublic,
    )


@router.post("/upload", response_model=StorageUploadResponse)
async def upload(
    file: UploadFile = File(...),
    key: str = Form(...),
    bucket: str | None = Form(default=None),
) -> StorageUploadResponse:
    body = await file.read()
    return await upload_bytes(
        body,
        key=key,
        bucket=bucket,
        content_type=file.content_type,
    )


@router.post("/migrate", response_model=StorageMigrateResponse)
async def migrate(payload: StorageMigrateRequest) -> StorageMigrateResponse:
    return await migrate_local_tree(payload.source, payload.prefix, payload.limit)
