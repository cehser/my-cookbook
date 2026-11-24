"""Bilddateien: Verarbeitung (WebP + Thumbnail), Ablage und Löschen.

Download einer Bild-URL: ``services/image_download.py``.

Ablage je Rezept unter ``UPLOAD_DIR/<recipe_id>/``: ``originals/<image_id>.<ext>`` (Original),
``originals/<image_id>.webp`` (optimiert) und ``thumbnails/<image_id>.webp``. In der DB stehen
die Pfade von WebP und Thumbnail relativ zu ``UPLOAD_DIR``.
"""

from __future__ import annotations

import logging
import shutil
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO

from PIL import Image as PILImage
from PIL import ImageOps
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.image import ImageKind, RecipeImage

log = logging.getLogger(__name__)

UPLOAD_DIR = Path(settings.upload_dir)
MAX_BYTES = settings.max_upload_size_mb * 1024 * 1024
ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp", "image/gif"}
MIME_EXTENSIONS = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
# Pillow-Format → Endung des Originals (Import erkennt das Format am Inhalt)
FORMAT_EXTENSIONS = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp", "GIF": ".gif"}
COPY_CHUNK = 1024 * 1024

# Thumbnail / optimised sizes
THUMB_SIZE = (400, 400)
OPTIMISED_MAX = 1200

# Höchstens 50 Mio. Pixel je Bild (Upload, Import, Download): deckt 48-MP-Handykameras
# (8064 × 6048 ≈ 48,8 Mio.) ab; entpackt als RGB ≈ 150 MB. Pillows Vorgabe (Warnung ab
# 89 Mio., Fehler erst ab 178 Mio. ≈ 0,5 GB) ließe Bomben bis dahin durch. Pillow warnt
# damit erst jenseits der Grenze und bricht ab 100 Mio. selbst ab; dazwischen lehnt
# ``_check_pixels`` direkt nach dem Öffnen ab, vor dem Entpacken.
MAX_PIXELS = 50_000_000
PILImage.MAX_IMAGE_PIXELS = MAX_PIXELS


def upload_path(rel_path: str) -> Path:
    """Absoluter Pfad zu einem in der DB gespeicherten (relativen) Dateipfad."""
    return UPLOAD_DIR / rel_path


def _check_pixels(img: PILImage.Image) -> None:
    """Bild über ``MAX_PIXELS`` ablehnen (Kopfdaten, vor dem Entpacken)."""
    width, height = img.size
    if width * height > MAX_PIXELS:
        raise PILImage.DecompressionBombError(
            f"Bild hat {width * height} Pixel, höchstens {MAX_PIXELS}"
        )


def process_image(src_path: Path, thumb_path: Path, optimised_path: Path) -> None:
    """Generate thumbnail (400px WebP) and optimised version (1200px WebP)."""
    with PILImage.open(src_path) as img:
        _check_pixels(img)
        # EXIF-Ausrichtung anwenden, sonst liegen Hochformatfotos von Handys quer
        img = ImageOps.exif_transpose(img).convert("RGB")

        # Thumbnail
        thumb = img.copy()
        thumb.thumbnail(THUMB_SIZE, PILImage.Resampling.LANCZOS)
        thumb.save(thumb_path, "WEBP", quality=80)

        # Optimised (max 1200px on longest side)
        if max(img.size) > OPTIMISED_MAX:
            img.thumbnail((OPTIMISED_MAX, OPTIMISED_MAX), PILImage.Resampling.LANCZOS)
        img.save(optimised_path, "WEBP", quality=85)


@dataclass(frozen=True)
class StoredImage:
    """Abgelegte Dateien eines Bildes; Pfade relativ zu ``UPLOAD_DIR`` für die DB."""

    image_id: uuid.UUID
    base_name: str
    file_path: str
    thumbnail_path: str


def _recipe_dirs(recipe_id: uuid.UUID) -> tuple[Path, Path]:
    base = UPLOAD_DIR / str(recipe_id)
    originals_dir = base / "originals"
    thumbs_dir = base / "thumbnails"
    originals_dir.mkdir(parents=True, exist_ok=True)
    thumbs_dir.mkdir(parents=True, exist_ok=True)
    return originals_dir, thumbs_dir


