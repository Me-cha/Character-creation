"""Application settings. Reads repo-root .env, accepts legacy VITE_* aliases."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _detect_workspace_root() -> Path:
    # server/app/config.py -> server/app -> server -> repo root
    return Path(__file__).resolve().parents[2]


_WORKSPACE_ROOT = _detect_workspace_root()
# Load repo-root .env once so os.getenv picks up VITE_* aliases.
load_dotenv(_WORKSPACE_ROOT / ".env", override=False)


def _alias(primary: str, legacy: str) -> str | None:
    return os.getenv(primary) or os.getenv(legacy)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(_WORKSPACE_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    workspace_root: Path = Field(default=_WORKSPACE_ROOT)
    output_dir: Path = Field(default=_WORKSPACE_ROOT / "output")
    temp_dir: Path = Field(default=_WORKSPACE_ROOT / "tmp")
    datasets_dir: Path = Field(default=_WORKSPACE_ROOT / "datasets")
    lora_jobs_dir: Path = Field(default=_WORKSPACE_ROOT / "lora_jobs")
    logs_dir: Path = Field(default=_WORKSPACE_ROOT / "logs")
    providers_dir: Path = Field(
        default=_WORKSPACE_ROOT / "src" / "config" / "providers"
    )

    mongodb_uri: str | None = Field(
        default_factory=lambda: _alias("MONGODB_URI", "VITE_MONGODB_URI")
    )
    mongodb_db: str = Field(default="ai_persona_studio")

    fal_key: str | None = Field(
        default_factory=lambda: _alias("FAL_KEY", "VITE_FAL_KEY")
    )
    gemini_api_key: str | None = Field(
        default_factory=lambda: _alias("GEMINI_API_KEY", "VITE_GEMINI_API_KEY")
    )
    openai_api_key: str | None = Field(
        default_factory=lambda: _alias("OPENAI_API_KEY", "VITE_OPENAI_API_KEY")
    )
    xai_api_key: str | None = Field(
        default_factory=lambda: _alias("XAI_API_KEY", "VITE_XAI_API_KEY")
    )
    openrouter_api_key: str | None = Field(
        default_factory=lambda: _alias("OPENROUTER_API_KEY", "VITE_OPENROUTER_API_KEY")
    )

    cors_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:3000",
            "http://localhost:5173",
            "http://127.0.0.1:3000",
            "http://127.0.0.1:5173",
        ]
    )

    max_upload_mb: int = Field(default=900)

    generation_workers: int = Field(
        default_factory=lambda: int(os.getenv("GENERATION_WORKERS", "3"))
    )

    def provider_api_key(self, provider_id: str) -> str | None:
        mapping = {
            "fal": self.fal_key,
            "gemini": self.gemini_api_key,
            "openai": self.openai_api_key,
            "grok": self.xai_api_key,
            "xai": self.xai_api_key,
            "openrouter": self.openrouter_api_key,
        }
        return mapping.get(provider_id)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    s = Settings()
    s.output_dir.mkdir(parents=True, exist_ok=True)
    s.temp_dir.mkdir(parents=True, exist_ok=True)
    s.datasets_dir.mkdir(parents=True, exist_ok=True)
    s.lora_jobs_dir.mkdir(parents=True, exist_ok=True)
    s.logs_dir.mkdir(parents=True, exist_ok=True)
    return s
