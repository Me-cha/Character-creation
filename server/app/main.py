from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .config import get_settings
from .db.mongo import connect, disconnect
from .routers import (
    characters,
    datasets,
    generate,
    history,
    jobs,
    logs,
    post_creator,
    prompts,
    providers,
    storage,
)
from .services.app_logging import configure_logging
from .services.cost_calculator import prime_fx_cache


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()
    await connect()
    await prime_fx_cache()
    yield
    await disconnect()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="AI Persona Studio API",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    prefix = "/api"
    app.include_router(providers.router, prefix=prefix)
    app.include_router(generate.router, prefix=prefix)
    app.include_router(prompts.router, prefix=prefix)
    app.include_router(post_creator.router, prefix=prefix)
    app.include_router(characters.router, prefix=prefix)
    app.include_router(datasets.router, prefix=prefix)
    app.include_router(jobs.router, prefix=prefix)
    app.include_router(logs.router, prefix=prefix)
    app.include_router(history.router, prefix=prefix)
    app.include_router(storage.router, prefix=prefix)

    # Serve generated outputs and dataset folders so the UI can show them
    # via stable local URLs (e.g. /api/files/output/<stamp>/output_1.mp4).
    app.mount(
        "/api/files/output",
        StaticFiles(directory=str(settings.output_dir), check_dir=False),
        name="output-files",
    )
    app.mount(
        "/api/files/datasets",
        StaticFiles(directory=str(settings.datasets_dir), check_dir=False),
        name="datasets-files",
    )

    @app.get("/api/health")
    async def health() -> dict:
        return {
            "ok": True,
            "mongo": bool(settings.mongodb_uri),
            "fal": bool(settings.fal_key),
            "gemini": bool(settings.gemini_api_key),
            "openai": bool(settings.openai_api_key),
            "openrouter": bool(settings.openrouter_api_key),
        }

    return app


app = create_app()
