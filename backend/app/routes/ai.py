"""AI proxy routes – keeps OpenAI API key server-side.

Das Modell kommt aus den Site-Einstellungen (Admin), nie vom Client. Die Antwort
wird per Structured Outputs gegen ``AIRecipe`` erzwungen und validiert.
"""

from __future__ import annotations

import asyncio
import base64
import logging
import re
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from pydantic import BaseModel, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import require_editor
from app.database import get_db
from app.models.user import AppUser
from app.schemas.ai import AIImportResponse, AIRecipe
from app.services.image_download import FetchedPage, ImageDownloadError, fetch_page_html
from app.services.openai_client import get_client, openai_errors, require_openai_key
from app.services.page_image import ai_image_in_input, choose_image
from app.services.site_settings import get_site_settings

router = APIRouter(prefix="/v1/ai", tags=["ai"])

logger = logging.getLogger(__name__)

# Bildgrenzen. MAX_TOTAL_MB entspricht client_max_body_size für /api/v1/ai/ in
# prod.conf (Multipart-Overhead ist klein gegen die Reserve der Bilder).
MAX_IMAGE_MB = 10
MAX_TOTAL_MB = 20
MAX_PAGES = 10
MAX_OUTPUT_TOKENS = 8000

# ---------------------------------------------------------------------------
# System prompt – Datei im Image (backend/prompts), versioniert mit dem Schema
# ---------------------------------------------------------------------------

_PROMPT_PATH = Path(__file__).resolve().parents[2] / "prompts" / "system_prompt.md"


def _load_system_prompt() -> str:
    # Fehlt die Datei, ist das Image kaputt: lieber nicht starten als mit
    # einem stillen, schwächeren Ersatz-Prompt zu laufen.
    return _PROMPT_PATH.read_text(encoding="utf-8").strip()


SYSTEM_PROMPT = _load_system_prompt()


# ---------------------------------------------------------------------------
# Shared extraction
# ---------------------------------------------------------------------------


def _unusable_answer() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail="Die KI-Antwort war unvollständig oder ungültig. Bitte erneut versuchen.",
    )


async def _extract_recipe(
    model: str, user_input: str | list[dict[str, Any]], *, web_search: bool = False
) -> AIImportResponse:
    client = get_client()
    kwargs: dict[str, Any] = {}
    if web_search:
        kwargs["tools"] = [{"type": "web_search"}]

    try:
        with openai_errors(model):
            response = await client.responses.parse(
                model=model,
                instructions=SYSTEM_PROMPT,
                input=user_input,
                text_format=AIRecipe,
                max_output_tokens=MAX_OUTPUT_TOKENS,
                **kwargs,
            )
    except ValidationError as exc:
        # openai validiert das Schema schon in parse(); das ist kein OpenAIError.
        logger.warning("Antwort passt nicht zum Rezeptschema (Modell %s): %s", model, exc)
        raise _unusable_answer() from exc

    recipe = response.output_parsed
    if response.status != "completed" or recipe is None:
        logger.warning(
            "Keine auswertbare Antwort (Modell %s, Status %s, %s)",
            model,
            response.status,
            response.incomplete_details,
        )
        raise _unusable_answer()
    return AIImportResponse(recipe=recipe, model=model)


# ---------------------------------------------------------------------------
# Text / URL → Recipe
# ---------------------------------------------------------------------------


class AITextRequest(BaseModel):
    text: str


_URL_PATTERN = re.compile(r"^\s*https?://\S+\s*$", re.IGNORECASE)


def _host(url: str) -> str:
    """Host fürs Log: ohne Zugangsdaten (``user:pass@``), Port und Pfad."""
    try:
        return urlsplit(url).hostname or "?"
    except ValueError:  # etwa „http://[::1“
        return "?"


async def _load_page(url: str) -> FetchedPage | None:
    """Seite selbst abrufen (SSRF-geschützt); jeder Fehler nur im Log, dann ``None``."""
    host = _host(url)
    started = time.monotonic()
    try:
        page = await fetch_page_html(url)
    except ImageDownloadError as e:
        logger.warning(
            "Seitenabruf %s gescheitert: %s (HTTP %s, %.1f s)",
            host,
            e.kind,
            e.status or "-",
            time.monotonic() - started,
        )
        return None
    except Exception:
        # Letzter Rückfall: Der Import scheitert nie am eigenen Seitenabruf
        logger.exception("Seitenabruf %s gescheitert (unerwartet)", host)
        return None
    logger.info(
        "Seitenabruf %s: %d Zeichen, %.1f s",
        host,
        len(page.html),
        time.monotonic() - started,
    )
    return page


