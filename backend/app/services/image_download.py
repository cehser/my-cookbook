"""Download einer Bild-URL (``imageurl``) und Übernahme als Foto; dazu der Abruf
einer Rezeptseite beim KI-Import einer URL (``fetch_page_html``, W.65).

SSRF-Schutz (nur öffentliche Ziele, auch nach Weiterleitungen, Verbindung zur
geprüften IP), Zeit- und Größenlimit, Klartext-Fehler. Bild und Seite teilen sich
den Abruf (``_fetch``), nur Kopfzeilen, Grenzen und Prüfung der Antwort sind
verschieden. Die Ablage der Dateien liegt in ``services/images.py``.
"""

from __future__ import annotations

import asyncio
import io
import ipaddress
import logging
import socket
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from email.message import Message
from typing import Literal

import httpx
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session, SessionTransaction

from app.config import settings
from app.models.image import IMAGE_KIND_PHOTO, RecipeImage
from app.models.recipe import Recipe
from app.services.images import (
    MAX_BYTES,
    delete_image_files,
    next_sort_order,
    store_image_stream,
)

log = logging.getLogger(__name__)

# Zeitlimit je Anfrage (Verbinden, Lesen) und für den ganzen Download samt Weiterleitungen
DOWNLOAD_TIMEOUT = 15.0
DOWNLOAD_TOTAL_TIMEOUT = 30.0
MAX_REDIRECTS = 5
# Ohne eigenen User-Agent sendet httpx „python-httpx/…“; manche CDNs sperren das (HTTP 460)
DOWNLOAD_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; my-cookbook/1.0; +https://github.com/cehser/my-cookbook)",
    "Accept": "image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.5",
    # Unkomprimiert: Sonst entpackte httpx gzip, bevor das Größenlimit greifen kann
    "Accept-Encoding": "identity",
}
# Rezeptseite (W.65): eigenes, knapperes Zeitbudget (läuft parallel zum OpenAI-Aufruf)
# und eigene Größengrenze; JSON-LD und og:image stehen meist weit vorne
PAGE_TOTAL_TIMEOUT = 10.0
PAGE_MAX_BYTES = 3 * 1024 * 1024
PAGE_HEADERS = {
    **DOWNLOAD_HEADERS,
    "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
}
_HTML_TYPES = ("text/html", "application/xhtml+xml")
# IPv6 mit IPv4 im letzten Viertel: NAT64 (RFC 6052) und IPv4-kompatibel (::a.b.c.d,
# veraltet). Lokales NAT64-Präfix (RFC 8215) und Site-Local sind immer intern.
_NAT64_WELL_KNOWN = ipaddress.IPv6Network("64:ff9b::/96")
_IPV4_COMPATIBLE = ipaddress.IPv6Network("::/96")
_NAT64_LOCAL = ipaddress.IPv6Network("64:ff9b:1::/48")
_SITE_LOCAL = ipaddress.IPv6Network("fec0::/10")

ImageDownloadKind = Literal[
    "no_url",
    "has_photo",
    "link_changed",
    "gone",
    "not_allowed",
    "unreachable",
    "not_image",
    "too_large",
    "not_html",
]
# Klartext für 409 (``has_photo``): Das Foto gewinnt, die ``imageurl`` bleibt dort stehen
HAS_PHOTO_DETAIL = "Rezept hat schon ein Foto."
# Klartext für 409 (``link_changed``): Ein PUT hat den Link während des Downloads geändert
LINK_CHANGED_DETAIL = "Bild-Link wurde inzwischen geändert."


class ImageDownloadError(Exception):
    """Bild-URL nicht übernommen; ``str(e)`` ist ein Klartext für den Client.

    ``status``: HTTP-Status der Antwort, wenn sie scheiterte (für das Log).
    """

    def __init__(self, kind: ImageDownloadKind, detail: str, status: int | None = None) -> None:
        super().__init__(detail)
        self.kind = kind
        self.status = status


def _is_public_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """Nur global routbare Unicast-Adressen (kein privates, Loopback-, Link-Local-Netz).

    IPv6 mit eingebetteter IPv4 (mapped, NAT64, IPv4-kompatibel, 6to4) zählt nach dieser
    IPv4; Site-Local und das lokale NAT64-Präfix sind intern.
    """
    if isinstance(ip, ipaddress.IPv6Address):
        if ip in _SITE_LOCAL or ip in _NAT64_LOCAL:
            return False
        embedded = ip.ipv4_mapped or ip.sixtofour
        if embedded is None and (ip in _NAT64_WELL_KNOWN or ip in _IPV4_COMPATIBLE):
            embedded = ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)
        if embedded is not None:
            return _is_public_ip(embedded)
    return ip.is_global and not ip.is_multicast


