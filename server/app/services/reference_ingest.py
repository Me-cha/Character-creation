"""Reference URL ingestion for the Post Creator agent.

Fetches lightweight metadata (title, description, thumbnail, author) from a
public URL using oEmbed endpoints when available, falling back to Open Graph
/ Twitter Card HTML scraping. Blocks file://, localhost and private IPs.

No credentials are ever sent; fetches are read-only with a bounded byte cap.
"""

from __future__ import annotations

import ipaddress
import logging
import re
import socket
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlparse

import httpx

from ..config import get_settings
from .storage import s3_enabled, upload_local_media

logger = logging.getLogger(__name__)


USER_AGENT = "AI-Persona-Studio/1.0 (+post-creator-agent)"
TIMEOUT_SEC = 10.0
MAX_BYTES = 2_500_000  # 2.5 MB html cap; media files capped at 20 MB below
MEDIA_MAX_BYTES = 20_000_000


@dataclass
class ReferenceBundle:
    url: str
    host: str
    kind: str = "link"  # link | instagram | twitter | tiktok | youtube | image | video
    title: str | None = None
    description: str | None = None
    author: str | None = None
    thumbnailUrl: str | None = None
    mediaUrls: list[str] = field(default_factory=list)
    text: str | None = None
    rawHtml: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "url": self.url,
            "host": self.host,
            "kind": self.kind,
            "title": self.title,
            "description": self.description,
            "author": self.author,
            "thumbnailUrl": self.thumbnailUrl,
            "mediaUrls": self.mediaUrls,
            "text": self.text,
        }


class ReferenceIngestError(Exception):
    pass


def _is_safe_url(url: str) -> bool:
    try:
        parsed = urlparse(url)
    except Exception:
        return False
    if parsed.scheme not in {"http", "https"}:
        return False
    host = (parsed.hostname or "").lower()
    if not host or host in {"localhost", "0.0.0.0"}:
        return False
    # Resolve and reject private/loopback ranges.
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return False
    for info in infos:
        try:
            ip = ipaddress.ip_address(info[4][0])
        except ValueError:
            continue
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            return False
    return True


def _clean_host(url: str) -> str:
    try:
        host = (urlparse(url).hostname or "").lower()
    except Exception:
        return ""
    if host.startswith("www."):
        host = host[4:]
    return host


def _classify(host: str) -> str:
    if "instagram.com" in host:
        return "instagram"
    if host in {"twitter.com", "x.com"} or host.endswith(".x.com"):
        return "twitter"
    if "tiktok.com" in host:
        return "tiktok"
    if "youtube.com" in host or host == "youtu.be":
        return "youtube"
    return "link"


async def ingest_url(url: str) -> ReferenceBundle:
    if not _is_safe_url(url):
        raise ReferenceIngestError(f"Refusing to fetch unsafe URL: {url!r}")
    host = _clean_host(url)
    kind = _classify(host)

    try:
        if kind == "instagram":
            return await _fetch_oembed(
                url,
                host,
                kind,
                f"https://www.instagram.com/api/v1/oembed/?url={quote(url, safe='')}",
            )
        if kind == "twitter":
            return await _fetch_oembed(
                url,
                host,
                kind,
                f"https://publish.twitter.com/oembed?url={quote(url, safe='')}",
            )
        if kind == "tiktok":
            return await _fetch_oembed(
                url,
                host,
                kind,
                f"https://www.tiktok.com/oembed?url={quote(url, safe='')}",
            )
        if kind == "youtube":
            return await _fetch_oembed(
                url,
                host,
                kind,
                f"https://www.youtube.com/oembed?url={quote(url, safe='')}&format=json",
            )
    except Exception as exc:  # noqa: BLE001
        logger.info("oEmbed fetch failed for %s: %s", url, exc)

    return await _fetch_og(url, host, kind)


async def _fetch_oembed(
    url: str, host: str, kind: str, endpoint: str
) -> ReferenceBundle:
    async with httpx.AsyncClient(
        timeout=TIMEOUT_SEC,
        follow_redirects=True,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
    ) as client:
        resp = await client.get(endpoint)
        if resp.status_code >= 400:
            raise ReferenceIngestError(f"oEmbed {endpoint} returned {resp.status_code}")
        data = resp.json()
    bundle = ReferenceBundle(url=url, host=host, kind=kind)
    bundle.title = data.get("title") or data.get("author_name")
    bundle.author = data.get("author_name")
    bundle.thumbnailUrl = data.get("thumbnail_url")
    bundle.description = data.get("html") or data.get("summary")
    if bundle.thumbnailUrl:
        bundle.mediaUrls.append(bundle.thumbnailUrl)
    return bundle


