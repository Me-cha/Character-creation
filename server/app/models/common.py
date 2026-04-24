"""Shared pydantic models."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated, Any, Literal

from bson import ObjectId
from pydantic import BaseModel, ConfigDict, Field, GetCoreSchemaHandler
from pydantic_core import core_schema

GenerationType = Literal[
    "text-to-image",
    "image-to-image",
    "image-to-video",
    "text-to-video",
    "reference-to-video",
    "text-to-audio",
    "image-to-audio",
    "text-to-speech",
]
ArtifactKind = Literal["image", "video", "audio"]
ServiceDomain = Literal["image", "video", "audio", "speech", "llm"]


class PyObjectId(str):
    @classmethod
    def __get_pydantic_core_schema__(
        cls, source_type: Any, handler: GetCoreSchemaHandler
    ) -> core_schema.CoreSchema:
        return core_schema.no_info_plain_validator_function(cls._validate)

    @classmethod
    def _validate(cls, v: Any) -> str:
        if isinstance(v, ObjectId):
            return str(v)
        if isinstance(v, str) and ObjectId.is_valid(v):
            return v
        raise ValueError(f"Invalid ObjectId: {v!r}")


class Timestamped(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    createdAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updatedAt: datetime | None = None


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


class Artifact(BaseModel):
    kind: ArtifactKind
    url: str
    mimeType: str | None = None
    thumbnailUrl: str | None = None
    localPath: str | None = None


IdStr = Annotated[str, Field(description="Mongo ObjectId as string")]
