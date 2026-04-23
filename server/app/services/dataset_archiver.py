"""Zip a dataset folder. For archives >MAX_UPLOAD_MB, split into parts."""
from __future__ import annotations

import os
import zipfile
from dataclasses import dataclass
from pathlib import Path

from ..config import get_settings


@dataclass
class ArchiveResult:
    zip_path: Path
    parts: list[Path]
    total_bytes: int


def _iter_files(root: Path):
    for base, _dirs, files in os.walk(root):
        for name in files:
            fp = Path(base) / name
            if fp.is_file():
                yield fp


def package_dataset(folder: Path, output_zip: Path) -> ArchiveResult:
    if not folder.exists():
        raise FileNotFoundError(f"Dataset folder not found: {folder}")
    output_zip.parent.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(output_zip, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for fp in _iter_files(folder):
            arcname = fp.relative_to(folder.parent)
            zf.write(fp, arcname=str(arcname))

    total = output_zip.stat().st_size
    settings = get_settings()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    parts: list[Path] = []
    if total > max_bytes:
        parts = _split_file(output_zip, max_bytes)
    return ArchiveResult(zip_path=output_zip, parts=parts, total_bytes=total)


def _split_file(path: Path, chunk_size: int) -> list[Path]:
    parts: list[Path] = []
    with path.open("rb") as src:
        index = 1
        while True:
            chunk = src.read(chunk_size)
            if not chunk:
                break
            part_path = path.with_suffix(path.suffix + f".{index:03d}")
            part_path.write_bytes(chunk)
            parts.append(part_path)
            index += 1
    return parts