_TITLE_RE = re.compile(r"<title[^>]*>([^<]+)</title>", re.I | re.S)
_META_RE = re.compile(
    r"<meta\s+[^>]*(?:property|name)\s*=\s*[\"']([^\"']+)[\"'][^>]*content\s*=\s*[\"']([^\"']*)[\"']",
    re.I | re.S,
)


async def _fetch_og(url: str, host: str, kind: str) -> ReferenceBundle:
    async with httpx.AsyncClient(
        timeout=TIMEOUT_SEC,
        follow_redirects=True,
        headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml"},
    ) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        raw = resp.content[:MAX_BYTES].decode("utf-8", errors="replace")

    bundle = ReferenceBundle(url=url, host=host, kind=kind)
    metas: dict[str, str] = {}
    for match in _META_RE.finditer(raw):
        metas[match.group(1).lower()] = match.group(2)
    title_match = _TITLE_RE.search(raw)
    bundle.title = (
        metas.get("og:title")
        or metas.get("twitter:title")
        or (title_match.group(1).strip() if title_match else None)
    )
    bundle.description = (
        metas.get("og:description")
        or metas.get("twitter:description")
        or metas.get("description")
    )
    bundle.author = metas.get("author") or metas.get("twitter:creator")
    bundle.thumbnailUrl = (
        metas.get("og:image")
        or metas.get("twitter:image")
        or metas.get("og:image:secure_url")
    )
    if bundle.thumbnailUrl:
        bundle.mediaUrls.append(bundle.thumbnailUrl)
    video_url = metas.get("og:video") or metas.get("og:video:url")
    if video_url:
        bundle.mediaUrls.append(video_url)
    return bundle


async def download_media(url: str, dest_dir: Path) -> dict[str, Any]:
    """Download a media asset to ``dest_dir`` with byte cap. Returns {path, url, bytes, mimeType}."""

    if not _is_safe_url(url):
        raise ReferenceIngestError(f"Refusing to fetch unsafe URL: {url!r}")
    dest_dir.mkdir(parents=True, exist_ok=True)

    async with httpx.AsyncClient(
        timeout=TIMEOUT_SEC,
        follow_redirects=True,
        headers={"User-Agent": USER_AGENT},
    ) as client:
        async with client.stream("GET", url) as resp:
            resp.raise_for_status()
            mime = resp.headers.get("content-type", "application/octet-stream").split(
                ";"
            )[0]
            ext = _ext_for_mime(mime) or Path(urlparse(url).path).suffix or ".bin"
            filename = _safe_filename(url, ext)
            dest = dest_dir / filename
            total = 0
            with dest.open("wb") as fh:
                async for chunk in resp.aiter_bytes():
                    total += len(chunk)
                    if total > MEDIA_MAX_BYTES:
                        fh.close()
                        dest.unlink(missing_ok=True)
                        raise ReferenceIngestError(
                            f"Reference media exceeded {MEDIA_MAX_BYTES} byte cap"
                        )
                    fh.write(chunk)

    settings = get_settings()
    s3_key = None
    try:
        rel = dest.resolve().relative_to(settings.datasets_dir.resolve())
        served_url = f"/api/files/datasets/{quote(rel.as_posix())}"
    except Exception:
        served_url = None

    if s3_enabled():
        uploaded = await upload_local_media(dest, source="datasets")
        if uploaded:
            served_url = uploaded.url
            s3_key = uploaded.key

    return {
        "path": str(dest),
        "url": served_url,
        "s3Key": s3_key,
        "sourceUrl": url,
        "bytes": total,
        "mimeType": mime,
    }


_MIME_EXT = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
}


def _ext_for_mime(mime: str) -> str | None:
    return _MIME_EXT.get(mime.lower())


def _safe_filename(url: str, ext: str) -> str:
    import hashlib

    digest = hashlib.sha1(url.encode("utf-8")).hexdigest()[:12]
    return f"ref_{digest}{ext}"


__all__ = [
    "ReferenceBundle",
    "ReferenceIngestError",
    "download_media",
    "ingest_url",
]
