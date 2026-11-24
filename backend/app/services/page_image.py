"""Rezeptbild einer Webseite beim KI-Import einer URL (W.65), dazu die Prüfung des
KI-Links beim Text- und HTML-Import (W.69, ``ai_image_in_input``).

Rangfolge: JSON-LD ``Recipe.image`` > ``og:image`` (danach ``twitter:image``) aus dem
``<head>`` > ``imageurl`` von OpenAI. Den Link von OpenAI gibt es nur, wenn er wörtlich
im HTML steht (sonst ist er geraten); ohne HTML (Abruf gescheitert) wird er übernommen.

Der Seiteninhalt ist nicht vertrauenswürdig: nur parsen (``html.parser``, ``json``),
kaputte Blöcke überspringen, nie eine Ausnahme nach außen.
"""

from __future__ import annotations

import html as html_lib
import json
import logging
from html.parser import HTMLParser
from typing import Any, Literal
from urllib.parse import urljoin, urlsplit

log = logging.getLogger(__name__)

ImageSource = Literal["jsonld", "og", "ai"]

# Reihenfolge = Rang innerhalb der Meta-Angaben
_META_KEYS = (
    "og:image",
    "og:image:url",
    "og:image:secure_url",
    "twitter:image",
    "twitter:image:src",
)


