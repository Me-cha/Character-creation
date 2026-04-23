from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from .common import Timestamped


class LoraJobRecord(Timestamped):
    datasetId: str
    characterId: str
    kind: Literal["image", "video"]
    provider: str = "fal"
    trainingEndpoint: str
    falRequestId: str | None = None
    status: Literal["queued", "uploading", "in_progress", "succeeded", "failed", "cancelled"] = "queued"
    progress: float = 0.0
    resultUrl: str | None = None
    resultMeta: dict[str, Any] = Field(default_factory=dict)
    logs: list[str] = Field(default_factory=list)
    errorMessage: str | None = None
    startedAt: Any = None
    completedAt: Any = None
