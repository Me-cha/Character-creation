"""Orchestrates a single generation: validate, dispatch, persist outputs + Mongo record."""

from __future__ import annotations

import base64
import logging
import mimetypes
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx

from ..clients.base import GenerationRequestCtx, GenerationResult
from ..clients.fal import falClient
from ..clients.gemini import geminiClient
from ..clients.gemini_tts import geminiTtsClient
from ..clients.openai_images import openaiImageClient
from ..clients.openai_tts import openaiTtsClient
from ..clients.openrouter_audio import openrouterAudioClient
from ..clients.openrouter_video import openrouterVideoClient
from ..config import get_settings
from ..db.mongo import get_db
from ..models.common import Artifact, now_utc
from ..models.generation import GenerateRequest, GenerateResponse
from ..providers.catalog import (
    find_model,
    find_provider,
    load_audio_catalog,
    load_image_catalog,
    load_speech_catalog,
    load_video_catalog,
)
from .cost_calculator import estimate_cost_usd, get_usd_to_inr_rate

logger = logging.getLogger(__name__)


class ValidationError(Exception):
    pass


class ProviderError(Exception):
    pass


def _catalog_for(service: str) -> dict[str, Any]:
    if service == "video":
        return load_video_catalog()
    if service == "audio":
        return load_audio_catalog()
    if service == "speech":
        return load_speech_catalog()
    return load_image_catalog()


def _select_client(provider_id: str, service: str):
    # Audio + speech now support multiple native providers.
    if service in ("audio", "speech"):
        if provider_id == "fal":
            return falClient
        if provider_id == "gemini":
            return geminiTtsClient
        if provider_id == "openai":
            return openaiTtsClient
        if provider_id == "openrouter":
            return openrouterAudioClient
        raise ProviderError(
            f"No {service} client registered for provider '{provider_id}'"
        )
    if provider_id == "fal":
        return falClient
    if provider_id == "gemini":
        return geminiClient
    if provider_id == "openai":
        return openaiImageClient
    if provider_id == "openrouter":
        if service == "video":
            return openrouterVideoClient
        raise ProviderError(
            f"No {service} client registered for OpenRouter generations yet."
        )
    if provider_id == "grok":
        # Grok image routed through fal or xAI REST. We fall back to fal if the
        # model id is a fal path; otherwise we'd need an xAI adapter.
        return falClient
    raise ProviderError(f"No client registered for provider '{provider_id}'")


def _validate(req: GenerateRequest, provider: dict, model: dict) -> None:
    if not req.prompt.strip():
        raise ValidationError("Enter a prompt before generating.")
    if req.generationType not in model.get("supportsGenerationTypes", []):
        raise ValidationError(
            f"{model['label']} does not support {req.generationType}."
        )
    image_inputs = model.get("imageInputs") or {}
    required = image_inputs.get("requiredForTypes", [])
    if req.generationType in required and not req.referenceImages:
        raise ValidationError(f"Upload a reference image for {req.generationType}.")