def _checked_url(url: str | httpx.URL, location: str | None = None) -> httpx.URL:
    """URL parsen (mit ``location``: relativ dazu auflösen, Weiterleitung); nur
    ``http``/``https`` mit Host. Ungültiges (auch ``httpx.InvalidURL``) → ``not_allowed``."""
    try:
        parsed = httpx.URL(url)
        if location is not None:
            parsed = parsed.join(location)
    except (httpx.InvalidURL, TypeError, ValueError) as e:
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


async def _public_addresses(url: httpx.URL) -> list[str]:
    """Host auflösen; alle Adressen müssen öffentlich sein. Liefert sie in der Reihenfolge
    von ``getaddrinfo``, ohne Dubletten.

    Verbunden wird nur mit diesen IPs (kein zweites Auflösen, DNS-Rebinding).
    """
    host = url.raw_host.decode("ascii")
    port = url.port or (443 if url.scheme == "https" else 80)
    try:
        addresses = [ipaddress.ip_address(a) for a in await _resolve(host, port)]
    except (OSError, UnicodeError, ValueError) as e:
        raise ImageDownloadError("unreachable", "Bild nicht erreichbar (Server unbekannt)") from e
    if not addresses or not all(_is_public_ip(ip) for ip in addresses):
        raise ImageDownloadError("not_allowed", "Bild-Link zeigt auf eine interne Adresse")
    return list(dict.fromkeys(str(ip) for ip in addresses))


async def _get_pinned(
    client: httpx.AsyncClient, url: httpx.URL, base_headers: dict[str, str] = DOWNLOAD_HEADERS
) -> httpx.Response:
    """GET auf eine geprüfte IP; Host-Header und TLS (SNI, Zertifikat) nennen den Hostnamen.

    Die Adressen werden der Reihe nach versucht (wie ``socket.create_connection``): Ohne
    IPv6 im Container scheitert die erste (AAAA), die nächste (IPv4) kann gelingen.
    """
    hostname = url.raw_host.decode("ascii")
    extensions = {"sni_hostname": hostname} if url.scheme == "https" else {}
    headers = {**base_headers, "Host": url.netloc.decode("ascii")}
    last_error: httpx.TransportError | None = None
    for ip in await _public_addresses(url):
        request = client.build_request(
            "GET", url.copy_with(host=ip), headers=headers, extensions=extensions
        )
        try:
            return await client.send(request, stream=True)
        except (httpx.ConnectError, httpx.ConnectTimeout) as e:
            last_error = e
        except httpx.RemoteProtocolError as e:
            # httpx baut auch ohne follow_redirects das nächste Ziel und meldet eine
            # ungültige Location so (Text aus httpx._client._redirect_url, httpx 0.28)
            if str(e).startswith("Invalid URL in location header"):
                raise ImageDownloadError(
                    "not_allowed", "Bild-Link leitet auf eine ungültige Adresse weiter"
                ) from e
            raise
    assert last_error is not None  # _public_addresses liefert nie eine leere Liste
    raise last_error


async def _read_limited(resp: httpx.Response, max_bytes: int, too_large_detail: str) -> bytes:
    """Antwort lesen, höchstens ``max_bytes`` (per ``Content-Length`` und beim Lesen)."""
    too_large = ImageDownloadError("too_large", too_large_detail)
    length = resp.headers.get("content-length")
    if length and length.isdigit() and int(length) > max_bytes:
        raise too_large
    chunks: list[bytes] = []
    size = 0
    async for chunk in resp.aiter_bytes():
        size += len(chunk)
        if size > max_bytes:
            raise too_large
        chunks.append(chunk)
    return b"".join(chunks)