def store_image_files(recipe_id: uuid.UUID, content: bytes, ext: str) -> StoredImage:
    """Original speichern und WebP-Fassungen erzeugen.

    Scheitert die Verarbeitung, werden die Dateien entfernt und der Fehler weitergereicht.
    """
    image_id = uuid.uuid4()
    originals_dir, _ = _recipe_dirs(recipe_id)
    original_path = originals_dir / f"{image_id}{ext}"
    original_path.write_bytes(content)
    return _process_original(recipe_id, image_id, original_path)


def store_image_stream(recipe_id: uuid.UUID, image_id: uuid.UUID, src: BinaryIO) -> StoredImage:
    """Bild aus einem Datenstrom ablegen (Import), Endung nach dem erkannten Format.

    Der Strom wird blockweise kopiert, nie ganz in den Speicher gelesen. Die Endung kommt
    aus dem Inhalt (Pillow), nicht aus einem Dateinamen; andere Formate als
    ``ALLOWED_MIME`` werden abgelehnt (``ValueError``). Scheitert etwas, bleiben keine
    Dateien zurück.
    """
    originals_dir, _ = _recipe_dirs(recipe_id)
    staging = originals_dir / f"{image_id}.import"
    try:
        with staging.open("wb") as out:
            shutil.copyfileobj(src, out, COPY_CHUNK)
        with PILImage.open(staging) as probe:
            _check_pixels(probe)
            fmt = (probe.format or "").upper()
        if fmt not in FORMAT_EXTENSIONS:
            raise ValueError(f"Bildformat nicht unterstützt: {fmt or 'unbekannt'}")
        original_path = staging.replace(originals_dir / f"{image_id}{FORMAT_EXTENSIONS[fmt]}")
    except BaseException:
        _unlink(staging)
        raise
    return _process_original(recipe_id, image_id, original_path)


def _process_original(
    recipe_id: uuid.UUID, image_id: uuid.UUID, original_path: Path
) -> StoredImage:
    """WebP-Fassung und Thumbnail zum abgelegten Original erzeugen."""
    originals_dir, thumbs_dir = _recipe_dirs(recipe_id)
    webp_name = f"{image_id}.webp"
    thumb_path = thumbs_dir / webp_name
    optimised_path = originals_dir / webp_name

    try:
        process_image(original_path, thumb_path, optimised_path)
    except Exception:
        for path in (original_path, thumb_path, optimised_path):
            _unlink(path)
        raise

    return StoredImage(
        image_id=image_id,
        base_name=original_path.name,
        file_path=str(optimised_path.relative_to(UPLOAD_DIR)),
        thumbnail_path=str(thumb_path.relative_to(UPLOAD_DIR)),
    )


async def next_sort_order(recipe_id: uuid.UUID, kind: ImageKind, db: AsyncSession) -> int:
    """Nächste ``sort_order`` je Rezept und Bildart (Vorlagen verschieben keine Fotos)."""
    result = await db.execute(
        select(func.coalesce(func.max(RecipeImage.sort_order), -1)).where(
            RecipeImage.recipe_id == recipe_id, RecipeImage.kind == kind
        )
    )
    return result.scalar() + 1


# ---------------------------------------------------------------------------
# Löschen: Fehler werden geloggt, nicht geworfen (die DB-Zeilen sind dann schon weg)
# ---------------------------------------------------------------------------


def _unlink(path: Path) -> None:
    try:
        path.unlink(missing_ok=True)
    except OSError as e:
        log.warning("Bilddatei nicht gelöscht: %s (%s)", path, e)


def delete_image_files(img: RecipeImage) -> None:
    """Optimiertes Bild, Thumbnail und Original eines Bildes von der Platte löschen."""
    for rel_path in (img.file_path, img.thumbnail_path):
        if rel_path:
            _unlink(UPLOAD_DIR / rel_path)
    originals_dir = UPLOAD_DIR / str(img.recipe_id) / "originals"
    if originals_dir.is_dir():
        for f in originals_dir.glob(f"{img.id}.*"):
            _unlink(f)


def delete_recipe_files(recipe_id: uuid.UUID) -> None:
    """Alle Bilddateien eines Rezepts löschen (nach dem Löschen der DB-Zeilen)."""

    def _log_error(_func: object, path: str, exc: BaseException) -> None:
        if not isinstance(exc, FileNotFoundError):
            log.warning("Bilddatei nicht gelöscht: %s (%s)", path, exc)

    recipe_dir = UPLOAD_DIR / str(recipe_id)
    if recipe_dir.exists():
        shutil.rmtree(recipe_dir, onexc=_log_error)
