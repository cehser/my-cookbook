"""Nährwerte eines Rezepts per KI schätzen (13.2).

Liegt unter ``/v1/ai/`` statt ``/v1/recipes/``: nginx (``prod.conf``) und der äußere
Reverse-Proxy erlauben dort schon 150 s, ``/api/`` hat das Standard-Timeout von 60 s.
"""

from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import require_editor
from app.database import get_db
from app.models.user import AppUser
from app.recipe_nutrition import fingerprint, ingredient_entries, portions_of, unit_of
from app.routes.recipes import get_recipe_or_404, lock_recipe_or_404, recipe_response
from app.schemas.recipe import RecipeResponse
from app.services.nutrition import estimate_nutrition
from app.services.openai_client import require_openai_key
from app.services.site_settings import get_site_settings

router = APIRouter(prefix="/v1/ai", tags=["ai"])

logger = logging.getLogger(__name__)

CHANGED_DETAIL = "Rezept wurde inzwischen geändert, bitte erneut schätzen."


@router.post(
    "/recipes/{recipe_id}/nutrition",
    response_model=RecipeResponse,
    responses={
        422: {"description": "Rezept ohne Zutaten; `detail` als Klartext."},
        409: {
            "description": (
                "Zutaten oder Portionen wurden während der Schätzung geändert; nichts "
                "gespeichert. `detail` als Klartext."
            )
        },
        502: {"description": "KI-Antwort ungültig oder auch nach Wiederholung unstimmig."},
        503: {"description": "OpenAI-Key fehlt bzw. abgelehnt, Modell nicht verfügbar."},
    },
)
async def estimate_recipe_nutrition(
    recipe_id: uuid.UUID,
    user: AppUser = Depends(require_editor),
    db: AsyncSession = Depends(get_db),
):
    """Schätzt die Nährwerte je Portion, speichert sie in ``data.nutrition`` und antwortet
    wie ``GET /recipes/{id}``. Eine neue Schätzung ersetzt die alte (``stale`` entfällt)."""
    require_openai_key()
    recipe = await get_recipe_or_404(recipe_id, db)
    data = recipe.data or {}
    entries = ingredient_entries(data)
    if not entries:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Rezept ohne Zutaten: nichts zu schätzen."
        )
    basis = fingerprint(data)
    portions = portions_of(data)
    title = recipe.recipe_name
    model = (await get_site_settings(db))["ai_model_text"]
    # Vor dem Rollback übernehmen: Er lässt alle ORM-Objekte der Session verfallen, auch
    # `user`; ein späterer Attributzugriff lüde synchron nach (MissingGreenlet, W.72)
    user_sub = user.oidc_sub
    # Keine offene Transaktion während des KI-Aufrufs (bis 120 s)
    await db.rollback()

    nutrition = await estimate_nutrition(
        model=model,
        title=title,
        portions=portions,
        entries=entries,
        basis=basis,
        unit=unit_of(data),
    )

    # Unter Sperre speichern, nur wenn Zutaten und Portionen noch dieselben sind: Ein PUT
    # während der Schätzung darf nicht überschrieben werden (Muster 12.2)
    recipe = await lock_recipe_or_404(recipe_id, db)
    current = recipe.data or {}
    if fingerprint(current) != basis:
        await db.rollback()
        logger.info("Nährwerte von Rezept %s verworfen: inzwischen geändert", recipe_id)
        raise HTTPException(status.HTTP_409_CONFLICT, CHANGED_DETAIL)
    recipe.data = {**current, "nutrition": nutrition.model_dump()}
    recipe.updated_by = user_sub
    recipe.updated_at = func.now()
    await db.commit()
    await db.refresh(recipe)
    return await recipe_response(recipe, db)
