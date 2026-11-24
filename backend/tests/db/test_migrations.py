"""Alembic-Migrationen gegen ein leeres PostgreSQL."""

import asyncio
import json
import uuid

from alembic import command
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings
from tests.alembic_helpers import alembic_config

from .conftest import reset_schema

EXPECTED_TABLES = {
    "app_users",
    "recipes",
    "recipe_images",
    "tags",
    "recipe_tags",
    "recipe_shares",
    "favorites",
    "site_settings",
}


def _tables() -> set[str]:
    async def _run() -> set[str]:
        engine = create_async_engine(settings.database_url, poolclass=NullPool)
        async with engine.connect() as conn:
            names = await conn.run_sync(lambda c: set(inspect(c).get_table_names()))
        await engine.dispose()
        return names

    return asyncio.run(_run()) - {"alembic_version"}


def test_upgrade_downgrade_upgrade() -> None:
    cfg = alembic_config()
    # Leere DB: Downgrades können Daten nicht erhalten (z. B. Rolle ``pending``)
    reset_schema()
    assert _tables() == set()

    command.upgrade(cfg, "head")
    assert EXPECTED_TABLES <= _tables()

    command.downgrade(cfg, "base")
    assert _tables() == set()

    command.upgrade(cfg, "head")
    assert EXPECTED_TABLES <= _tables()
    assert _check_constraints("recipe_images") == {"ck_recipe_images_valid_kind"}


def _execute(*statements: str) -> list[tuple]:
    """SQL der Reihe nach in einer Transaktion ausführen, Zeilen der letzten Anweisung."""

    async def _run() -> list[tuple]:
        engine = create_async_engine(settings.database_url, poolclass=NullPool)
        async with engine.begin() as conn:
            for statement in statements:
                result = await conn.execute(text(statement))
            rows = [tuple(r) for r in result] if result.returns_rows else []
        await engine.dispose()
        return rows

    return asyncio.run(_run())


def test_007_sets_kind_photo_on_existing_images() -> None:
    cfg = alembic_config()
    reset_schema()
    command.upgrade(cfg, "006_add_pending_role")

    recipe_id = uuid.uuid4()
    image_ids = sorted(uuid.uuid4() for _ in range(2))
    _execute(
        f"INSERT INTO recipes (id, recipe_name, data) VALUES ('{recipe_id}', 'Alt', '{{}}')",
        *(
            "INSERT INTO recipe_images (id, recipe_id, filename, mime_type, file_path, sort_order)"
            f" VALUES ('{image_id}', '{recipe_id}', 'x.jpg', 'image/webp', 'x.webp', {order})"
            for order, image_id in enumerate(image_ids)
        ),
    )

    command.upgrade(cfg, "007_image_kind")

    rows = _execute("SELECT id, kind FROM recipe_images ORDER BY id")
    assert rows == [(image_id, "photo") for image_id in image_ids]

    # Wie test_upgrade_downgrade_upgrade auf head enden (Session-Fixture migrated_db)
    reset_schema()
    command.upgrade(cfg, "head")


# Bestand in Produktion (2026-11-23): nur ``bake_time`` belegt, diese fünf Werte
_BAKE_TIMES = [
    ("45 Min.", 45),
    ("15 Minuten", 15),
    ("10 Min.", 10),
    ("15 Min.", 15),
    ("130°–150° ca. 25 Min Umluft", None),
]


def _recipe_data() -> dict[uuid.UUID, dict]:
    return {rid: data for rid, data in _execute("SELECT id, data FROM recipes")}


