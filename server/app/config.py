"""Application settings. Reads server/.env and keeps shared data under the repo root."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _detect_server_root() -> Path:
    # server/app/config.py -> server/app -> server
    return Path(__file__).resolve().parents[1]


_SERVER_ROOT = _detect_server_root()
_WORKSPACE_ROOT = _SERVER_ROOT.parent
load_dotenv(_SERVER_ROOT / ".env", override=False)


_PATH_DEFAULTS: dict[str, Path] = {
    "workspace_root": _WORKSPACE_ROOT,
    "output_dir": _WORKSPACE_ROOT / "output",
    "datasets_dir": _WORKSPACE_ROOT / "datasets",
    "logs_dir": _SERVER_ROOT / "logs",
    "providers_dir": _WORKSPACE_ROOT
    / "creative-studio"
    / "src"
    / "config"
    / "providers",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(_SERVER_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    workspace_root: Path = Field(default=_PATH_DEFAULTS["workspace_root"])
    output_dir: Path = Field(default=_PATH_DEFAULTS["output_dir"])
    datasets_dir: Path = Field(default=_PATH_DEFAULTS["datasets_dir"])
    logs_dir: Path = Field(default=_PATH_DEFAULTS["logs_dir"])
    providers_dir: Path = Field(default=_PATH_DEFAULTS["providers_dir"])

    @field_validator(
        "workspace_root",
        "output_dir",
        "datasets_dir",
        "logs_dir",
        "providers_dir",
        mode="before",
    )
    @classmethod
    def _blank_path_to_default(cls, v, info):
        # Empty strings in .env (e.g. LOGS_DIR=) must fall back to the field
        # default instead of becoming Path("") → cwd, which otherwise causes
        # stray files (e.g. debug.log) to be written next to the process cwd.
        if isinstance(v, str) and v.strip() == "":
            return _PATH_DEFAULTS[info.field_name]
        return v

    mongodb_uri: str | None = Field(default_factory=lambda: os.getenv("MONGODB_URI"))
    mongodb_db: str = Field(default="ai_persona_studio")

    fal_key: str | None = Field(default_factory=lambda: os.getenv("FAL_KEY"))
    gemini_api_key: str | None = Field(
        default_factory=lambda: os.getenv("GEMINI_API_KEY")
    )
    openai_api_key: str | None = Field(
        default_factory=lambda: os.getenv("OPENAI_API_KEY")
    )
    xai_api_key: str | None = Field(default_factory=lambda: os.getenv("XAI_API_KEY"))
    openrouter_api_key: str | None = Field(
        default_factory=lambda: os.getenv("OPENROUTER_API_KEY")
    )

    storage_backend: str = Field(
        default_factory=lambda: os.getenv("STORAGE_BACKEND", "local")
    )
    aws_access_key_id: str | None = Field(
        default_factory=lambda: os.getenv("AWS_ACCESS_KEY_ID")
    )
    aws_secret_access_key: str | None = Field(
        default_factory=lambda: os.getenv("AWS_SECRET_ACCESS_KEY")
    )
    aws_region: str = Field(
        default_factory=lambda: os.getenv("AWS_REGION", "us-east-1")
    )
    aws_s3_bucket: str | None = Field(
        default_factory=lambda: os.getenv("AWS_S3_BUCKET")
    )
    s3_public_base_url: str | None = Field(
        default_factory=lambda: os.getenv("S3_PUBLIC_BASE_URL")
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

    # Post Creator agent guardrails.
    post_agent_cost_cap_usd: float = Field(
        default_factory=lambda: float(os.getenv("POST_AGENT_COST_CAP_USD", "2.0"))
    )
    post_agent_max_iterations: int = Field(
        default_factory=lambda: int(os.getenv("POST_AGENT_MAX_ITERATIONS", "12"))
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
    s.datasets_dir.mkdir(parents=True, exist_ok=True)
    s.logs_dir.mkdir(parents=True, exist_ok=True)
    (s.logs_dir / "debug.log").touch(exist_ok=True)
    (s.logs_dir / "ui-runtime.log").touch(exist_ok=True)
    return s
