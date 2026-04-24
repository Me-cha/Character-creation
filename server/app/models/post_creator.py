from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from .common import Timestamped


class PostCreatorRequest(BaseModel):
    characterId: str
    task: str
    deliverable: str = "instagram-reel"
    channels: list[str] = Field(default_factory=list)
    objective: str | None = None
    personaOverride: str | None = None
    voiceModel: str | None = None
    referenceUrls: list[str] = Field(default_factory=list)
    referenceImages: list[str] = Field(default_factory=list)
    referenceNotes: list[str] = Field(default_factory=list)
    llmProviderId: str = "openrouter"
    llmModelId: str | None = None
    apiKeyOverride: str | None = None


class PostAssetPrompt(BaseModel):
    label: str
    service: Literal["image", "video", "audio", "speech"]
    generationType: str
    aspectRatio: str | None = None
    durationSec: int | None = None
    prompt: str
    notes: str | None = None


class PostStoryboardBeat(BaseModel):
    order: int
    title: str
    beat: str
    visualDirection: str
    onScreenText: str | None = None
    voiceoverLine: str | None = None


class PostCreationPlan(BaseModel):
    userIntent: str
    recommendedFormat: str
    conceptTitle: str
    audience: str
    creativeDirection: str
    hook: str
    caption: str
    hashtags: list[str] = Field(default_factory=list)
    voiceoverScript: str | None = None
    referenceStrategy: list[str] = Field(default_factory=list)
    storyboard: list[PostStoryboardBeat] = Field(default_factory=list)
    assetPrompts: list[PostAssetPrompt] = Field(default_factory=list)
    productionChecklist: list[str] = Field(default_factory=list)
    nextActions: list[str] = Field(default_factory=list)


class PostCreatorResponse(BaseModel):
    characterId: str
    providerId: str
    modelId: str
    plan: PostCreationPlan
    rawResponse: str | None = None


class PostCreatorRecord(Timestamped):
    characterId: str
    llmProviderId: str
    llmModelId: str
    request: dict = Field(default_factory=dict)
    plan: dict = Field(default_factory=dict)
