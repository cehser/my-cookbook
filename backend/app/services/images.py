"""Bilddateien: Verarbeitung (WebP + Thumbnail), Ablage, Download und Löschen.

Ablage je Rezept unter ``UPLOAD_DIR/<recipe_id>/``: ``originals/<image_id>.<ext>`` (Original),
``originals/<image_id>.webp`` (optimiert) und ``thumbnails/<image_id>.webp``. In der DB stehen
die Pfade von WebP und Thumbnail relativ zu ``UPLOAD_DIR``.
"""

from __future__ import annotations

import asyncio
import io
import ipaddress
import logging
import shutil
import socket
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Literal

import httpx
from PIL import Image as PILImage
from PIL import ImageOps
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.image import IMAGE_KIND_PHOTO, ImageKind, RecipeImage
from app.models.recipe import Recipe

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


def upload_path(rel_path: str) -> Path:
    """Absoluter Pfad zu einem in der DB gespeicherten (relativen) Dateipfad."""
    return UPLOAD_DIR / rel_path


def process_image(src_path: Path, thumb_path: Path, optimised_path: Path) -> None:
    """Generate thumbnail (400px WebP) and optimised version (1200px WebP)."""
    with PILImage.open(src_path) as img:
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
# Download einer Bild-URL (imageurl): SSRF-Schutz, Grenzen, Klartext-Fehler
# ---------------------------------------------------------------------------

# Zeitlimit je Anfrage (Verbinden, Lesen) und für den ganzen Download samt Weiterleitungen
DOWNLOAD_TIMEOUT = 15.0
DOWNLOAD_TOTAL_TIMEOUT = 30.0
MAX_REDIRECTS = 5
# Ohne eigenen User-Agent sendet httpx „python-httpx/…“; manche CDNs sperren das (HTTP 460)
DOWNLOAD_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; my-cookbook/1.0; +https://github.com/cehser/my-cookbook)",
    "Accept": "image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.5",
}

ImageDownloadKind = Literal["no_url", "not_allowed", "unreachable", "not_image", "too_large"]


class ImageDownloadError(Exception):
    """Bild-URL nicht übernommen; ``str(e)`` ist ein Klartext für den Client."""

    def __init__(self, kind: ImageDownloadKind, detail: str) -> None:
        super().__init__(detail)
        self.kind = kind


def _is_public_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """Nur global routbare Unicast-Adressen (kein privates, Loopback-, Link-Local-Netz)."""
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def _checked_url(url: str) -> httpx.URL:
    """URL parsen; nur ``http``/``https`` mit Host."""
    try:
        parsed = httpx.URL(url)
    except (httpx.InvalidURL, TypeError) as e:
        raise ImageDownloadError("not_allowed", "Bild-Link ist keine gültige Adresse") from e
    if parsed.scheme not in ("http", "https") or not parsed.host:
        raise ImageDownloadError("not_allowed", "Bild-Link muss mit http:// oder https:// beginnen")
    return parsed


async def _resolve(host: str, port: int) -> list[str]:
    """Alle Adressen eines Hosts (IP-Literale liefert ``getaddrinfo`` unverändert)."""
    infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [str(info[4][0]).split("%")[0] for info in infos]


def _download_client() -> httpx.AsyncClient:
    """Client ohne automatische Weiterleitungen und ohne Proxy aus der Umgebung."""
    return httpx.AsyncClient(timeout=DOWNLOAD_TIMEOUT, follow_redirects=False, trust_env=False)


async def _public_address(url: httpx.URL) -> str:
    """Host auflösen; alle Adressen müssen öffentlich sein. Liefert die zu verbindende IP.

    Verbunden wird genau mit dieser IP (kein zweites Auflösen, DNS-Rebinding).
    """
    host = url.raw_host.decode("ascii")
    port = url.port or (443 if url.scheme == "https" else 80)
    try:
        addresses = [ipaddress.ip_address(a) for a in await _resolve(host, port)]
    except (OSError, UnicodeError, ValueError) as e:
        raise ImageDownloadError("unreachable", "Bild nicht erreichbar (Server unbekannt)") from e
    if not addresses or not all(_is_public_ip(ip) for ip in addresses):
        raise ImageDownloadError("not_allowed", "Bild-Link zeigt auf eine interne Adresse")
    return str(addresses[0])


async def _get_pinned(client: httpx.AsyncClient, url: httpx.URL) -> httpx.Response:
    """GET auf die geprüfte IP; Host-Header und TLS (SNI, Zertifikat) nennen den Hostnamen."""
    ip = await _public_address(url)
    hostname = url.raw_host.decode("ascii")
    extensions = {"sni_hostname": hostname} if url.scheme == "https" else {}
    request = client.build_request(
        "GET",
        url.copy_with(host=ip),
        headers={**DOWNLOAD_HEADERS, "Host": url.netloc.decode("ascii")},
        extensions=extensions,
    )
    return await client.send(request, stream=True)


