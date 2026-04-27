from __future__ import annotations

from pathlib import Path
from typing import Any
from urllib.parse import quote

from ..config import get_settings
from .storage import public_url_for_local_path, s3_enabled

_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}


def dataset_asset_url(path_value: str | Path | None) -> str | None:
    if not path_value:
        return None
    settings = get_settings()
    datasets_root = settings.datasets_dir.resolve()
    path = Path(path_value)
    if not path.is_absolute():
        path = datasets_root / path
    try:
        rel = path.resolve().relative_to(datasets_root)
    except Exception:
        return None
    if s3_enabled():
        s3_url = public_url_for_local_path(path, source="datasets")
        if s3_url:
            return s3_url
    return f"/api/files/datasets/{quote(rel.as_posix())}"


def character_sheet_url_for_folder(dataset_folder: str | Path | None) -> str | None:
    if not dataset_folder:
        return None
    folder = Path(dataset_folder)
    sheet_dir = folder.parent / "character_sheet"
    if not sheet_dir.exists():
        return None
    preferred = sheet_dir / "CHARACTER_SHEET.png"
    if preferred.exists():
        return dataset_asset_url(preferred)
    for candidate in sorted(sheet_dir.iterdir()):
        if candidate.is_file() and candidate.suffix.lower() in _IMAGE_EXTS:
            return dataset_asset_url(candidate)
    return None


def character_sheet_url_from_doc(dataset_doc: dict[str, Any] | None) -> str | None:
    if not dataset_doc:
        return None
    existing = dataset_doc.get("characterSheetUrl")
    if isinstance(existing, str) and existing:
        return existing
    return character_sheet_url_for_folder(dataset_doc.get("folderPath"))
