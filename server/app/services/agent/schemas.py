"""Typed schemas for the Post Creator agent.

Kept separate from ``models/post_creator.py`` so the legacy planner stays
untouched. These shapes are persisted in the ``post_runs`` and
``post_packages`` collections and streamed to the UI as SSE ``agent_event``
payloads.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from ...models.common import Artifact, now_utc


AgentStepStatus = Literal[
    "pending",
    "running",
    "awaiting_user",
    "succeeded",
    "failed",
    "skipped",
]


AgentRunStatus = Literal[
    "planning",
    "executing",
    "awaiting_user",
    "completed",
    "failed",
    "canceled",
]


class AgentStep(BaseModel):
    """A single node the agent plans to execute."""

    id: str
    tool: str
    description: str = ""
    args: dict[str, Any] = Field(default_factory=dict)
    dependsOn: list[str] = Field(default_factory=list)
    optional: bool = False


class AgentStepState(BaseModel):
    """Runtime state + artifacts for one planned step."""

    id: str
    tool: str
    status: AgentStepStatus = "pending"
    args: dict[str, Any] = Field(default_factory=dict)
    resolvedArgs: dict[str, Any] = Field(default_factory=dict)
    result: dict[str, Any] | None = None
    artifacts: list[Artifact] = Field(default_factory=list)
    durationMs: int | None = None
    costUsd: float | None = None
    startedAt: datetime | None = None
    finishedAt: datetime | None = None
    errorMessage: str | None = None
    retryOf: str | None = None


class PostRunPlan(BaseModel):
    goal: str
    deliverable: str = "instagram-reel"
    aspectRatio: str | None = None
    durationSec: int | None = None
    caption: str = ""
    hashtags: list[str] = Field(default_factory=list)
    voiceoverScript: str | None = None
    storyboard: list[dict[str, Any]] = Field(default_factory=list)
    steps: list[AgentStep] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)


class PostPackage(BaseModel):
    deliverable: str
    aspectRatio: str | None = None
    media: list[Artifact] = Field(default_factory=list)
    caption: str = ""
    captionVariants: list[str] = Field(default_factory=list)
    hashtags: list[str] = Field(default_factory=list)
    altText: str | None = None
    safeArea: str | None = None
    voiceoverScript: str | None = None


class PostRunRecord(BaseModel):
    sessionId: str
    characterId: str | None = None
    llmProviderId: str = "openrouter"
    llmModelId: str
    status: AgentRunStatus = "planning"
    plan: PostRunPlan | None = None
    stepStates: list[AgentStepState] = Field(default_factory=list)
    references: list[dict[str, Any]] = Field(default_factory=list)
    result: PostPackage | None = None
    errorMessage: str | None = None
    costUsdTotal: float = 0.0
    costInrTotal: float | None = None
    createdAt: datetime = Field(default_factory=now_utc)
    updatedAt: datetime = Field(default_factory=now_utc)


class AgentEvent(BaseModel):
    """Event streamed to the UI over SSE.

    Kinds:
    - ``reasoning``   : model free-text thought between tool calls.
    - ``tool_call``   : the model asked to call ``tool`` with ``args``.
    - ``tool_result`` : the tool has finished with ``result`` or ``error``.
    - ``ask_user``    : the agent needs a user reply; run pauses.
    - ``plan``        : the agent committed a ``PostRunPlan``.
    - ``status``      : run status transition.
    - ``final``       : terminal event with the ``PostPackage`` payload.
    """

    type: Literal[
        "reasoning",
        "tool_call",
        "tool_result",
        "ask_user",
        "plan",
        "status",
        "final",
        "error",
    ]
    stepId: str | None = None
    tool: str | None = None
    text: str | None = None
    args: dict[str, Any] | None = None
    result: dict[str, Any] | None = None
    error: str | None = None
    plan: PostRunPlan | None = None
    status: AgentRunStatus | None = None
    package: PostPackage | None = None
    createdAt: datetime = Field(default_factory=now_utc)


DEFAULT_AGENT_LLM_MODEL = "google/gemini-3.1-pro-preview"
DEFAULT_VISION_LLM_MODEL = "google/gemini-2.5-pro"
