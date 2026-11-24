"""Download einer Bild-URL (``imageurl``) und Übernahme als Foto.

SSRF-Schutz (nur öffentliche Ziele, auch nach Weiterleitungen, Verbindung zur
geprüften IP), Zeit- und Größenlimit, Klartext-Fehler. Die Ablage der Dateien
liegt in ``services/images.py``.
"""

from __future__ import annotations

import asyncio
import io
import ipaddress
import logging
import socket
import uuid
from typing import Literal

import httpx
from PIL import Image as PILImage
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.image import IMAGE_KIND_PHOTO, RecipeImage
from app.models.recipe import Recipe
from app.services.images import MAX_BYTES, next_sort_order, store_image_stream

log = logging.getLogger(__name__)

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
