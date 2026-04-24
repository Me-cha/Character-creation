from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from .common import Timestamped


class DatasetShotEntry(BaseModel):
    id: str  # matches blueprint id
    label: str
    category: str
    prompt: str
    imagePath: str | None = None  # relative to workspace
    imageUrl: str | None = None  # data url or served url
    caption: str | None = None
    approved: bool = False
    generationId: str | None = None


class DatasetRecord(Timestamped):
    characterId: str
    triggerWord: str
    loraKind: Literal["image", "video"] = "image"
    folderPath: str  # absolute
    characterSheetUrl: str | None = None
    zipPath: str | None = None
    zipParts: list[str] = Field(default_factory=list)  # multi-part archives
    zipSizeBytes: int | None = None
    shots: list[DatasetShotEntry] = Field(default_factory=list)
    status: Literal[
        "building", "packaging", "ready", "training", "trained", "failed"
    ] = "building"
    errorMessage: str | None = None