async def execute_generation(req: GenerateRequest) -> GenerateResponse:
    started = time.perf_counter()
    settings = get_settings()

    catalog = _catalog_for(req.service)
    provider = find_provider(catalog, req.providerId)
    model = find_model(provider, req.modelId)
    _validate(req, provider, model)

    api_key = req.apiKeyOverride or settings.provider_api_key(provider["id"])
    if not api_key:
        raise ValidationError(f"Missing API key for {provider['label']}.")

    ctx = GenerationRequestCtx(
        provider=provider,
        model=model,
        generation_type=req.generationType,
        prompt=req.prompt.strip(),
        negative_prompt=(req.negativePrompt or None),
        reference_images=req.referenceImages,
        parameters=req.parameters,
        api_key=api_key,
        session_id=req.sessionId,
    )

    client = _select_client(provider["id"], req.service)
    try:
        result: GenerationResult = await client.generate(ctx)
    except ValidationError:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.exception("Generation failed")
        raise ProviderError(str(exc)) from exc

    if not result.artifacts:
        raise ProviderError("Provider returned no output.")

    output_dir = await _persist_outputs(req, provider, model, result.artifacts)
    await _maybe_upload_outputs(output_dir, result.artifacts)
    duration_ms = int((time.perf_counter() - started) * 1000)

    # Cost estimate (USD + INR). Best-effort — None if pricing is not modeled.
    endpoint_id = None
    endpoints = model.get("endpoints") or {}
    if endpoints:
        endpoint_id = endpoints.get(req.generationType)
    cost_tuple = estimate_cost_usd(
        model_id=model["id"],
        endpoint_id=endpoint_id,
        parameters=req.parameters,
        output_count=len(result.artifacts),
    )
    cost_usd: float | None = None
    cost_inr: float | None = None
    inr_rate: float | None = None
    priced_by: str | None = None
    if cost_tuple is not None:
        cost_usd, priced_by = cost_tuple
        try:
            inr_rate = await get_usd_to_inr_rate()
            cost_inr = round(cost_usd * inr_rate, 2)
        except Exception as exc:  # noqa: BLE001
            logger.warning("FX conversion failed: %s", exc)

    doc = {
        "service": req.service,
        "providerId": provider["id"],
        "providerLabel": provider["label"],
        "modelId": model["id"],
        "modelLabel": model["label"],
        "generationType": req.generationType,
        "prompt": ctx.prompt,
        "negativePrompt": ctx.negative_prompt,
        "parameters": req.parameters,
        "referenceImages": await _summarise_refs(req.referenceImages),
        "artifacts": [a.model_dump() for a in result.artifacts],
        "status": "succeeded",
        "durationMs": duration_ms,
        "characterId": req.characterId,
        "shotId": req.shotId,
        "outputDir": str(output_dir) if output_dir else None,
        "costUsd": cost_usd,
        "costInr": cost_inr,
        "inrRate": inr_rate,
        "pricedBy": priced_by,
        "createdAt": now_utc(),
    }
    if output_dir is None:
        doc.pop("outputDir", None)

    doc_id = await _save_record(doc)

    return GenerateResponse(
        id=doc_id,
        artifacts=result.artifacts,
        revisedPrompt=result.revised_prompt,
        text=result.text,
        outputDir=str(output_dir) if output_dir else None,
        durationMs=duration_ms,
        costUsd=cost_usd,
        costInr=cost_inr,
        inrRate=inr_rate,
    )


async def _save_record(doc: dict) -> str:
    db = get_db()
    if db is None:
        return uuid.uuid4().hex
    res = await db.generations.insert_one(doc)
    return str(res.inserted_id)


async def _persist_outputs(
    req: GenerateRequest,
    provider: dict,
    model: dict,
    artifacts: list[Artifact],
) -> Path | None:
    settings = get_settings()
    stamp = datetime.utcnow().strftime("%Y-%m-%d_%H-%M-%S-%f")[:-3]
    payload = {
        "prompt": req.prompt,
        "provider": provider["id"],
        "providerLabel": provider["label"],
        "model": model["id"],
        "modelLabel": model["label"],
        "generationType": req.generationType,
        "parameters": req.parameters,
        "outputCount": len(artifacts),
        "outputKinds": [a.kind for a in artifacts],
        "timestamp": datetime.utcnow().isoformat() + "Z",
    }

    if settings.storage_backend.lower() == "s3":
        await _persist_outputs_s3(stamp, payload, artifacts)
        return None

    target = settings.output_dir / stamp
    target.mkdir(parents=True, exist_ok=True)
    (target / "payload.json").write_text(_json(payload), encoding="utf-8")

    # Best-effort: download remote URLs and write to disk; data URLs decoded.
    for i, artifact in enumerate(artifacts):
        try:
            suffix = _suffix_for(artifact)
            path = target / f"output_{i + 1}{suffix}"
            if artifact.url.startswith("data:"):
                _write_data_url(artifact.url, path)
            else:
                _download_sync(artifact.url, path)
            artifact.localPath = str(path)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Failed to persist artifact %s: %s", artifact.url, exc)
    return target


