"""Zubereitungszeiten als Minuten (U.20, R-08).

``prep_time``, ``cook_time``, ``total_time``, ``bake_time`` im JSONB ``recipes.data`` werden
ganze Minuten oder ``null``. Umgerechnet wird mit demselben Parser wie im Schema
(``app.recipe_time.normalize_times``): Nicht eindeutiger Text (Spanne, „ca.“, Temperatur)
wird geleert und als „<Bezeichnung>: <Text>“ an ``notes`` gehängt. ``updated_at`` bleibt.

``downgrade``: Minuten zurück in Text „N Min.“; in die Notizen Übernommenes bleibt dort.

Revision ID: 008_times_as_minutes
Revises: 007_image_kind
Create Date: 2026-11-23
"""

import json

import sqlalchemy as sa
from alembic import context, op

from app.recipe_time import TIME_FIELDS, normalize_times

revision = "008_times_as_minutes"
down_revision = "007_image_kind"
branch_labels = None
depends_on = None

_FIELDS = list(TIME_FIELDS)


def _rows_with_times() -> list[tuple[object, dict]]:
    # Offline-Modus (``alembic upgrade --sql``): keine Daten lesbar, die Umrechnung läuft in
    # Python. Dort nur ein Hinweis im SQL; beim Start des Backends (online) läuft sie.
    if context.is_offline_mode():
        op.execute("-- 008_times_as_minutes: Datenmigration nur online (Python-Parser)")
        return []
    rows = (
        op.get_bind()
        .execute(
            sa.text("SELECT id, data FROM recipes WHERE data ?| CAST(:fields AS text[])"),
            {"fields": _FIELDS},
        )
        .all()
    )
    # Ohne Typangabe kann der Treiber JSONB als Text liefern
    return [(rid, json.loads(data) if isinstance(data, str) else data) for rid, data in rows]


def _store(recipe_id, data: dict) -> None:
    op.get_bind().execute(
        sa.text("UPDATE recipes SET data = CAST(:data AS jsonb) WHERE id = :id"),
        {"id": recipe_id, "data": json.dumps(data, ensure_ascii=False)},
    )


def upgrade() -> None:
    for recipe_id, data in _rows_with_times():
        before = json.dumps(data, sort_keys=True)
        normalize_times(data)
        if json.dumps(data, sort_keys=True) != before:
            _store(recipe_id, data)


def downgrade() -> None:
    for recipe_id, data in _rows_with_times():
        changed = False
        for field in _FIELDS:
            value = data.get(field)
            if isinstance(value, int) and not isinstance(value, bool):
                data[field] = f"{value} Min."
                changed = True
        if changed:
            _store(recipe_id, data)
