"""
Pricing + FX utilities.

fal does NOT return cost info in responses. We maintain a lightweight pricing
table per model (keyed by model id / endpoint id), compute the estimated USD
cost based on request parameters (duration, resolution, step count, etc.),
and convert to INR using a cached daily FX rate fetched from a free public
endpoint.

Numbers come from fal's public pricing pages (as of 2026-04). They are
approximate — fal bills in "compute seconds" for some models and per-clip for
others. We prefer per-second billing where fal documents it and fall back to
flat per-clip pricing otherwise.
"""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

import httpx

logger = logging.getLogger(__name__)


# model_id -> pricing spec
# keys:
#   perSecond: USD charge per output-second of video
#   flatPerClip: USD flat charge per generation (used if duration is unknown)
#   perImage:   USD charge per output image
#   resolutionMultiplier: optional {resolution -> float}
#   endpointOverrides: optional {gen_type -> {perSecond|flatPerClip|...}}
_PRICING: dict[str, dict[str, Any]] = {
    # ----- fal video -----
    "fal-ai/veo3.1": {"perSecond": 0.40, "resolutionMultiplier": {"720p": 1.0, "1080p": 1.5}},
    "fal-ai/veo3.1/fast": {"perSecond": 0.25, "resolutionMultiplier": {"720p": 1.0, "1080p": 1.5}},
    "fal-ai/veo3.1/image-to-video": {"perSecond": 0.40, "resolutionMultiplier": {"720p": 1.0, "1080p": 1.5}},
    "fal-ai/veo3.1/fast/image-to-video": {"perSecond": 0.25, "resolutionMultiplier": {"720p": 1.0, "1080p": 1.5}},
    "fal-ai/sora-2/text-to-video": {"perSecond": 0.10, "resolutionMultiplier": {"720p": 1.0, "1080p": 1.6}},
    "fal-ai/kling-video/v3/standard": {"perSecond": 0.07},
    "fal-ai/kling-video/v3/pro": {"perSecond": 0.14},
    "fal-ai/kling-video/v3/standard/image-to-video": {"perSecond": 0.07},
    "fal-ai/kling-video/v3/standard/text-to-video": {"perSecond": 0.07},
    "fal-ai/kling-video/v3/pro/image-to-video": {"perSecond": 0.14},
    "fal-ai/kling-video/v3/pro/text-to-video": {"perSecond": 0.14},
    "fal-ai/kling-video/v2.6/pro/image-to-video": {"perSecond": 0.07},
    "fal-ai/wan-pro/image-to-video": {"flatPerClip": 0.40},
    "bytedance/seedance-2.0": {"perSecond": 0.15, "resolutionMultiplier": {"480p": 0.5, "720p": 1.0, "1080p": 1.5}},
    "bytedance/seedance-2.0/fast": {"perSecond": 0.06, "resolutionMultiplier": {"480p": 0.5, "720p": 1.0, "1080p": 1.5}},
    "bytedance/seedance-2.0/text-to-video": {"perSecond": 0.15},
    "bytedance/seedance-2.0/reference-to-video": {"perSecond": 0.15},
    "bytedance/seedance-2.0/fast/text-to-video": {"perSecond": 0.06},
    "bytedance/seedance-2.0/fast/reference-to-video": {"perSecond": 0.06},
    "fal-ai/bytedance/seedance/v1/pro/image-to-video": {"perSecond": 0.15},
    "fal-ai/bytedance/seedance/v1.5/pro/image-to-video": {"perSecond": 0.12},
    "xai/grok-imagine-video": {"perSecond": 0.08},
    "xai/grok-imagine-video/image-to-video": {"perSecond": 0.08},
    "xai/grok-imagine-video/text-to-video": {"perSecond": 0.08},
    # ----- image models (per image) -----
    "fal-ai/flux-1-krea-lora/image-to-image": {"perImage": 0.025},
    "fal-ai/flux-1/dev/image-to-image": {"perImage": 0.03},
    "fal-ai/flux-pro/kontext": {"perImage": 0.04},
    "fal-ai/bytedance/seedream/v4": {"perImage": 0.02},
    "fal-ai/nano-banana": {"perImage": 0.02},
    "gemini-2.5-flash-image-preview": {"perImage": 0.039},
    "gpt-image-1": {"perImage": 0.19},
    "gpt-image-1-mini": {"perImage": 0.02},
}


