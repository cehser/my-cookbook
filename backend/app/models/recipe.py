import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Text, event, func
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR, UUID
from sqlalchemy.orm import Mapped, mapped_column, object_session

from app.models.base import Base


class Recipe(Base):
    __tablename__ = "recipes"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=func.gen_random_uuid()
    )
    recipe_name: Mapped[str] = mapped_column(Text, nullable=False)
    data: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.oidc_sub"), nullable=True
    )
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.oidc_sub"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    # Stand des Rezepts für bedingte Änderungen (PUT mit `base_revision`, Migration 009).
    # Neu bei jeder Änderung der Zeile (`_renew_revision`) und der Tags (`sync_tags`)
    revision: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), nullable=False, server_default=func.gen_random_uuid()
    )
    search_vector: Mapped[str | None] = mapped_column(TSVECTOR, nullable=True)

    __table_args__ = (
        Index("idx_recipes_search", "search_vector", postgresql_using="gin"),
        Index("idx_recipes_name", "recipe_name"),
        Index("idx_recipes_data_gin", "data", postgresql_using="gin"),
        Index("idx_recipes_updated", updated_at.desc()),
    )


# Merker am Objekt (keine Spalte): Revision, die ein PUT ausdrücklich gesetzt hat
_PINNED = "_pinned_revision"


def pin_revision(recipe: Recipe, revision: uuid.UUID) -> None:
    """Revision ausdrücklich setzen (PUT mit Basis); gilt bis ``unpin_revision``.

    Der Merker gilt für alle Flushes der Transaktion: Ein PUT flusht mehrmals (Autoflush bei
    der Bildübernahme, ``sync_tags``), jede Änderung danach behält die gesetzte Revision.
    """
    setattr(recipe, _PINNED, revision)
    recipe.revision = revision


def unpin_revision(recipe: Recipe) -> None:
    if hasattr(recipe, _PINNED):
        delattr(recipe, _PINNED)


def renew_revision(recipe: Recipe) -> None:
    """Revision erneuern (bzw. die ausdrücklich gesetzte behalten), etwa nach neuen Tags."""
    recipe.revision = getattr(recipe, _PINNED, None) or uuid.uuid4()


@event.listens_for(Recipe, "before_update")
def _renew_revision(_mapper, _connection, target: Recipe) -> None:
    """Jede Änderung der Rezeptzeile über das ORM bekommt eine neue Revision.

    Core-``update()`` und Migrationen umgehen das, sie setzen ``revision`` selbst
    (Rule ``backend-db.md``). ``before_update`` feuert auch für Objekte ohne geänderte
    Spalten, die bekommen keine neue Revision (es gäbe sonst ein UPDATE nur dafür).
    """
    session = object_session(target)
    if session is not None and not session.is_modified(target, include_collections=False):
        return
    renew_revision(target)
