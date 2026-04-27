from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from .common import Artifact, GenerationType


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
    targetVideoGenerationType: GenerationType | None = None
    referenceUrls: list[str] = Field(default_factory=list)
    referenceAssetUrls: list[str] = Field(default_factory=list)
    referenceImages: list[str] = Field(default_factory=list)
    loraUrls: list[str] = Field(default_factory=list)
    referenceNotes: list[str] = Field(default_factory=list)
    llmProviderId: str = "openrouter"
    llmModelId: str | None = None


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


class PostCreatorChatSessionRequest(BaseModel):
    characterId: str | None = None


class PostCreatorChatMessageRequest(BaseModel):
    content: str
    llmModelId: str | None = None
    attachments: list[dict[str, Any]] = Field(default_factory=list)
    artifactIds: list[str] = Field(default_factory=list)
    referenceIds: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class PostCreatorChatConfirmRequest(BaseModel):
    llmModelId: str | None = None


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
    targetVideoGenerationType: GenerationType | None = None
    referenceUrls: list[str] = Field(default_factory=list)
    referenceAssetUrls: list[str] = Field(default_factory=list)
    referenceImages: list[str] = Field(default_factory=list)
    loraUrls: list[str] = Field(default_factory=list)
    referenceNotes: list[str] = Field(default_factory=list)
    llmProviderId: str = "openrouter"
    llmModelId: str | None = None
    summary: str = ""


class PostCreatorChatPackage(BaseModel):
    deliverable: str
    aspectRatio: str | None = None
    media: list[Artifact] = Field(default_factory=list)
    caption: str = ""
    captionVariants: list[str] = Field(default_factory=list)
    hashtags: list[str] = Field(default_factory=list)
    altText: str | None = None
    safeArea: str | None = None
    voiceoverScript: str | None = None


class PostCreatorAskUserPrompt(BaseModel):
    question: str
    choices: list[str] = Field(default_factory=list)
    context: str | None = None


class PostCreatorChatMessage(BaseModel):
    id: str
    role: Literal["assistant", "user"]
    kind: Literal["text", "status", "plan", "package", "ask_user"] = "text"
    text: str
    createdAt: datetime
    plan: PostCreationPlan | None = None
    postPackage: PostCreatorChatPackage | None = None
    askUser: PostCreatorAskUserPrompt | None = None
    attachments: list[dict[str, Any]] = Field(default_factory=list)
    artifactIds: list[str] = Field(default_factory=list)
    referenceIds: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class PostCreatorChatSessionResponse(BaseModel):
    id: str
    characterId: str | None = None
    currentRunId: str | None = None
    openRouterSessionId: str | None = None
    title: str = ""
    status: Literal[
        "idle",
        "awaiting_confirmation",
        "running",
        "awaiting_user",
        "completed",
        "failed",
        "canceled",
    ] = "idle"
    messages: list[PostCreatorChatMessage] = Field(default_factory=list)
    draft: PostCreatorChatDraft | None = None
    workingBrief: dict[str, Any] = Field(default_factory=dict)
    errorMessage: str | None = None
    createdAt: datetime
    updatedAt: datetime


class PostCreatorChatSessionSummary(BaseModel):
    id: str
    characterId: str | None = None
    characterName: str | None = None
    status: str = "idle"
    title: str = ""
    preview: str = ""
    messageCount: int = 0
    createdAt: datetime
    updatedAt: datetime


class PostAgentRunRequest(BaseModel):
    prompt: str
    characterId: str | None = None
    llmModelId: str | None = None
    referenceUrls: list[str] = Field(default_factory=list)
    notes: str | None = None


class PostAgentRunResumeRequest(BaseModel):
    reply: str


class PostAgentRunResponse(BaseModel):
    runId: str
    sessionId: str
    status: str
    characterId: str | None = None
    llmModelId: str
    plan: dict | None = None
    stepStates: list[dict] = Field(default_factory=list)
    result: dict | None = None
    errorMessage: str | None = None
    costUsdTotal: float = 0.0
    createdAt: datetime
    updatedAt: datetime
