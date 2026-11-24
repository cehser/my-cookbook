"""Admin-Wartung der Bilder: imageurl migrieren, verwaiste Zeilen und Altlasten bereinigen."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import Select, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import require_admin
from app.database import get_db
from app.models.image import IMAGE_KIND_PHOTO, RecipeImage
from app.models.recipe import Recipe
from app.models.user import AppUser
from app.services import image_download
from app.services import images as image_service

log = logging.getLogger(__name__)
# Tag "images" wie vor dem Herauslösen aus routes/images.py (OpenAPI unverändert)
router = APIRouter(prefix="/v1/admin", tags=["images"])


# ---------------------------------------------------------------------------
# imageurl → backend storage
# ---------------------------------------------------------------------------


def _external_image_filter(stmt: Select) -> Select:
    """Rezepte mit externer Bild-URL (``http…``) und ohne gespeichertes Foto.

    Vorlagen zählen nicht als Bild. Gemeinsam für Zählung und Migration.
    """
    return stmt.where(
        Recipe.data["imageurl"].astext.like("http%"),
        ~Recipe.id.in_(
            select(RecipeImage.recipe_id).where(RecipeImage.kind == IMAGE_KIND_PHOTO).distinct()
        ),
    )


class ExternalImageCount(BaseModel):
    """Anzahl der Rezepte, deren Bild nur verlinkt ist (Kandidaten für ``migrate-images``)."""

    count: int


@router.get("/external-images", response_model=ExternalImageCount)
async def count_external_images(
    db: AsyncSession = Depends(get_db),
    _user: AppUser = Depends(require_admin),
) -> ExternalImageCount:
    """Zählt Rezepte mit externer Bild-URL ohne gespeichertes Foto (nur lesend)."""
    count = await db.scalar(_external_image_filter(select(func.count()).select_from(Recipe)))
    return ExternalImageCount(count=count or 0)


@router.post("/migrate-images")
async def migrate_image_urls(
    db: AsyncSession = Depends(get_db),
    user: AppUser = Depends(require_admin),
):
    """Download all imageurl references and store them as recipe_images.

    Skips recipes that already have at least one stored photo (Vorlagen zählen nicht).

    Je Rezept eine Transaktion (W.58): Übernahme, ``commit``; bei Fehler ``rollback`` und
    weiter. Fortschritt bleibt erhalten, gesperrt ist nur das Rezept in Arbeit. Nach
    ``rollback`` sind alle ORM-Objekte verfallen (W.72): Kandidaten als IDs, Rezept je
    Runde frisch laden, ``user.oidc_sub`` vorher übernehmen.
    """
    user_sub = user.oidc_sub
    candidate_ids = list(
        (await db.scalars(_external_image_filter(select(Recipe.id)).order_by(Recipe.id))).all()
    )
    # Lese-Transaktion beenden, bevor das erste Rezept lädt
    await db.rollback()

    migrated = 0
    failed = 0
    for recipe_id in candidate_ids:
        try:
            recipe = await db.get(Recipe, recipe_id, populate_existing=True)
            if recipe is None or image_download.linked_image_url(recipe) is None:
                # Inzwischen gelöscht oder Link entfernt: kein Kandidat mehr
                await db.rollback()
                continue
            await image_download.adopt_linked_image(recipe, db, user_sub)
            await db.commit()
        except image_download.ImageDownloadError as e:
            await db.rollback()
            log.warning("Bild-Link von Rezept %s nicht übernommen: %s", recipe_id, e)
            failed += 1
        except Exception:
            # Letzter Rückfall: ein einzelnes Rezept bricht den Sammellauf nie ab, auch
            # kein DB-Fehler (der Rollback macht die Session wieder nutzbar)
            await db.rollback()
            log.exception("Bild-Link von Rezept %s nicht übernommen (unerwartet)", recipe_id)
            failed += 1
        else:
            migrated += 1

    return {
        "total_candidates": len(candidate_ids),
        "migrated": migrated,
        "failed": failed,
    }


# ---------------------------------------------------------------------------
# Cleanup orphaned recipe_images (file missing on disk)
# ---------------------------------------------------------------------------


@router.post("/cleanup-images")
async def cleanup_orphaned_images(
    db: AsyncSession = Depends(get_db),
    _user: AppUser = Depends(require_admin),
):
    """Find recipe_images rows whose files no longer exist on disk and delete them."""
    result = await db.execute(select(RecipeImage))
    images = result.scalars().all()

    orphans: list[RecipeImage] = []
    for img in images:
        file_exists = img.file_path and image_service.upload_path(img.file_path).is_file()
        thumb_exists = (
            img.thumbnail_path and image_service.upload_path(img.thumbnail_path).is_file()
        )
        if not file_exists and not thumb_exists:
            await db.execute(delete(RecipeImage).where(RecipeImage.id == img.id))
            orphans.append(img)

    await db.commit()
    # Restliche Dateien (z. B. Original) jeder Bildart erst nach dem Commit
    for img in orphans:
        image_service.delete_image_files(img)

    return {
        "checked": len(images),
        "removed": len(orphans),
        "remaining": len(images) - len(orphans),
    }


# ---------------------------------------------------------------------------
# Strip stale first_image_id from recipe JSONB data
# ---------------------------------------------------------------------------


@router.post("/strip-image-ids")
async def strip_image_ids_from_data(
    db: AsyncSession = Depends(get_db),
    _user: AppUser = Depends(require_admin),
):
    """Remove first_image_id keys that were accidentally saved into recipe.data JSONB."""
    result = await db.execute(
        select(Recipe).where(Recipe.data["first_image_id"].astext.isnot(None))
    )
    recipes = result.scalars().all()

    cleaned = 0
    for recipe in recipes:
        data = dict(recipe.data or {})
        if "first_image_id" in data:
            del data["first_image_id"]
            recipe.data = data
            cleaned += 1

    await db.commit()

    return {"cleaned": cleaned}
