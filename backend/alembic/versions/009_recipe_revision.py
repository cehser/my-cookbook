"""Revision je Rezept für bedingte Änderungen (12.2, Konzept Offline-Bearbeitung 3.2 K-B).

Spalte ``recipes.revision`` (UUID, ``gen_random_uuid()``). Der Default füllt den Bestand mit je
einer eigenen Revision, kein Backfill nötig. Erneuert wird sie im Backend bei jeder Änderung
(``app/models/recipe.py``); Core-Updates und Datenmigrationen auf ``recipes`` setzen
``revision = gen_random_uuid()`` selbst.

``downgrade`` entfernt nur die Spalte (kein Datenverlust): Rückweg vor einem Rollback des
Images auf einen Stand vor 009 (README „Rollback“).

Revision ID: 009_recipe_revision
Revises: 008_times_as_minutes
Create Date: 2026-11-24
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "009_recipe_revision"
down_revision = "008_times_as_minutes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "recipes",
        sa.Column(
            "revision",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
    )


def downgrade() -> None:
    op.drop_column("recipes", "revision")
