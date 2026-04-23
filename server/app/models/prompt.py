from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field

from .common import GenerationType, Timestamped


class PromptEnhanceRequest(BaseModel):
    prompt: str
    negativePrompt: str | None = None
    generationType: GenerationType
    parameters: dict[str, Any] = Field(default_factory=dict)
    referenceImageCount: int = 0
    targetProviderId: str | None = None
    targetModelId: str | None = None
    llmProviderId: str = "openrouter"
    llmModelId: str | None = None
    useCase: str = "prompt-enhancement"
    apiKeyOverride: str | None = None


class PromptEnhanceResponse(BaseModel):
    prompt: str
    providerId: str
    modelId: str
    rawResponse: str | None = None


class PromptEnhancementRecord(Timestamped):
    sourcePrompt: str
    enhancedPrompt: str
    llmProviderId: str
    llmModelId: str
    context: dict[str, Any] = Field(default_factory=dict)
