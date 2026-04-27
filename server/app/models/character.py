from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from .common import Timestamped


class CharacterPostDefaults(BaseModel):
    imageProviderId: str | None = None
    imageModelId: str | None = None
    videoProviderId: str | None = None
    videoModelId: str | None = None
    defaultVideoGenerationType: Literal[
        "text-to-video", "image-to-video", "reference-to-video"
    ] | None = None
    audioProviderId: str | None = None
    audioModelId: str | None = None
    speechProviderId: str | None = None
    speechModelId: str | None = None
    speechVoiceId: str | None = None
    defaultAspectRatio: str | None = None
    defaultReelSeconds: int | None = None
    defaultVoiceLanguage: str | None = None
    defaultVoiceStyle: str | None = None
    defaultCaptionStyle: str | None = None
    defaultHashtagPack: list[str] = Field(default_factory=list)
    defaultNegativePrompt: str | None = None
    defaultLlmModelId: str | None = None
    costCapUsd: float | None = None
    loraUrls: list[str] = Field(default_factory=list)


class CharacterInput(BaseModel):
    name: str
    triggerWord: str
    concept: str
    visualStyle: str
    referenceImageCount: int = 0
    targetAspectRatio: str = "3:4"
    mustInclude: list[str] = Field(default_factory=list)
    avoid: list[str] = Field(default_factory=list)
    preferredBaseModel: str = "fal-ai/flux-lora-fast-training"
    loraKind: Literal["image", "video"] = "image"
    notes: str | None = None
    postDefaults: CharacterPostDefaults | None = None


class DatasetShot(BaseModel):
    id: str
    category: str
    label: str
    framing: str
    intent: str
    basePrompt: str
    enhancedPrompt: str | None = None


class CharacterDatasetPlan(BaseModel):
    characterName: str
    triggerWord: str
    targetAspectRatio: str
    shots: list[DatasetShot]


class CharacterTrainingPlan(BaseModel):
    baseModel: str
    triggerWord: str
    captionStrategy: str
    recommendedRepeats: int
    recommendedResolution: str
    notes: list[str]


class CharacterRecord(Timestamped):
    input: CharacterInput
    datasetPlan: CharacterDatasetPlan
    trainingPlan: CharacterTrainingPlan
    # computed workspace paths
    characterDir: str | None = None
    datasetDir: str | None = None
