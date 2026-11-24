"""Recipe CRUD routes with fulltext search, pagination, and tag management."""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import can_delete_recipe, require_editor, require_readonly
from app.database import get_db
from app.models.image import IMAGE_KIND_PHOTO, RecipeImage
from app.models.recipe import Recipe, pin_revision, unpin_revision
from app.models.tag import RecipeTag, Tag
from app.models.user import AppUser
from app.recipe_nutrition import storable_data
from app.schemas.recipe import (
    EMPTYING_UPDATE_DETAIL,
    RecipeCreate,
    RecipeListItem,
    RecipeListResponse,
    RecipeResponse,
    RecipeUpdate,
    would_empty_recipe,
)
from app.services.image_download import (
    ImageDownloadError,
    adopt_linked_image,
    adopt_linked_image_on_save,
)
from app.services.images import delete_recipe_files
from app.services.recipe_tags import sync_tags

log = logging.getLogger(__name__)

router = APIRouter(prefix="/v1", tags=["recipes"])

# PostgreSQL-SQLSTATE unique_violation; beim INSERT in recipes nur über den Primärschlüssel
UNIQUE_VIOLATION = "23505"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def get_recipe_or_404(recipe_id: uuid.UUID, db: AsyncSession) -> Recipe:
    result = await db.execute(select(Recipe).where(Recipe.id == recipe_id))
    recipe = result.scalar_one_or_none()
    if recipe is None:
        raise HTTPException(status_code=404, detail="Rezept nicht gefunden")
    return recipe


async def _get_tags_for_recipe(recipe_id: uuid.UUID, db: AsyncSession) -> list[str]:
    result = await db.execute(
        select(Tag.name)
        .join(RecipeTag, RecipeTag.tag_id == Tag.id)
        .where(RecipeTag.recipe_id == recipe_id)
        .order_by(Tag.name)
    )
    return list(result.scalars().all())


async def _get_first_image_id(recipe_id: uuid.UUID, db: AsyncSession) -> uuid.UUID | None:
    result = await db.execute(
        select(RecipeImage.id)
        .where(RecipeImage.recipe_id == recipe_id, RecipeImage.kind == IMAGE_KIND_PHOTO)
        .order_by(RecipeImage.sort_order)
        .limit(1)
    )
    return result.scalar_one_or_none()


def _recipe_to_list_item(
    recipe: Recipe, tags: list[str], first_image_id: uuid.UUID | None = None
) -> RecipeListItem:
    data = recipe.data or {}
    return RecipeListItem(
        id=recipe.id,
        recipe_name=recipe.recipe_name,
        author=data.get("author"),
        subtitle=data.get("subtitle"),
        imageurl=data.get("imageurl"),
        tags=tags,
        first_image_id=first_image_id,
        updated_at=recipe.updated_at,
        created_by=recipe.created_by,
        revision=recipe.revision,
    )


def _recipe_to_response(
    recipe: Recipe, tags: list[str], first_image_id: uuid.UUID | None = None
) -> RecipeResponse:
    return RecipeResponse(
        id=recipe.id,
        recipe_name=recipe.recipe_name,
        data=recipe.data or {},
        tags=tags,
        first_image_id=first_image_id,
        created_by=recipe.created_by,
        updated_by=recipe.updated_by,
        created_at=recipe.created_at,
        updated_at=recipe.updated_at,
        revision=recipe.revision,
    )


async def recipe_response(recipe: Recipe, db: AsyncSession) -> RecipeResponse:
    tags = await _get_tags_for_recipe(recipe.id, db)
    first_image_id = await _get_first_image_id(recipe.id, db)
    return _recipe_to_response(recipe, tags, first_image_id)


async def lock_recipe_or_404(recipe_id: uuid.UUID, db: AsyncSession) -> Recipe:
    """Rezeptzeile bis zum Ende der Transaktion sperren und frisch aus der DB lesen.

    Bewusst bis zum Commit, auch während eines Downloads der ``imageurl`` (bis 30 s):
    Prüfung und Schreiben sind atomar, andere Schreiber desselben Rezepts warten.
    ``FOR NO KEY UPDATE`` (``key_share``): schließt andere bedingte PUTs aus, lässt aber
    FK-Einfügungen (Favoriten, Freigaben, Bilder, Tags; ``FOR KEY SHARE``) durch.

    ``populate_existing``: Die Identity Map (``expire_on_commit=False``) hielte sonst einen
    älteren Stand, gegen den die Revision verglichen würde.
    """
    result = await db.execute(
        select(Recipe)
        .where(Recipe.id == recipe_id)
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )
    recipe = result.scalar_one_or_none()
    if recipe is None:
        raise HTTPException(status_code=404, detail="Rezept nicht gefunden")
    return recipe