class _PageParser(HTMLParser):
    """Sammelt JSON-LD-Blöcke (ganze Seite) und Bild-Metaangaben (nur ``<head>``)."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.jsonld: list[str] = []
        self.meta: dict[str, str] = {}
        self._in_jsonld = False
        self._buf: list[str] = []
        self._in_body = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {k.lower(): v or "" for k, v in attrs}
        if tag == "body":
            self._in_body = True
        elif tag == "script" and a.get("type", "").strip().lower() == "application/ld+json":
            self._in_jsonld = True
            self._buf = []
        elif tag == "meta" and not self._in_body:
            key = (a.get("property") or a.get("name") or "").strip().lower()
            content = a.get("content", "").strip()
            if key in _META_KEYS and content:
                self.meta.setdefault(key, content)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag: str) -> None:
        if tag == "script" and self._in_jsonld:
            self.jsonld.append("".join(self._buf))
            self._in_jsonld = False

    def handle_data(self, data: str) -> None:
        if self._in_jsonld:
            self._buf.append(data)


def _is_recipe(node: dict[str, Any]) -> bool:
    types = node.get("@type")
    if not isinstance(types, list):
        types = [types]
    # "Recipe", aber auch "schema:Recipe" oder "https://schema.org/Recipe"
    return any(
        isinstance(t, str) and t.rsplit("/", 1)[-1].rsplit(":", 1)[-1] == "Recipe" for t in types
    )


def _nodes(data: Any) -> list[dict[str, Any]]:
    """Oberste Einträge eines JSON-LD-Blocks: Objekt, Liste und jeweils ``@graph``."""
    items = data if isinstance(data, list) else [data]
    found: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        found.append(item)
        graph = item.get("@graph")
        if isinstance(graph, list):
            found.extend(g for g in graph if isinstance(g, dict))
    return found


def _image_url(node: dict[str, Any]) -> Any:
    return node.get("url") or node.get("contentUrl")


def _image_value(value: Any, by_id: dict[str, dict[str, Any]]) -> str | None:
    """``image`` als Text, Liste (erstes) oder Objekt mit ``url``. Ein Objekt nur mit
    ``@id`` verweist auf einen Eintrag im Dokument (Chefkoch: ``ImageObject`` im
    ``@graph``), dann zählt dessen ``url``; nie ein ``Recipe`` (etwa das eigene).

    Nur eine Listenebene: Tiefer Verschachteltes zählt nicht (ohne Rekursion)."""
    if isinstance(value, list):
        value = value[0] if value else None
    if isinstance(value, dict):
        ref = value.get("@id")
        if not _image_url(value) and isinstance(ref, str):
            target = by_id.get(ref)
            value = target if target is not None and not _is_recipe(target) else {}
        value = _image_url(value)
    return value.strip() if isinstance(value, str) and value.strip() else None


def _absolute(url: str, page_url: str) -> str | None:
    """Gegen die Seiten-URL auflösen; nur ``http(s)`` mit Host."""
    try:
        joined = urljoin(page_url, url)
        parts = urlsplit(joined)
    except ValueError:
        return None
    return joined if parts.scheme in ("http", "https") and parts.netloc else None


def _jsonld_image(blocks: list[str], page_url: str) -> str | None:
    recipes: list[dict[str, Any]] = []
    by_id: dict[str, dict[str, Any]] = {}
    for block in blocks:
        try:
            data = json.loads(block, strict=False)
        except ValueError, RecursionError:
            # kaputter oder zu tief verschachtelter Block: überspringen
            continue
        for node in _nodes(data):
            if isinstance(node.get("@id"), str):
                by_id.setdefault(node["@id"], node)
            if _is_recipe(node):
                recipes.append(node)
    # Mehrere Rezepte: welches Bild gemeint ist, bleibt offen
    if len(recipes) != 1:
        return None
    image = _image_value(recipes[0].get("image"), by_id)
    return _absolute(image, page_url) if image else None


def _meta_image(meta: dict[str, str], page_url: str) -> str | None:
    for key in _META_KEYS:
        if key in meta and (url := _absolute(meta[key], page_url)):
            return url
    return None


def page_image(html: str, page_url: str) -> tuple[str, ImageSource] | None:
    """Bild aus den Seitenangaben: JSON-LD vor ``og:image``/``twitter:image``."""
    parser = _PageParser()
    try:
        parser.feed(html)
        parser.close()
    except Exception:  # html.parser ist tolerant; Rest des Dokuments dann verloren
        log.warning("Seite nicht vollständig lesbar: %s", urlsplit(page_url).hostname)
    if url := _jsonld_image(parser.jsonld, page_url):
        return url, "jsonld"
    if url := _meta_image(parser.meta, page_url):
        return url, "og"
    return None


def link_in_html(link: str, html: str) -> bool:
    """Steht ``link`` wörtlich im HTML? Auch mit Entitäten (``&amp;``) oder als
    JSON-Text mit ``\\/``."""
    if link in html or link.replace("/", "\\/") in html:
        return True
    return link in html_lib.unescape(html)


def ai_image_in_input(ai_url: str | None, content: str) -> str | None:
    """Bild-Link der KI beim Text- und HTML-Import (W.69): nur, wenn er wörtlich in
    der Eingabe steht (wie ``link_in_html``, gilt für Text und HTML gleich) und schon
    absolut ist. Eine Seiten-URL zum Auflösen gibt es nicht, relative Links und alles
    außer ``http(s)`` werden verworfen. Nie eine Ausnahme nach außen."""
    if not ai_url:
        return None
    try:
        if not link_in_html(ai_url, content):
            log.info("Bild-Link der KI nicht in der Eingabe, verworfen")
            return None
        url = _absolute(ai_url, "")
    except Exception:
        log.warning("Bild-Link der KI nicht prüfbar, verworfen", exc_info=True)
        return None
    if url is None:
        log.info("Bild-Link der KI ist keine absolute http(s)-Adresse, verworfen")
    return url


def choose_image(
    ai_url: str | None, html: str | None, page_url: str
) -> tuple[str | None, ImageSource | None]:
    """Bild und Herkunft nach der Rangfolge; ``(None, None)`` ohne Bild.

    Scheitert das Lesen der Seite unerwartet, gibt es kein Bild, auch nicht den
    KI-Link (er ließe sich nicht gegen die Seite prüfen). Der KI-Link wird im HTML
    so gesucht, wie die KI ihn liefert, und gegen die Seite aufgelöst; nur ``http(s)``.
    Läuft synchron und bei großen Seiten spürbar lange: im Thread aufrufen.
    """
    if html is not None:
        try:
            found = page_image(html, page_url)
            if not found and ai_url and not link_in_html(ai_url, html):
                log.info("Bild-Link der KI nicht in der Seite, verworfen")
                return None, None
        except Exception:
            log.warning(
                "Seite %s nicht auswertbar, kein Bild", urlsplit(page_url).hostname, exc_info=True
            )
            return None, None
        if found:
            return found
    if not ai_url:
        return None, None
    url = _absolute(ai_url, page_url)
    if url is None:
        log.info("Bild-Link der KI ist keine http(s)-Adresse, verworfen")
        return None, None
    return url, "ai"