def test_008_times_as_minutes_up_down_up() -> None:
    cfg = alembic_config()
    reset_schema()
    command.upgrade(cfg, "007_image_kind")

    ids = [uuid.uuid4() for _ in _BAKE_TIMES]
    other = uuid.uuid4()
    rows = [
        (rid, {"bake_time": text, "notes": "Alt" if text.startswith("130") else None})
        for rid, (text, _) in zip(ids, _BAKE_TIMES, strict=True)
    ]
    rows.append((other, {"author": "ohne Zeiten"}))
    # Notizen als Liste bzw. nicht ergänzbar: Text nie verlieren
    as_list, odd = uuid.uuid4(), uuid.uuid4()
    rows.append((as_list, {"bake_time": "ca. 25 Min", "notes": ["Alt"]}))
    rows.append((odd, {"bake_time": "ca. 25 Min", "notes": {"x": 1}}))
    _execute(
        *(
            "INSERT INTO recipes (id, recipe_name, data, updated_at) VALUES "
            f"('{rid}', 'Alt', '{json.dumps(data, ensure_ascii=False)}', '2020-01-01T00:00:00Z')"
            for rid, data in rows
        )
    )

    command.upgrade(cfg, "008_times_as_minutes")
    data = _recipe_data()
    for rid, (_, minutes) in zip(ids, _BAKE_TIMES, strict=True):
        assert data[rid]["bake_time"] == minutes
    unparsed = data[ids[-1]]
    assert unparsed["notes"] == "Alt\nBackzeit: 130°–150° ca. 25 Min Umluft"
    assert data[ids[0]]["notes"] is None
    assert data[other] == {"author": "ohne Zeiten"}
    assert data[as_list] == {"bake_time": None, "notes": ["Alt", "Backzeit: ca. 25 Min"]}
    assert data[odd] == {"bake_time": "ca. 25 Min", "notes": {"x": 1}}
    # updated_at bleibt (keine inhaltliche Änderung durch Nutzer)
    stamps = {r[0] for r in _execute("SELECT DISTINCT updated_at FROM recipes")}
    assert len(stamps) == 1 and next(iter(stamps)).year == 2020

    command.downgrade(cfg, "007_image_kind")
    data = _recipe_data()
    for rid, (_, minutes) in zip(ids, _BAKE_TIMES, strict=True):
        assert data[rid]["bake_time"] == (f"{minutes} Min." if minutes is not None else None)
    assert data[ids[-1]]["notes"] == "Alt\nBackzeit: 130°–150° ca. 25 Min Umluft"

    command.upgrade(cfg, "008_times_as_minutes")
    data = _recipe_data()
    assert [data[rid]["bake_time"] for rid in ids] == [m for _, m in _BAKE_TIMES]
    # Notiz nicht doppelt nach up, down, up
    assert data[ids[-1]]["notes"] == "Alt\nBackzeit: 130°–150° ca. 25 Min Umluft"
    assert data[as_list]["notes"] == ["Alt", "Backzeit: ca. 25 Min"]

    reset_schema()
    command.upgrade(cfg, "head")


def test_009_recipe_revision_up_down_up() -> None:
    cfg = alembic_config()
    reset_schema()
    command.upgrade(cfg, "008_times_as_minutes")
    ids = [uuid.uuid4() for _ in range(3)]
    _execute(
        *(
            f"INSERT INTO recipes (id, recipe_name, data) VALUES ('{rid}', 'Alt', '{{}}')"
            for rid in ids
        )
    )

    command.upgrade(cfg, "009_recipe_revision")
    revisions = dict(_execute("SELECT id, revision FROM recipes"))
    # Bestand ohne Backfill: der Default gibt jeder Zeile eine eigene Revision
    assert revisions.keys() == set(ids)
    assert len(set(revisions.values())) == len(ids)

    command.downgrade(cfg, "008_times_as_minutes")
    assert "revision" not in _columns("recipes")
    assert {r[0] for r in _execute("SELECT id FROM recipes")} == set(ids)

    command.upgrade(cfg, "009_recipe_revision")
    assert _execute("SELECT count(*) FROM recipes WHERE revision IS NULL") == [(0,)]

    reset_schema()
    command.upgrade(cfg, "head")


def _columns(table: str) -> set[str]:
    async def _run() -> set[str]:
        engine = create_async_engine(settings.database_url, poolclass=NullPool)
        async with engine.connect() as conn:
            names = await conn.run_sync(
                lambda c: {col["name"] for col in inspect(c).get_columns(table)}
            )
        await engine.dispose()
        return names

    return asyncio.run(_run())


def _check_constraints(table: str) -> set[str]:
    async def _run() -> set[str]:
        engine = create_async_engine(settings.database_url, poolclass=NullPool)
        async with engine.connect() as conn:
            names = await conn.run_sync(
                lambda c: {ck["name"] for ck in inspect(c).get_check_constraints(table)}
            )
        await engine.dispose()
        return names

    return asyncio.run(_run())
