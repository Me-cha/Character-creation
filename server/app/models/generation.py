from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from .common import Artifact, GenerationType, Timestamped


class GenerateRequest(BaseModel):
    service: Literal["image", "video", "audio", "speech"]
    providerId: str
    modelId: str
    generationType: GenerationType
    prompt: str
    negativePrompt: str | None = None
    referenceImages: list[str] = Field(default_factory=list)  # data URLs or http urls
    parameters: dict[str, Any] = Field(default_factory=dict)
    characterId: str | None = None
    shotId: str | None = None  # when generating a dataset shot
    apiKeyOverride: str | None = None  # optional browser BYOK override
    sessionId: str | None = None


class GenerateResponse(BaseModel):
    id: str
    artifacts: list[Artifact]
    revisedPrompt: str | None = None
    text: str | None = None
    outputDir: str | None = None
    durationMs: int
    costUsd: float | None = None
    costInr: float | None = None
    inrRate: float | None = None


class GenerationRecord(Timestamped):
    service: Literal["image", "video", "audio", "speech"]
    providerId: str
    providerLabel: str
    modelId: str
    modelLabel: str
    generationType: GenerationType
    prompt: str
    negativePrompt: str | None = None
    parameters: dict[str, Any] = Field(default_factory=dict)
    referenceImages: list[str] = Field(default_factory=list)
    artifacts: list[Artifact] = Field(default_factory=list)
    status: Literal["succeeded", "failed"] = "succeeded"
    errorMessage: str | None = None
    durationMs: int = 0
    characterId: str | None = None
    shotId: str | None = None
    outputDir: str | None = None