async def _fetch[T](
    url: str,
    *,
    headers: dict[str, str],
    total_timeout: float,
    read: Callable[[httpx.Response, httpx.URL], Awaitable[T]],
) -> T:
    """Gemeinsamer Abruf von Bild und Seite: nur ``http(s)``, nur öffentliche Ziele (auch
    nach jeder Weiterleitung), Gesamtzeitlimit. ``read`` prüft und liest die endgültige
    Antwort (mit ihrer URL). Fehler als ``ImageDownloadError``.

    Weiterleitungen verfolgt die Funktion selbst und prüft jedes Ziel; Proxys aus der
    Umgebung werden nicht benutzt (``trust_env=False``), sonst wäre die IP-Prüfung wirkungslos.
    """
    current = _checked_url(url)
    try:
        async with asyncio.timeout(total_timeout), _download_client() as client:
            for _ in range(MAX_REDIRECTS + 1):
                resp = await _get_pinned(client, current, headers)
                try:
                    if resp.is_redirect:
                        current = _checked_url(current, resp.headers.get("location", ""))
                        continue
                    if resp.status_code >= 400:
                        raise ImageDownloadError(
                            "unreachable",
                            f"Bild nicht erreichbar (HTTP {resp.status_code})",
                            status=resp.status_code,
                        )
                    return await read(resp, current)
                finally:
                    await resp.aclose()
    except TimeoutError as e:
        raise ImageDownloadError("unreachable", "Bild nicht erreichbar (Zeitüberschreitung)") from e
    except httpx.HTTPError as e:
        raise ImageDownloadError("unreachable", "Bild nicht erreichbar") from e
    raise ImageDownloadError("unreachable", "Bild nicht erreichbar (zu viele Weiterleitungen)")


async def fetch_image_bytes(url: str) -> bytes:
    """Bild-URL laden (``_fetch``), Größenlimit wie beim Upload."""

    async def _read(resp: httpx.Response, _url: httpx.URL) -> bytes:
        detail = f"Bild ist zu groß (höchstens {settings.max_upload_size_mb} MB)"
        return await _read_limited(resp, MAX_BYTES, detail)

    return await _fetch(
        url, headers=DOWNLOAD_HEADERS, total_timeout=DOWNLOAD_TOTAL_TIMEOUT, read=_read
    )


@dataclass(frozen=True)
class FetchedPage:
    """Abgerufene Seite; ``url`` ist die nach Weiterleitungen (Basis relativer Links)."""

    html: str
    url: str


def _content_type(resp: httpx.Response) -> tuple[str, str]:
    """MIME-Typ (klein) und Zeichensatz (Vorgabe UTF-8) aus ``Content-Type``."""
    msg = Message()
    msg["content-type"] = resp.headers.get("content-type", "")
    charset = msg.get_param("charset")
    return msg.get_content_type(), charset if isinstance(charset, str) else "utf-8"


async def fetch_page_html(url: str) -> FetchedPage:
    """Rezeptseite laden (``_fetch``, W.65): eigenes Zeitlimit (``PAGE_TOTAL_TIMEOUT``) und
    eigene Größengrenze (``PAGE_MAX_BYTES``), nur ``text/html`` bzw. XHTML (sonst
    ``not_html``). Der Inhalt ist nicht vertrauenswürdig, der Aufrufer parst ihn nur.

    Die Klartexte der Fehler sprechen vom Bild (gemeinsamer Abruf); für die Seite zählen
    nur ``kind`` und ``status`` (Log).
    """

    async def _read(resp: httpx.Response, final: httpx.URL) -> FetchedPage:
        mime, charset = _content_type(resp)
        # Ohne Content-Type gilt text/plain (``Message``-Vorgabe): kein Raten am Inhalt
        if mime not in _HTML_TYPES:
            raise ImageDownloadError("not_html", "Unter dem Link liegt keine Webseite")
        raw = await _read_limited(resp, PAGE_MAX_BYTES, "Seite ist zu groß")
        try:
            html = raw.decode(charset, errors="replace")
        except LookupError:  # unbekannter Zeichensatz aus der Kopfzeile
            html = raw.decode("utf-8", errors="replace")
        return FetchedPage(html=html, url=str(final))

    return await _fetch(url, headers=PAGE_HEADERS, total_timeout=PAGE_TOTAL_TIMEOUT, read=_read)


