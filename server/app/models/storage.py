from __future__ import annotations

from pydantic import BaseModel, Field


class StorageStatusResponse(BaseModel):
    backend: str
    enabled: bool
    bucket: str | None = None
    region: str | None = None
    publicBaseUrl: str | None = None


class StorageBucketRequest(BaseModel):
    bucket: str | None = None
    region: str | None = None
    makePublic: bool = True


class StorageUploadResponse(BaseModel):
    bucket: str
    key: str
    url: str
    contentType: str | None = None
    bytes: int | None = None


class StorageMigrateRequest(BaseModel):
    source: str = Field(pattern="^(output|datasets)$")
    prefix: str | None = None
    limit: int | None = Field(default=None, ge=1)


class StorageMigrateResponse(BaseModel):
    uploaded: int
    skipped: int
    files: list[StorageUploadResponse] = Field(default_factory=list)