async def _persist_outputs_s3(
    stamp: str,
    payload: dict[str, Any],
    artifacts: list[Artifact],
) -> None:
    from .storage import upload_bytes

    await upload_bytes(
        _json(payload).encode("utf-8"),
        key=f"media/output/{stamp}/payload.json",
        content_type="application/json",
    )
    for index, artifact in enumerate(artifacts, start=1):
        suffix = _suffix_for(artifact)
        body = await _artifact_bytes(artifact)
        uploaded = await upload_bytes(
            body,
            key=f"media/output/{stamp}/output_{index}{suffix}",
            content_type=artifact.mimeType,
        )
        artifact.url = uploaded.url
        artifact.localPath = None
        if artifact.kind == "image":
            artifact.thumbnailUrl = uploaded.url


async def _artifact_bytes(artifact: Artifact) -> bytes:
    if artifact.url.startswith("data:"):
        _header, body = artifact.url.split(",", 1)
        return base64.b64decode(body)
    async with httpx.AsyncClient(timeout=120) as client:
        resp = await client.get(artifact.url)
        resp.raise_for_status()
        return resp.content


async def _maybe_upload_outputs(
    output_dir: Path | None, artifacts: list[Artifact]
) -> None:
    settings = get_settings()
    if settings.storage_backend != "s3" or output_dir is None:
        return
    try:
        from .storage import upload_file

        for artifact in artifacts:
            if not artifact.localPath:
                continue
            path = Path(artifact.localPath)
            if not path.is_file():
                continue
            rel = path.relative_to(settings.output_dir).as_posix()
            uploaded = await upload_file(path, key=f"media/output/{rel}")
            artifact.url = uploaded.url
            artifact.thumbnailUrl = (
                uploaded.url if artifact.kind == "image" else artifact.thumbnailUrl
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning("S3 output upload failed; keeping local artifact URLs: %s", exc)


def _suffix_for(artifact: Artifact) -> str:
    mime = (artifact.mimeType or "").lower()
    if artifact.kind == "audio" or mime.startswith("audio/"):
        if "mpeg" in mime or "mp3" in mime:
            return ".mp3"
        if "wav" in mime or "x-wav" in mime:
            return ".wav"
        if "flac" in mime:
            return ".flac"
        if "opus" in mime or "ogg" in mime:
            return ".opus"
        if "aac" in mime:
            return ".aac"
        return ".mp3"
    if "mp4" in mime or artifact.kind == "video":
        return ".mp4"
    if "webp" in mime:
        return ".webp"
    if "jpeg" in mime or "jpg" in mime:
        return ".jpg"
    return ".png"


def _write_data_url(data_url: str, path: Path) -> None:
    header, body = data_url.split(",", 1)
    raw = base64.b64decode(body)
    path.write_bytes(raw)


def _download_sync(url: str, path: Path) -> None:
    with httpx.Client(timeout=120) as client:
        with client.stream("GET", url) as resp:
            resp.raise_for_status()
            with path.open("wb") as fh:
                for chunk in resp.iter_bytes(chunk_size=65536):
                    fh.write(chunk)


async def _summarise_refs(refs: list[str]) -> list[str]:
    settings = get_settings()
    out = []
    for index, ref in enumerate(refs, start=1):
        if ref.startswith("data:") and settings.storage_backend.lower() == "s3":
            uploaded = await _upload_reference_data_url(ref, index)
            if uploaded:
                out.append(uploaded)
        elif ref.startswith("data:"):
            header = ref.split(",", 1)[0]
            out.append(f"{header},<stripped>")
        else:
            out.append(ref)
    return out


async def _upload_reference_data_url(data_url: str, index: int) -> str | None:
    if "," not in data_url:
        return None
    header, body = data_url.split(",", 1)
    mime = header[5:].split(";")[0] or "application/octet-stream"
    try:
        raw = base64.b64decode(body)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to decode generation reference image %s: %s", index, exc)
        return None
    suffix = mimetypes.guess_extension(mime) or ".bin"
    from .storage import upload_bytes

    stamp = datetime.utcnow().strftime("%Y-%m-%d_%H-%M-%S-%f")[:-3]
    uploaded = await upload_bytes(
        raw,
        key=f"media/references/{stamp}/reference_{index}{suffix}",
        content_type=mime,
    )
    return uploaded.url


def _json(payload: dict) -> str:
    import json

    return json.dumps(payload, indent=2, default=str)