async def _has_photo(recipe_id: uuid.UUID, db: AsyncSession) -> bool:
    """Hat das Rezept schon ein Foto (Vorlagen zählen nicht, wie ``_external_image_filter``)?

    Ohne Autoflush: Eine noch nicht geschriebene Änderung am Rezept (unbedingter PUT, POST)
    sperrte sonst seine Zeile schon jetzt, also auch während des Downloads. Ausnahme: Der
    bedingte PUT (``base_revision``) hält die Zeile bewusst schon vor dem Download bis zum
    Commit gesperrt (``FOR NO KEY UPDATE``, Rule ``backend-db.md`` „Revision“).
    """
    with db.no_autoflush:
        found = await db.scalar(
            select(RecipeImage.id)
            .where(RecipeImage.recipe_id == recipe_id, RecipeImage.kind == IMAGE_KIND_PHOTO)
            .limit(1)
        )
    return found is not None


async def _lock_recipe(
    recipe_id: uuid.UUID, db: AsyncSession, *, reload: Recipe | None = None
) -> None:
    """Rezeptzeile bis zum Ende der Transaktion sperren (``SELECT … FOR UPDATE``).

    Mit ``reload`` wird das Objekt dabei mit dem Stand in der DB überschrieben
    (``populate_existing``): Ein PUT, der während des Downloads committet hat, ist dann
    sichtbar. Gibt es das Rezept nicht mehr: ``gone``.
    """
    entity = Recipe if reload is not None else Recipe.id
    stmt = select(entity).where(Recipe.id == recipe_id).with_for_update()
    if reload is not None:
        stmt = stmt.execution_options(populate_existing=True)
    if (await db.execute(stmt)).first() is None:
        raise ImageDownloadError("gone", "Rezept nicht gefunden")


def _has_photo_error() -> ImageDownloadError:
    return ImageDownloadError("has_photo", HAS_PHOTO_DETAIL)


def _discard_files_unless_committed(db: AsyncSession, img: RecipeImage) -> None:
    """Dateien löschen, wenn die laufende Transaktion nicht committet (Rollback, Fehler
    in ``sync_tags`` oder ``commit``, Session ohne Commit geschlossen).

    Ohne Commit ist die Zeile nie sichtbar geworden, die Dateien also nie ausgeliefert.
    Gemerkt wird die äußerste Transaktion beim Ablegen; ``after_commit`` feuert nur für
    sie (nicht für Savepoints).
    """
    session = db.sync_session
    root = session.get_transaction()
    state = {"committed": False, "done": False}

    def _after_commit(_session: Session) -> None:
        if not state["done"]:
            state["committed"] = True

    def _after_end(_session: Session, transaction: SessionTransaction) -> None:
        if state["done"] or transaction is not root:
            return
        state["done"] = True
        if not state["committed"]:
            delete_image_files(img)

    event.listen(session, "after_commit", _after_commit)
    event.listen(session, "after_transaction_end", _after_end)


async def download_and_store_image(
    url: str,
    recipe_id: uuid.UUID,
    db: AsyncSession,
    uploaded_by: uuid.UUID | None = None,
    *,
    after_lock: Callable[[], Awaitable[None]] | None = None,
) -> RecipeImage:
    """Bild-URL laden und als Foto des Rezepts ablegen (Zeile per ``flush``), nur
    solange das Rezept kein Foto hat (sonst ``has_photo``).

    Das Format erkennt Pillow am Inhalt, nicht am ``Content-Type`` (Server melden etwa
    ``image/jpg`` oder ``application/octet-stream``). Fehler als ``ImageDownloadError``.

    Gleichzeitigkeit: Geladen wird ohne Sperre (bis 30 s). Erst danach sperrt die Funktion
    die Rezeptzeile bis zum Commit des Aufrufers und prüft erneut (``after_lock`` prüft
    zusätzlich, etwa den neu geladenen Link); hat inzwischen eine andere Anfrage ein Foto
    abgelegt, werden die eben gespeicherten Dateien gelöscht (noch ohne DB-Zeile, also nie
    ausgeliefert). Committet der Aufrufer danach nicht, verschwinden sie ebenso.
    """
    if await _has_photo(recipe_id, db):
        raise _has_photo_error()
    content = await fetch_image_bytes(url)
    try:
        stored = store_image_stream(recipe_id, uuid.uuid4(), io.BytesIO(content))
    except MemoryError:
        raise
    except Exception as e:
        # Pillow wirft je nach Format vieles (OSError, ValueError, EOFError, SyntaxError,
        # struct.error, DecompressionBombError …): alles heißt hier „kein brauchbares Bild“
        raise ImageDownloadError("not_image", "Unter dem Bild-Link liegt kein Bild") from e

    db_image = RecipeImage(
        id=stored.image_id,
        recipe_id=recipe_id,
        filename=stored.base_name,
        mime_type="image/webp",
        file_path=stored.file_path,
        thumbnail_path=stored.thumbnail_path,
        file_size=len(content),
        kind=IMAGE_KIND_PHOTO,
        uploaded_by=uploaded_by,
    )
    try:
        if after_lock is None:
            await _lock_recipe(recipe_id, db)
        else:
            await after_lock()
        if await _has_photo(recipe_id, db):
            raise _has_photo_error()
        db_image.sort_order = await next_sort_order(recipe_id, IMAGE_KIND_PHOTO, db)
        db.add(db_image)
        await db.flush()
    except BaseException:
        # Keine Zeile abgelegt (eine gescheiterte bleibt unsichtbar bis zum Rollback):
        # Die Dateien hat nie jemand gesehen
        delete_image_files(db_image)
        raise
    _discard_files_unless_committed(db, db_image)
    return db_image