# ---------------------------------------------------------------------------
# GET /recipes — List with search, filter, sort, pagination
# ---------------------------------------------------------------------------


@router.get("/recipes", response_model=RecipeListResponse)
async def list_recipes(
    q: str | None = Query(None, description="Volltextsuche (deutsch)"),
    tag: str | None = Query(None, description="Nach Tag filtern"),
    sort: str = Query("updated", description="Sort: updated, name, created"),
    order: str = Query("desc", description="asc oder desc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    user: AppUser = Depends(require_readonly),
    db: AsyncSession = Depends(get_db),
):
    query = select(Recipe)
    count_query = select(func.count()).select_from(Recipe)

    # Fulltext search
    if q and q.strip():
        ts_query = func.plainto_tsquery("german", q.strip())
        query = query.where(Recipe.search_vector.op("@@")(ts_query))
        count_query = count_query.where(Recipe.search_vector.op("@@")(ts_query))

    # Tag filter
    if tag and tag.strip():
        tag_sub = (
            select(RecipeTag.recipe_id)
            .join(Tag, Tag.id == RecipeTag.tag_id)
            .where(Tag.name == tag.strip())
        )
        query = query.where(Recipe.id.in_(tag_sub))
        count_query = count_query.where(Recipe.id.in_(tag_sub))

    # Sorting
    sort_col = {
        "updated": Recipe.updated_at,
        "name": Recipe.recipe_name,
        "created": Recipe.created_at,
    }.get(sort, Recipe.updated_at)

    # Recipe.id als Tie-Breaker, damit offset/limit bei gleichen Werten stabil bleibt
    if order == "asc":
        query = query.order_by(sort_col.asc(), Recipe.id.asc())
    else:
        query = query.order_by(sort_col.desc(), Recipe.id.desc())

    # Count
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0

    # Pagination
    offset = (page - 1) * page_size
    query = query.offset(offset).limit(page_size)

    result = await db.execute(query)
    recipes = result.scalars().all()

    # Fetch tags and first image for each recipe
    items = []
    # Batch fetch first image IDs for all recipes
    recipe_ids = [r.id for r in recipes]
    first_images: dict[uuid.UUID, uuid.UUID] = {}
    if recipe_ids:
        # DISTINCT ON: Foto mit niedrigster sort_order je Rezept; kind-Filter im WHERE,
        # damit eine Vorlage nie das Titelbild verdrängt
        img_result = await db.execute(
            select(RecipeImage.recipe_id, RecipeImage.id)
            .where(RecipeImage.recipe_id.in_(recipe_ids), RecipeImage.kind == IMAGE_KIND_PHOTO)
            .order_by(RecipeImage.recipe_id, RecipeImage.sort_order)
            .ext(distinct_on(RecipeImage.recipe_id))
        )
        for row in img_result:
            first_images[row[0]] = row[1]

    for recipe in recipes:
        tags = await _get_tags_for_recipe(recipe.id, db)
        items.append(_recipe_to_list_item(recipe, tags, first_images.get(recipe.id)))

    return RecipeListResponse(items=items, total=total, page=page, page_size=page_size)


# ---------------------------------------------------------------------------
# GET /recipes/:id — Single recipe
# ---------------------------------------------------------------------------


@router.get("/recipes/{recipe_id}", response_model=RecipeResponse)
async def get_recipe(
    recipe_id: uuid.UUID,
    user: AppUser = Depends(require_readonly),
    db: AsyncSession = Depends(get_db),
):
    recipe = await get_recipe_or_404(recipe_id, db)
    tags = await _get_tags_for_recipe(recipe_id, db)
    first_image_id = await _get_first_image_id(recipe_id, db)
    return _recipe_to_response(recipe, tags, first_image_id)


# ---------------------------------------------------------------------------
# POST /recipes — Create
# ---------------------------------------------------------------------------


@router.post(
    "/recipes",
    response_model=RecipeResponse,
    status_code=201,
    responses={
        409: {
            "description": (
                "Rezept mit dieser `id` existiert bereits; unverändert. Ein Client gleicht "
                "per `GET /recipes/{id}` ab, statt 409 blind als Erfolg zu werten."
            )
        }
    },
)
async def create_recipe(
    body: RecipeCreate,
    user: AppUser = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
):
    data = storable_data(body.data)

    recipe = Recipe(
        recipe_name=body.recipe_name,
        data=data,
        created_by=user.oidc_sub,
        updated_by=user.oidc_sub,
    )
    if body.id is not None:
        recipe.id = body.id
    db.add(recipe)
    # Erster flush = INSERT: Eine ID-Kollision fällt hier auf, vor Bild-Download und Tags.
    # Kein Vorab-SELECT, damit auch gleichzeitige Anfragen sicher 409 bekommen.
    try:
        await db.flush()
    except IntegrityError as err:
        await db.rollback()
        if body.id is not None and getattr(err.orig, "sqlstate", None) == UNIQUE_VIOLATION:
            raise HTTPException(
                status_code=409, detail=f"Rezept mit ID {body.id} existiert bereits"
            ) from err
        raise

    # Verlinktes Bild übernehmen (mit Foto: Link leeren, kein Download)
    await adopt_linked_image_on_save(recipe, db, user.oidc_sub)

    if body.tags:
        await sync_tags(recipe.id, body.tags, db)

    await db.commit()
    await db.refresh(recipe)

    tags = await _get_tags_for_recipe(recipe.id, db)
    first_image_id = await _get_first_image_id(recipe.id, db)
    return _recipe_to_response(recipe, tags, first_image_id)


# ---------------------------------------------------------------------------
# PUT /recipes/:id — Update
# ---------------------------------------------------------------------------


def _log_revision(event: str, recipe: Recipe, body: RecipeUpdate, user: AppUser) -> None:
    """Eine Logzeile je 409 bzw. Wiederholung des bedingten PUT (W.74, Messung O5).

    Nur IDs, Revisionen, Zeitabstand und ``sub[:8]``; keine Inhalte, kein Name, keine E-Mail.
    ``last_writer`` vergleicht ``updated_by`` mit dem anfragenden Nutzer, ausgegeben wird
    nur das Ergebnis. Muss vor ``rollback()`` laufen (Attribute verfallen danach).
    """
    if recipe.updated_by is None:
        writer = "unbekannt"
    elif recipe.updated_by == user.oidc_sub:
        writer = "eigenes_geraet"
    else:
        writer = "anderer_nutzer"
    age_s = round((datetime.now(UTC) - recipe.updated_at).total_seconds())
    log.info(
        "%s recipe=%s base=%s revision=%s server=%s last_writer=%s age_s=%d user=%s",
        event,
        recipe.id,
        body.base_revision,
        body.revision,
        recipe.revision,
        writer,
        age_s,
        str(user.oidc_sub)[:8],
    )


@router.put(
    "/recipes/{recipe_id}",
    response_model=RecipeResponse,
    responses={
        422: {
            "description": (
                "Validierungsfehler, oder `data` nähme einem Rezept mit Inhalt sowohl "
                "Zutaten als auch Schritte (z. B. eine Listenzeile zurückgeschrieben). "
                "Rezept, Tags und `updated_at` bleiben unverändert. Ebenso `base_revision` "
                "ohne `revision` oder beide gleich."
            )
        },
        409: {
            "description": (
                "Nur mit `base_revision`: Das Rezept steht inzwischen auf einer anderen "
                "Revision (weder `base_revision` noch `revision`). Nichts geändert. `detail`: "
                '`{"code": "conflict", "current": <RecipeResponse>}` mit der aktuellen Fassung.'
            )
        },
    },
)
async def update_recipe(
    recipe_id: uuid.UUID,
    body: RecipeUpdate,
    user: AppUser = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
):
    if body.base_revision is None:
        # Unbedingt wie vor 12.2 (alte PWA-Stände); die neue Revision setzt `before_update`
        recipe = await get_recipe_or_404(recipe_id, db)
    else:
        # Bedingt (K-B): unter Sperre bis zum Commit, vor jeder Änderung und jedem Download
        recipe = await lock_recipe_or_404(recipe_id, db)
        if recipe.revision == body.revision:
            # Wiederholung (Antwort ging verloren): aktueller Stand, keine zweite Änderung
            response = await recipe_response(recipe, db)
            _log_revision("revision_replay", recipe, body, user)  # vor rollback() (W.72)
            await db.rollback()
            return response
        if recipe.revision != body.base_revision:
            current = await recipe_response(recipe, db)
            _log_revision("revision_conflict", recipe, body, user)
            await db.rollback()
            raise HTTPException(
                status_code=409,
                detail={"code": "conflict", "current": current.model_dump(mode="json")},
            )

    # Vor jeder Änderung am Objekt prüfen: PUT ersetzt `data`, ein Merge gibt es nicht
    # `nutrition.stale` immer neu, nie aus dem Body (13.2)
    new_data = storable_data(body.data, recipe.data, update=True) if body.data is not None else None
    if new_data is not None and would_empty_recipe(recipe.data, new_data):
        raise HTTPException(status_code=422, detail=EMPTYING_UPDATE_DETAIL)

    try:
        if body.base_revision is not None and body.revision is not None:
            # Auch ohne inhaltliche Änderung: Die Wiederholung erkennt der Server daran
            pin_revision(recipe, body.revision)

        if body.recipe_name is not None:
            recipe.recipe_name = body.recipe_name
        if new_data is not None:
            recipe.data = new_data

        recipe.updated_by = user.oidc_sub
        recipe.updated_at = func.now()

        # Verlinktes Bild übernehmen (mit Foto: Link leeren, kein Download)
        await adopt_linked_image_on_save(recipe, db, user.oidc_sub)

        if body.tags is not None:
            await sync_tags(recipe_id, body.tags, db)

        await db.commit()
    finally:
        unpin_revision(recipe)
    await db.refresh(recipe)

    return await recipe_response(recipe, db)


# ---------------------------------------------------------------------------
# POST /recipes/:id/image-from-url — verlinktes Bild übernehmen
# ---------------------------------------------------------------------------


@router.post(
    "/recipes/{recipe_id}/image-from-url",
    response_model=RecipeResponse,
    responses={
        422: {
            "description": (
                "Kein verlinktes Bild (`imageurl` ohne http-Link), Ziel nicht erlaubt "
                "(internes Netz), kein Bild oder zu groß; `detail` als Klartext. "
                "`imageurl` bleibt."
            )
        },
        409: {
            "description": (
                "Rezept hat schon ein Foto (auch durch eine gleichzeitige Anfrage) oder der "
                "Link wurde während des Downloads geändert; nichts abgelegt, `imageurl` "
                "bleibt bzw. wie geändert. `detail` als Klartext."
            )
        },
        502: {"description": "Bild nicht erreichbar; `detail` als Klartext, `imageurl` bleibt."},
    },
)
async def adopt_recipe_image(
    recipe_id: uuid.UUID,
    user: AppUser = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
):
    """Lädt ``data.imageurl`` herunter, speichert es als Foto und leert ``imageurl``."""
    recipe = await get_recipe_or_404(recipe_id, db)
    try:
        await adopt_linked_image(recipe, db, user.oidc_sub)
    except ImageDownloadError as e:
        await db.rollback()
        log.info("Bild-Link von Rezept %s nicht übernommen: %s", recipe_id, e)
        status = {
            "unreachable": 502,
            "has_photo": 409,
            "link_changed": 409,
            "gone": 404,
        }.get(e.kind, 422)
        raise HTTPException(status_code=status, detail=str(e)) from e

    recipe.updated_by = user.oidc_sub
    recipe.updated_at = func.now()
    await db.commit()
    await db.refresh(recipe)

    tags = await _get_tags_for_recipe(recipe_id, db)
    first_image_id = await _get_first_image_id(recipe_id, db)
    return _recipe_to_response(recipe, tags, first_image_id)


# ---------------------------------------------------------------------------
# DELETE /recipes/:id — Admin only
# ---------------------------------------------------------------------------


@router.delete("/recipes/{recipe_id}", status_code=204)
async def delete_recipe(
    recipe_id: uuid.UUID,
    user: AppUser = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
):
    recipe = await get_recipe_or_404(recipe_id, db)
    if not can_delete_recipe(user, recipe.created_by):
        raise HTTPException(
            status_code=403, detail="Nur eigene Rezepte löschen (Rolle Verwalten: alle)"
        )
    await db.delete(recipe)
    await db.commit()
    # Bildzeilen löscht die DB per CASCADE, die Dateien erst nach erfolgreichem Commit
    delete_recipe_files(recipe_id)


# ---------------------------------------------------------------------------
# Tags
# ---------------------------------------------------------------------------


@router.post("/recipes/{recipe_id}/tags", response_model=list[str])
async def set_recipe_tags(
    recipe_id: uuid.UUID,
    tags: list[str],
    user: AppUser = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
):
    await get_recipe_or_404(recipe_id, db)
    await sync_tags(recipe_id, tags, db)
    await db.commit()
    return await _get_tags_for_recipe(recipe_id, db)