async def _import_url(model: str, url: str) -> AIImportResponse:
    """URL-Import: OpenAI (Websuche) und eigener Seitenabruf laufen parallel; das Bild
    kommt nach der Rangfolge in ``page_image.choose_image``."""
    page_task = asyncio.create_task(_load_page(url))
    try:
        result = await _extract_recipe(model, url, web_search=True)
    except BaseException:
        page_task.cancel()
        raise
    page = await page_task
    recipe = result.recipe
    try:
        # Parsen bis 3 MB dauert bis zu Sekunden: nicht im Event-Loop (ein Worker)
        image, source = await asyncio.to_thread(
            choose_image, recipe.imageurl, page.html if page else None, page.url if page else url
        )
    except Exception:
        # choose_image fängt selbst; letzter Rückfall: der Import scheitert nie am Bild
        logger.exception("Bildwahl %s gescheitert (unerwartet)", _host(url))
        image, source = None, None
    logger.info(
        "Bildquelle %s: %s (KI-Link %s)",
        _host(url),
        source or "keine",
        "ja" if recipe.imageurl else "nein",
    )
    recipe.imageurl = image
    return AIImportResponse(recipe=recipe, model=result.model, image_source=source)


@router.post("/import", response_model=AIImportResponse)
async def ai_import_text(
    body: AITextRequest,
    _user: AppUser = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
):
    """Extract a recipe from text, or from a web page if the text is a single URL."""
    require_openai_key()
    text = body.text.strip()
    if not text:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Kein Text übergeben.")

    model = (await get_site_settings(db))["ai_model_text"]
    if _URL_PATTERN.match(text):
        return await _import_url(model, text)
    result = await _extract_recipe(model, text)
    # Text bzw. eingefügtes HTML (W.69): KI-Link nur, wenn er wörtlich darin steht
    image = ai_image_in_input(result.recipe.imageurl, text)
    result.recipe.imageurl = image
    result.image_source = "ai" if image else None
    return result


# ---------------------------------------------------------------------------
# Image → Recipe (Vision)
# ---------------------------------------------------------------------------


@router.post("/import/image", response_model=AIImportResponse)
async def ai_import_image(
    files: list[UploadFile] = File(default=[]),
    _user: AppUser = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
):
    """Extract one recipe from 1–MAX_PAGES photos (pages in order)."""
    require_openai_key()

    if not files:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Kein Bild übergeben.",
        )
    if len(files) > MAX_PAGES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Zu viele Seiten. Maximum: {MAX_PAGES}",
        )

    images: list[dict[str, Any]] = []
    total = 0
    for file in files:
        if not file.content_type or not file.content_type.startswith("image/"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Nur Bilddateien erlaubt.",
            )
        content = await file.read()
        if len(content) > MAX_IMAGE_MB * 1024 * 1024:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"Bild zu groß. Maximum: {MAX_IMAGE_MB} MB je Bild",
            )
        total += len(content)
        if total > MAX_TOTAL_MB * 1024 * 1024:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"Bilder zu groß. Maximum: {MAX_TOTAL_MB} MB gesamt",
            )
        b64 = base64.b64encode(content).decode("ascii")
        images.append(
            {
                "type": "input_image",
                "image_url": f"data:{file.content_type};base64,{b64}",
                "detail": "high",
            }
        )

    if len(images) == 1:
        intro = "Bitte extrahiere das Rezept aus diesem Bild."
    else:
        intro = (
            f"Bitte extrahiere das Rezept aus diesen {len(images)} Bildern. "
            "Es sind die Seiten eines einzigen Rezepts, in Lesereihenfolge."
        )

    model = (await get_site_settings(db))["ai_model_image"]
    return await _extract_recipe(
        model,
        [{"role": "user", "content": [{"type": "input_text", "text": intro}, *images]}],
    )