def _parse_duration_seconds(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        if isinstance(value, (int, float)):
            return float(value)
        s = str(value).strip().lower().rstrip("s")
        return float(s)
    except (TypeError, ValueError):
        return None


def estimate_cost_usd(
    *,
    model_id: str,
    endpoint_id: str | None,
    parameters: dict[str, Any],
    output_count: int,
) -> tuple[float, str] | None:
    """Return (cost_usd, pricing_source) or None if no pricing is configured."""
    spec = _PRICING.get(endpoint_id or "") or _PRICING.get(model_id)
    source = endpoint_id if (endpoint_id and endpoint_id in _PRICING) else model_id
    if not spec:
        return None

    mult = 1.0
    res = parameters.get("resolution") if isinstance(parameters, dict) else None
    res_map = spec.get("resolutionMultiplier") or {}
    if res and res in res_map:
        mult = float(res_map[res])

    if "perSecond" in spec:
        dur = _parse_duration_seconds(parameters.get("duration")) if isinstance(parameters, dict) else None
        if dur is None:
            # Some models use numFrames (fps ~= 24)
            frames = parameters.get("numFrames") if isinstance(parameters, dict) else None
            try:
                if frames is not None:
                    dur = float(frames) / 24.0
            except (TypeError, ValueError):
                dur = None
        if dur is None:
            dur = 5.0  # sensible fallback
        return round(float(spec["perSecond"]) * dur * mult * max(1, output_count), 4), source

    if "perImage" in spec:
        return round(float(spec["perImage"]) * max(1, output_count) * mult, 4), source

    if "flatPerClip" in spec:
        return round(float(spec["flatPerClip"]) * max(1, output_count) * mult, 4), source

    return None


# --- FX cache ---------------------------------------------------------------
_FX_CACHE: dict[str, Any] = {"rate": None, "fetchedAt": 0.0}
_FX_TTL_SECONDS = 24 * 60 * 60  # 24 hours
_FX_ENDPOINT = "https://open.er-api.com/v6/latest/USD"
_FX_FALLBACK_RATE = 84.0  # used if remote call fails


async def get_usd_to_inr_rate() -> float:
    now = time.time()
    if _FX_CACHE["rate"] and (now - _FX_CACHE["fetchedAt"]) < _FX_TTL_SECONDS:
        return float(_FX_CACHE["rate"])
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            resp = await client.get(_FX_ENDPOINT)
            resp.raise_for_status()
            data = resp.json()
            rate = float(data["rates"]["INR"])
            _FX_CACHE["rate"] = rate
            _FX_CACHE["fetchedAt"] = now
            return rate
    except Exception as exc:  # noqa: BLE001
        logger.warning("FX lookup failed, using fallback %.2f: %s", _FX_FALLBACK_RATE, exc)
        _FX_CACHE["rate"] = _FX_FALLBACK_RATE
        _FX_CACHE["fetchedAt"] = now
        return _FX_FALLBACK_RATE


def get_cached_inr_rate_sync() -> float:
    """Non-blocking accessor. Returns last cached rate or fallback."""
    rate = _FX_CACHE.get("rate")
    if rate:
        return float(rate)
    return _FX_FALLBACK_RATE


async def prime_fx_cache() -> None:
    try:
        await get_usd_to_inr_rate()
    except Exception as exc:  # noqa: BLE001
        logger.warning("FX prime failed: %s", exc)


def schedule_fx_prime() -> None:
    # Fire-and-forget on app start.
    try:
        loop = asyncio.get_event_loop()
        loop.create_task(prime_fx_cache())
    except RuntimeError:
        pass