async def _read_limited(resp: httpx.Response) -> bytes:
    too_large = ImageDownloadError(
        "too_large", f"Bild ist zu groß (höchstens {settings.max_upload_size_mb} MB)"
    )
    length = resp.headers.get("content-length")
    if length and length.isdigit() and int(length) > MAX_BYTES:
        raise too_large
    chunks: list[bytes] = []
    size = 0
    async for chunk in resp.aiter_bytes():
        size += len(chunk)
        if size > MAX_BYTES:
            raise too_large
        chunks.append(chunk)
    return b"".join(chunks)


async def fetch_image_bytes(url: str) -> bytes:
    """Bild-URL laden: nur ``http(s)``, nur öffentliche Ziele (auch nach jeder Weiterleitung),
    Zeitlimit und Größenlimit wie beim Upload. Fehler als ``ImageDownloadError``.

    Weiterleitungen verfolgt die Funktion selbst und prüft jedes Ziel; Proxys aus der
    Umgebung werden nicht benutzt (``trust_env=False``), sonst wäre die IP-Prüfung wirkungslos.
    """
    current = _checked_url(url)
    try:
        async with asyncio.timeout(DOWNLOAD_TOTAL_TIMEOUT), _download_client() as client:
            for _ in range(MAX_REDIRECTS + 1):
                resp = await _get_pinned(client, current)
                try:
                    if resp.is_redirect:
                        location = resp.headers.get("location", "")
                        current = _checked_url(str(current.join(location)))
                        continue
                    if resp.status_code >= 400:
                        raise ImageDownloadError(
                            "unreachable", f"Bild nicht erreichbar (HTTP {resp.status_code})"
                        )
                    return await _read_limited(resp)
                finally:
                    await resp.aclose()
    except TimeoutError as e:
        raise ImageDownloadError("unreachable", "Bild nicht erreichbar (Zeitüberschreitung)") from e
    except httpx.HTTPError as e:
        raise ImageDownloadError("unreachable", "Bild nicht erreichbar") from e
    raise ImageDownloadError("unreachable", "Bild nicht erreichbar (zu viele Weiterleitungen)")


async def download_and_store_image(
    url: str,
    recipe_id: uuid.UUID,
    db: AsyncSession,
    uploaded_by: uuid.UUID | None = None,
) -> RecipeImage:
    """Bild-URL laden und als Foto des Rezepts ablegen (Zeile per ``flush``).

    Das Format erkennt Pillow am Inhalt, nicht am ``Content-Type`` (Server melden etwa
    ``image/jpg`` oder ``application/octet-stream``). Fehler als ``ImageDownloadError``.
    """
    content = await fetch_image_bytes(url)
    try:
        stored = store_image_stream(recipe_id, uuid.uuid4(), io.BytesIO(content))
    except (ValueError, OSError, PILImage.DecompressionBombError) as e:
        raise ImageDownloadError("not_image", "Unter dem Bild-Link liegt kein Bild") from e

    db_image = RecipeImage(
        id=stored.image_id,
        recipe_id=recipe_id,
        filename=stored.base_name,
        mime_type="image/webp",
        file_path=stored.file_path,
        thumbnail_path=stored.thumbnail_path,
        file_size=len(content),
        sort_order=await next_sort_order(recipe_id, IMAGE_KIND_PHOTO, db),
        kind=IMAGE_KIND_PHOTO,
        uploaded_by=uploaded_by,
    )
    db.add(db_image)
    await db.flush()
    return db_image


def linked_image_url(recipe: Recipe) -> str | None:
    """``imageurl`` des Rezepts, wenn sie ein ``http…``-Link ist (sonst ``None``)."""
    url = (recipe.data or {}).get("imageurl")
    return url if isinstance(url, str) and url.startswith("http") else None


async def adopt_linked_image(
    recipe: Recipe, db: AsyncSession, uploaded_by: uuid.UUID | None = None
) -> RecipeImage:
    """Verlinktes Bild (``imageurl``) als Foto übernehmen und ``imageurl`` leeren.

    Gemeinsam für ``POST /recipes/{id}/image-from-url``, das Speichern und die
    Sammelmigration. Scheitert es, bleibt ``imageurl`` stehen (``ImageDownloadError``).
    """
    url = linked_image_url(recipe)
    if url is None:
        raise ImageDownloadError("no_url", "Rezept hat kein verlinktes Bild")
    img = await download_and_store_image(url, recipe.id, db, uploaded_by=uploaded_by)
    recipe.data = {**(recipe.data or {}), "imageurl": None}
    return img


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
