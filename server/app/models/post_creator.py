from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from .common import Timestamped


class PostCreatorRequest(BaseModel):
    characterId: str | None = None
    task: str
    deliverable: str = "instagram-reel"
    objective: str | None = None
    personaOverride: str | None = None
    speechProviderId: str | None = None
    speechModelId: str | None = None
    speechVoiceId: str | None = None
    targetImageProviderId: str | None = None
    targetImageModelId: str | None = None
    targetVideoProviderId: str | None = None
    targetVideoModelId: str | None = None
    referenceUrls: list[str] = Field(default_factory=list)
    referenceAssetUrls: list[str] = Field(default_factory=list)
    referenceImages: list[str] = Field(default_factory=list)
    loraUrls: list[str] = Field(default_factory=list)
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
    characterId: str | None = None
    providerId: str
    modelId: str
    plan: PostCreationPlan
    rawResponse: str | None = None


class PostCreatorChatSessionRequest(BaseModel):
    characterId: str | None = None


class PostCreatorChatMessageRequest(BaseModel):
    content: str


class PostCreatorChatConfirmRequest(BaseModel):
    apiKeyOverride: str | None = None


class PostCreatorChatDraft(BaseModel):
    task: str
    deliverable: str = "instagram-reel"
    objective: str | None = None
    personaOverride: str | None = None
    speechEnabled: bool = True
    speechProviderId: str | None = None
    speechModelId: str | None = None
    speechVoiceId: str | None = None
    targetImageProviderId: str | None = None
    targetImageModelId: str | None = None
    targetVideoProviderId: str | None = None
    targetVideoModelId: str | None = None
    referenceUrls: list[str] = Field(default_factory=list)
    referenceAssetUrls: list[str] = Field(default_factory=list)
    referenceImages: list[str] = Field(default_factory=list)
    loraUrls: list[str] = Field(default_factory=list)
    referenceNotes: list[str] = Field(default_factory=list)
    llmProviderId: str = "openrouter"
    llmModelId: str | None = None
    summary: str = ""


class PostCreatorChatMessage(BaseModel):
    id: str
    role: Literal["assistant", "user"]
    kind: Literal["text", "status", "plan"] = "text"
    text: str
    createdAt: datetime
    plan: PostCreationPlan | None = None


class PostCreatorChatSessionResponse(BaseModel):
    id: str
    characterId: str | None = None
    status: Literal[
        "idle",
        "awaiting_confirmation",
        "running",
        "completed",
        "failed",
    ] = "idle"
    messages: list[PostCreatorChatMessage] = Field(default_factory=list)
    draft: PostCreatorChatDraft | None = None
    errorMessage: str | None = None
    createdAt: datetime
    updatedAt: datetime


class PostCreatorRecord(Timestamped):
    characterId: str | None = None
    llmProviderId: str
    llmModelId: str
    request: dict = Field(default_factory=dict)
    plan: dict = Field(default_factory=dict)
