"""Tags eines Rezepts setzen (Speichern über die API und ZIP-Import)."""

from __future__ import annotations

import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.recipe import Recipe, renew_revision
from app.models.tag import RecipeTag, Tag


async def sync_tags(recipe_id: uuid.UUID, tag_names: list[str], db: AsyncSession) -> None:
    """Alle Tags des Rezepts durch die Liste ersetzen (getrimmt, ohne Duplikate).

    Erneuert die Revision der Rezeptzeile: Tags liegen in einer eigenen Tabelle,
    ``before_update`` auf ``Recipe`` greift dort nicht. ``updated_at`` bleibt.
    """
    recipe = await db.get(Recipe, recipe_id)
    if recipe is not None:
        renew_revision(recipe)
    await db.execute(delete(RecipeTag).where(RecipeTag.recipe_id == recipe_id))

    if not tag_names:
        return

    unique_names = list(dict.fromkeys(name.strip() for name in tag_names if name.strip()))

    for name in unique_names:
        result = await db.execute(select(Tag).where(Tag.name == name))
        tag = result.scalar_one_or_none()
        if tag is None:
            tag = Tag(name=name)
            db.add(tag)
            await db.flush()

        db.add(RecipeTag(recipe_id=recipe_id, tag_id=tag.id))