def linked_image_url(recipe: Recipe) -> str | None:
    """``imageurl`` des Rezepts, wenn sie ein ``http…``-Link ist (sonst ``None``)."""
    url = (recipe.data or {}).get("imageurl")
    return url if isinstance(url, str) and url.startswith("http") else None


async def adopt_linked_image(
    recipe: Recipe,
    db: AsyncSession,
    uploaded_by: uuid.UUID | None = None,
    *,
    reload: bool = True,
) -> RecipeImage:
    """Verlinktes Bild (``imageurl``) als Foto übernehmen und ``imageurl`` leeren.

    Gemeinsam für ``POST /recipes/{id}/image-from-url``, das Speichern und die
    Sammelmigration. Scheitert es, bleibt ``imageurl`` stehen (``ImageDownloadError``);
    hat das Rezept schon ein Foto, wird nichts geladen (``has_photo``, auch bei
    gleichzeitigen Anfragen, siehe ``download_and_store_image``).

    ``reload`` (Endpunkt, Sammelmigration): Unter der Sperre wird das Rezept neu geladen,
    sonst überschriebe das Leeren der ``imageurl`` einen PUT, der während des Downloads
    committet hat. Ist der Link danach weg oder ein anderer: ``link_changed``, nichts
    abgelegt. Das Speichern lädt nicht neu (``reload=False``): Dort ist das Objekt die
    neue Fassung des Rezepts.
    """
    url = linked_image_url(recipe)
    if url is None:
        raise ImageDownloadError("no_url", "Rezept hat kein verlinktes Bild")

    async def _reload_and_check() -> None:
        await _lock_recipe(recipe.id, db, reload=recipe)
        if linked_image_url(recipe) != url:
            raise ImageDownloadError("link_changed", LINK_CHANGED_DETAIL)

    img = await download_and_store_image(
        url,
        recipe.id,
        db,
        uploaded_by=uploaded_by,
        after_lock=_reload_and_check if reload else None,
    )
    recipe.data = {**(recipe.data or {}), "imageurl": None}
    return img


async def adopt_linked_image_on_save(
    recipe: Recipe, db: AsyncSession, uploaded_by: uuid.UUID | None = None
) -> None:
    """Verlinktes Bild beim Speichern (POST/PUT) übernehmen.

    Hat das Rezept schon ein Foto, gewinnt es: kein Download, ``imageurl`` wird geleert
    (sonst holte ein ↶ oder alter Entwurf das Bild ein zweites Mal). Jeder andere Fehler
    wird nur geloggt, der Link bleibt: Speichern scheitert nie am Bild.
    """
    if linked_image_url(recipe) is None:
        return
    try:
        await adopt_linked_image(recipe, db, uploaded_by, reload=False)
    except ImageDownloadError as e:
        if e.kind != "has_photo":
            log.warning("Bild-Link von Rezept %s nicht übernommen: %s", recipe.id, e)
            return
        recipe.data = {**(recipe.data or {}), "imageurl": None}
        return
    except Exception:
        # Letzter Rückfall: Speichern scheitert nie am Bild, der Link bleibt
        log.exception("Bild-Link von Rezept %s nicht übernommen (unerwartet)", recipe.id)
        return
    # cloud_images (Altbestand) entfällt mit dem gespeicherten Bild
    data = dict(recipe.data or {})
    data.pop("cloud_images", None)
    recipe.data = data
