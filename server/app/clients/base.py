"""Provider client interfaces."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol

from ..models.common import Artifact


@dataclass
class GenerationRequestCtx:
    provider: dict[str, Any]
    model: dict[str, Any]
    generation_type: str
    prompt: str
    negative_prompt: str | None
    reference_images: list[str]
    parameters: dict[str, Any]
    api_key: str
    session_id: str | None = None


@dataclass
class GenerationResult:
    artifacts: list[Artifact]
    revised_prompt: str | None = None
    text: str | None = None
    meta: dict[str, Any] = field(default_factory=dict)


class GenerationClient(Protocol):
    async def generate(self, ctx: GenerationRequestCtx) -> GenerationResult: ...
