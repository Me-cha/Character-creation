"""Motor client + index bootstrap. Degrades gracefully if MONGODB_URI is unset."""

from __future__ import annotations

import logging
from typing import Optional

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase

from ..config import get_settings

logger = logging.getLogger(__name__)

_client: Optional[AsyncIOMotorClient] = None
_db: Optional[AsyncIOMotorDatabase] = None


async def connect() -> Optional[AsyncIOMotorDatabase]:
    global _client, _db
    settings = get_settings()
    if not settings.mongodb_uri:
        logger.warning("MONGODB_URI not set; running without persistence.")
        return None
    _client = AsyncIOMotorClient(settings.mongodb_uri, tz_aware=True)
    _db = _client[settings.mongodb_db]
    await _ensure_indexes(_db)
    logger.info("Connected to MongoDB db=%s", settings.mongodb_db)
    return _db


async def disconnect() -> None:
    global _client, _db
    if _client:
        _client.close()
    _client = None
    _db = None


def get_db() -> Optional[AsyncIOMotorDatabase]:
    return _db


async def _ensure_indexes(db: AsyncIOMotorDatabase) -> None:
    await db.generations.create_index([("service", 1), ("createdAt", -1)])
    await db.generations.create_index([("characterId", 1), ("createdAt", -1)])
    await db.characters.create_index("triggerWord", unique=True, sparse=True)
    await db.datasets.create_index([("characterId", 1), ("status", 1)])
    await db.lora_jobs.create_index([("datasetId", 1), ("status", 1)])
    await db.lora_jobs.create_index([("status", 1), ("createdAt", -1)])
    await db.prompt_enhancements.create_index([("createdAt", -1)])
    # Post Creator agent runs + final packages.
    await db.post_runs.create_index([("sessionId", 1), ("updatedAt", -1)])
    await db.post_runs.create_index([("characterId", 1), ("status", 1)])
    await db.post_runs.create_index([("status", 1), ("updatedAt", -1)])
    await db.post_packages.create_index([("characterId", 1), ("createdAt", -1)])
    await db.post_packages.create_index([("runId", 1)])
    await db.post_run_events.create_index([("sessionId", 1), ("sequence", 1)])
    await db.post_run_events.create_index([("runId", 1), ("sequence", 1)])
    await db.post_artifacts.create_index([("sessionId", 1), ("createdAt", -1)])
    await db.post_artifacts.create_index([("runId", 1), ("createdAt", -1)])
    await db.post_references.create_index([("sessionId", 1), ("createdAt", -1)])
