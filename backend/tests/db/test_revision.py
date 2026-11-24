"""Revision je Rezept (12.2): bedingter PUT mit ``base_revision``/``revision`` und
Erneuerung durch jeden Schreiber (Konzept Offline-Bearbeitung 3.2, Tabelle „Wer die
Revision erneuert“).

Der Download (``fetch_image_bytes``) ist ersetzt wie in ``test_admin_images.py``.
"""

import asyncio
import json
import logging
import uuid
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.models.recipe import Recipe
from app.services import image_download
from app.services import images as image_service
from tests.db.helpers import png, waiting_on_locks
from tests.db.test_import import _doc, _import, _zip

pytestmark = pytest.mark.anyio

CONTENT = {"ingredients": [{"name": "Mehl"}], "steps": [{"step": "Rühren"}]}


async def _no_download(*_args, **_kwargs):
    raise image_download.ImageDownloadError("unreachable", "Bild nicht erreichbar")


@pytest.fixture
def uploads(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(image_service, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(image_download, "fetch_image_bytes", _no_download)
    return tmp_path


def _serve_png(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    urls: list[str] = []

    async def _fetch(url: str) -> bytes:
        urls.append(url)
        return png()

    monkeypatch.setattr(image_download, "fetch_image_bytes", _fetch)
    return urls


async def _create(client: httpx.AsyncClient, name: str = "Rev", **data) -> dict:
    r = await client.post(
        "/api/v1/recipes",
        json={"recipe_name": name, "data": {**CONTENT, **data}, "tags": ["Alt"]},
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _detail(client: httpx.AsyncClient, recipe_id: str) -> dict:
    r = await client.get(f"/api/v1/recipes/{recipe_id}")
    assert r.status_code == 200, r.text
    return r.json()


async def _revision(client: httpx.AsyncClient, recipe_id: str) -> str:
    return (await _detail(client, recipe_id))["revision"]


def _put(client: httpx.AsyncClient, recipe_id: str, **body) -> httpx.Response:
    return client.put(f"/api/v1/recipes/{recipe_id}", json=body)


def _new() -> str:
    return str(uuid.uuid4())


# ---------------------------------------------------------------------------
# Antworten
# ---------------------------------------------------------------------------


async def test_revision_in_list_and_detail(db_client: httpx.AsyncClient, as_db_user) -> None:
    await as_db_user("editor")
    created = await _create(db_client)
    other = await _create(db_client)
    assert uuid.UUID(created["revision"]) and created["revision"] != other["revision"]

    assert await _revision(db_client, created["id"]) == created["revision"]
    tag = f"ci-{uuid.uuid4()}"
    await db_client.post(f"/api/v1/recipes/{created['id']}/tags", json=[tag])
    items = (await db_client.get("/api/v1/recipes", params={"tag": tag})).json()["items"]
    assert [i["revision"] for i in items] == [await _revision(db_client, created["id"])]
    # Nur Lesen erneuert nicht
    assert await _revision(db_client, created["id"]) == items[0]["revision"]


async def test_revision_never_stored_in_data(db_client: httpx.AsyncClient, as_db_user) -> None:
    await as_db_user("editor")
    created = await _create(db_client, revision=_new())
    assert "revision" not in created["data"]

    r = await _put(db_client, created["id"], data={**CONTENT, "revision": _new()})
    assert r.status_code == 200, r.text
    assert "revision" not in (await _detail(db_client, created["id"]))["data"]


# Abgeleitete Felder, die alte PWA-Stände und Importe mit in ``data`` packen (W.56)
DERIVED = {
    "first_image_id": str(uuid.uuid4()),
    "created_by": str(uuid.uuid4()),
    "lastUpdated": "2020-01-01T00:00:00Z",
}


def _assert_without_derived(body: dict, creator: str) -> None:
    assert not set(DERIVED) & set(body["data"]), body["data"]
    assert body["created_by"] == creator
    assert body["first_image_id"] is None
    assert not body["updated_at"].startswith("2020")


async def test_derived_fields_never_stored_in_data(
    db_client: httpx.AsyncClient, as_db_user
) -> None:
    editor = await as_db_user("editor")
    creator = str(editor.oidc_sub)
    created = await _create(db_client, **DERIVED)
    _assert_without_derived(created, creator)
    _assert_without_derived(await _detail(db_client, created["id"]), creator)

    r = await _put(db_client, created["id"], data={**CONTENT, **DERIVED})
    assert r.status_code == 200, r.text
    _assert_without_derived(r.json(), creator)
    _assert_without_derived(await _detail(db_client, created["id"]), creator)


async def test_derived_fields_from_zip_dropped(db_client: httpx.AsyncClient, as_db_user) -> None:
    await as_db_user("admin")
    doc = _doc("Mit Altfeldern")
    doc["data"] = {**doc["data"], **DERIVED, "revision": _new()}

    result = await _import(db_client, _zip([doc]))

    assert (result["created"], result["failed"]) == (1, 0), result
    stored = await _detail(db_client, doc["id"])
    assert not (set(DERIVED) | {"revision"}) & set(stored["data"]), stored["data"]
    assert stored["data"]["ingredients"][0]["name"] == "Mehl"


async def _store_legacy(db_session, recipe_id: str, data: dict) -> None:
    """``data`` an der API vorbei speichern (Altbestand); Core-Update mit Revision."""
    await db_session.execute(
        text(
            "UPDATE recipes SET data = CAST(:data AS jsonb), revision = gen_random_uuid() "
            "WHERE id = :id"
        ),
        {"data": json.dumps(data), "id": recipe_id},
    )
    await db_session.commit()


async def test_legacy_derived_fields_readable_until_next_put(
    db_client: httpx.AsyncClient, as_db_user, db_session
) -> None:
    # Altbestand (vor W.56 gespeichert): bleibt lesbar, verliert die Felder beim nächsten PUT
    editor = await as_db_user("editor")
    created = await _create(db_client)
    await _store_legacy(db_session, created["id"], {**created["data"], **DERIVED})

    read = await _detail(db_client, created["id"])
    assert read["data"]["lastUpdated"] == DERIVED["lastUpdated"]
    assert read["created_by"] == str(editor.oidc_sub)
    items = (await db_client.get("/api/v1/recipes", params={"page_size": 200})).json()["items"]
    assert any(i["id"] == created["id"] for i in items)

    r = await _put(db_client, created["id"], data=read["data"])
    assert r.status_code == 200, r.text
    _assert_without_derived(await _detail(db_client, created["id"]), str(editor.oidc_sub))


# ---------------------------------------------------------------------------
# Bedingter PUT (K-B)
# ---------------------------------------------------------------------------


async def test_put_with_matching_base(db_client: httpx.AsyncClient, as_db_user) -> None:
    await as_db_user("editor")
    created = await _create(db_client)
    change = _new()

    r = await _put(
        db_client,
        created["id"],
        recipe_name="Neu",
        base_revision=created["revision"],
        revision=change,
    )

    assert r.status_code == 200, r.text
    assert (r.json()["recipe_name"], r.json()["revision"]) == ("Neu", change)
    assert await _revision(db_client, created["id"]) == change


async def test_put_with_stale_base_409_changes_nothing(
    db_client: httpx.AsyncClient, as_db_user
) -> None:
    await as_db_user("editor")
    created = await _create(db_client)
    # Ein anderer schreibt dazwischen (unbedingt): neue Revision
    other = await _put(db_client, created["id"], recipe_name="Fremd")
    before = await _detail(db_client, created["id"])

    r = await _put(
        db_client,
        created["id"],
        recipe_name="Meins",
        data={**CONTENT, "notes": "meine"},
        tags=["Meins"],
        base_revision=created["revision"],
        revision=_new(),
    )

    assert r.status_code == 409, r.text
    detail = r.json()["detail"]
    assert detail["code"] == "conflict"
    assert detail["current"] == before
    assert detail["current"]["revision"] == other.json()["revision"]
    assert await _detail(db_client, created["id"]) == before


async def test_repeat_with_same_revision_changes_nothing(
    db_client: httpx.AsyncClient, as_db_user
) -> None:
    await as_db_user("editor")
    created = await _create(db_client)
    body = {"recipe_name": "Einmal", "base_revision": created["revision"], "revision": _new()}
    first = await _put(db_client, created["id"], **body)
    assert first.status_code == 200, first.text

    # Wiederholung (Antwort verloren), auch mit anderem Inhalt: keine zweite Änderung
    again = await _put(db_client, created["id"], **{**body, "recipe_name": "Zweimal"})

    assert again.status_code == 200, again.text
    assert again.json() == first.json()
    assert await _detail(db_client, created["id"]) == first.json()


async def test_put_without_base_renews_revision(db_client: httpx.AsyncClient, as_db_user) -> None:
    await as_db_user("editor")
    created = await _create(db_client)
    ignored = _new()

    r = await _put(db_client, created["id"], recipe_name="Ohne Basis", revision=ignored)

    assert r.status_code == 200, r.text
    assert r.json()["revision"] not in (created["revision"], ignored)


@pytest.mark.parametrize("same", [False, True])
async def test_base_without_or_equal_revision_422(
    db_client: httpx.AsyncClient, as_db_user, same: bool
) -> None:
    await as_db_user("editor")
    created = await _create(db_client)
    body = {"recipe_name": "Nie", "base_revision": created["revision"]}
    if same:
        body["revision"] = created["revision"]

    before = await _detail(db_client, created["id"])

    r = await _put(db_client, created["id"], **body)

    assert r.status_code == 422, r.text
    assert await _detail(db_client, created["id"]) == before


def _revision_lines(caplog: pytest.LogCaptureFixture) -> list[str]:
    return [
        r.getMessage()
        for r in caplog.records
        if r.getMessage().startswith(("revision_conflict", "revision_replay"))
    ]


@pytest.mark.parametrize(
    ("same_user", "writer"), [(True, "eigenes_geraet"), (False, "anderer_nutzer")]
)
async def test_conflict_logged_without_content(
    db_client: httpx.AsyncClient,
    as_db_user,
    caplog: pytest.LogCaptureFixture,
    same_user: bool,
    writer: str,
) -> None:
    # W.74: je 409 genau eine Zeile, ohne Inhalt und ohne vollen `sub`
    me = await as_db_user("editor")
    created = await _create(db_client, notes="Geheimnotiz")
    if not same_user:
        await as_db_user("editor")
    other = await _put(db_client, created["id"], recipe_name="Dazwischen")
    if not same_user:
        me = await as_db_user("editor")
    base, change = created["revision"], _new()

    with caplog.at_level(logging.INFO, logger="app.routes.recipes"):
        r = await _put(
            db_client, created["id"], recipe_name="Meins", base_revision=base, revision=change
        )

    assert r.status_code == 409, r.text
    [line] = _revision_lines(caplog)
    assert line.startswith(f"revision_conflict recipe={created['id']} ")
    for field in (
        f"base={base}",
        f"revision={change}",
        f"server={other.json()['revision']}",
        f"last_writer={writer}",
        f"user={str(me.oidc_sub)[:8]}",
    ):
        assert field in line.split(), field
    assert any(f.startswith("age_s=") and f[6:].isdigit() for f in line.split())
    assert str(me.oidc_sub) not in line
    assert not any(s in line for s in ("Geheimnotiz", "Meins", "Dazwischen", "ci-editor"))


async def test_replay_logged_and_unconditional_put_not(
    db_client: httpx.AsyncClient, as_db_user, caplog: pytest.LogCaptureFixture
) -> None:
    me = await as_db_user("editor")
    created = await _create(db_client)
    body = {"recipe_name": "Einmal", "base_revision": created["revision"], "revision": _new()}

    with caplog.at_level(logging.INFO, logger="app.routes.recipes"):
        assert (await _put(db_client, created["id"], **body)).status_code == 200
        assert _revision_lines(caplog) == [], "erfolgreicher bedingter PUT loggt nicht"
        assert (await _put(db_client, created["id"], **body)).status_code == 200
        [line] = _revision_lines(caplog)
        assert (await _put(db_client, created["id"], recipe_name="Ohne Basis")).status_code == 200

    assert _revision_lines(caplog) == [line], "PUT ohne Basis loggt nicht"
    assert line.startswith(f"revision_replay recipe={created['id']} ")
    assert f"server={body['revision']}" in line.split()
    assert "last_writer=eigenes_geraet" in line.split()
    assert str(me.oidc_sub) not in line


async def test_put_with_base_unknown_recipe_404(db_client: httpx.AsyncClient, as_db_user) -> None:
    await as_db_user("editor")
    r = await _put(db_client, _new(), recipe_name="X", base_revision=_new(), revision=_new())
    assert r.status_code == 404


async def test_conflict_before_download_leaves_no_files(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await as_db_user("editor")
    created = await _create(db_client)
    await _put(db_client, created["id"], recipe_name="Fremd")
    urls = _serve_png(monkeypatch)

    r = await _put(
        db_client,
        created["id"],
        data={**CONTENT, "imageurl": "https://example.org/bild.jpg"},
        base_revision=created["revision"],
        revision=_new(),
    )

    assert r.status_code == 409, r.text
    assert urls == []
    assert [p for p in uploads.rglob("*") if p.is_file()] == []
    assert (await _detail(db_client, created["id"]))["first_image_id"] is None


async def test_revision_survives_image_adoption_and_tags(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Mehrere Flushes in einem PUT (Bildübernahme ändert `data` danach, `sync_tags`):
    # Die ausdrücklich gesetzte Revision bleibt
    await as_db_user("editor")
    created = await _create(db_client)
    _serve_png(monkeypatch)
    change = _new()

    r = await _put(
        db_client,
        created["id"],
        data={**CONTENT, "imageurl": "https://example.org/bild.jpg"},
        tags=["Neu"],
        base_revision=created["revision"],
        revision=change,
    )

    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["revision"], body["data"]["imageurl"], body["tags"]) == (change, None, ["Neu"])
    assert body["first_image_id"]


async def test_put_with_base_without_content_change_sets_revision(
    db_client: httpx.AsyncClient, as_db_user
) -> None:
    # Nur Tags bzw. gar nichts geändert: Revision aus dem Body, sonst scheitert die Idempotenz
    await as_db_user("editor")
    created = await _create(db_client)
    tags_only = _new()
    r = await _put(
        db_client,
        created["id"],
        tags=["Alt"],
        base_revision=created["revision"],
        revision=tags_only,
    )
    assert r.status_code == 200 and r.json()["revision"] == tags_only

    nothing = _new()
    r = await _put(db_client, created["id"], base_revision=tags_only, revision=nothing)
    assert r.status_code == 200 and r.json()["revision"] == nothing
    again = await _put(db_client, created["id"], base_revision=tags_only, revision=nothing)
    assert again.status_code == 200 and again.json() == r.json()


async def test_concurrent_puts_with_same_base(
    db_client: httpx.AsyncClient, as_db_user, db_engine: AsyncEngine
) -> None:
    await as_db_user("editor")
    created = await _create(db_client)
    rid = uuid.UUID(created["id"])
    first, second = _new(), _new()

    # Eine dritte Verbindung hält die Rezeptzeile, bis beide PUTs an der Sperre warten: So
    # laufen sie sicher gleichzeitig. Ohne Sperre vor der Prüfung kämen beide durch.
    async with db_engine.connect() as holder:
        tx = await holder.begin()
        await holder.execute(
            select(Recipe.id).where(Recipe.id == rid).with_for_update(key_share=True)
        )
        requests = asyncio.gather(
            *(
                _put(
                    db_client,
                    created["id"],
                    recipe_name=f"PUT {change}",
                    base_revision=created["revision"],
                    revision=change,
                )
                for change in (first, second)
            )
        )
        try:
            async with asyncio.timeout(10):
                while await waiting_on_locks(db_engine) < 2:
                    await asyncio.sleep(0.05)
        finally:
            await tx.rollback()
        results = await requests

    assert sorted(r.status_code for r in results) == [200, 409]
    winner = next(r for r in results if r.status_code == 200).json()
    loser = next(r for r in results if r.status_code == 409).json()
    assert loser["detail"]["current"] == winner
    assert await _detail(db_client, created["id"]) == winner


async def test_lock_during_download_lets_favorites_through(
    db_client: httpx.AsyncClient,
    as_db_user,
    uploads: Path,
    monkeypatch: pytest.MonkeyPatch,
    db_engine: AsyncEngine,
) -> None:
    # Der bedingte PUT hält die Zeile bis zum Commit, auch während des Downloads. Als
    # FOR NO KEY UPDATE: Ein Favorit (FK auf recipes, FOR KEY SHARE) wartet nicht darauf.
    user = await as_db_user("editor")
    created = await _create(db_client)
    downloading, release = asyncio.Event(), asyncio.Event()

    async def _slow_fetch(_url: str) -> bytes:
        downloading.set()
        await release.wait()
        return png()

    monkeypatch.setattr(image_download, "fetch_image_bytes", _slow_fetch)
    put = asyncio.create_task(
        _put(
            db_client,
            created["id"],
            data={**CONTENT, "imageurl": "https://example.org/bild.jpg"},
            base_revision=created["revision"],
            revision=_new(),
        )
    )
    try:
        async with asyncio.timeout(10):
            await downloading.wait()
        async with db_engine.begin() as conn:
            await conn.execute(text("SET LOCAL lock_timeout = '2s'"))
            await conn.execute(
                text("INSERT INTO favorites (user_id, recipe_id) VALUES (:u, :r)"),
                {"u": user.oidc_sub, "r": uuid.UUID(created["id"])},
            )
    finally:
        release.set()
        r = await put

    assert r.status_code == 200, r.text
    assert r.json()["first_image_id"]


# ---------------------------------------------------------------------------
# Wächter: Jeder Schreiber erneuert die Revision (Tabelle Plan 3.2)
# ---------------------------------------------------------------------------


async def test_every_writer_renews_revision(
    db_client: httpx.AsyncClient,
    as_db_user,
    uploads: Path,
    monkeypatch: pytest.MonkeyPatch,
    db_session,
) -> None:
    await as_db_user("admin")
    link = {"imageurl": "https://example.org/bild.jpg"}

    # POST: eigene Revision je Rezept (Default der Spalte)
    recipe = await _create(db_client, "Wächter")
    rid = recipe["id"]
    seen = {recipe["revision"]}

    async def renewed(what: str) -> None:
        revision = await _revision(db_client, rid)
        assert revision not in seen, f"{what} erneuert die Revision nicht"
        seen.add(revision)

    # PUT ohne Basis, auch nur Tags
    assert (await _put(db_client, rid, recipe_name="Neu")).status_code == 200
    await renewed("PUT")
    assert (await _put(db_client, rid, tags=["Nur Tags"])).status_code == 200
    await renewed("PUT nur tags")

    # POST /recipes/{id}/tags (Rezeptzeile sonst unberührt, updated_at bleibt)
    updated_at = (await _detail(db_client, rid))["updated_at"]
    assert (await db_client.post(f"/api/v1/recipes/{rid}/tags", json=["X"])).status_code == 200
    await renewed("POST /tags")
    assert (await _detail(db_client, rid))["updated_at"] == updated_at

    # POST /recipes/{id}/image-from-url (Link bleibt beim Speichern, Download scheitert)
    assert (await _put(db_client, rid, data={**CONTENT, **link})).status_code == 200
    await renewed("PUT mit Link")
    _serve_png(monkeypatch)
    r = await db_client.post(f"/api/v1/recipes/{rid}/image-from-url")
    assert r.status_code == 200, r.text
    await renewed("image-from-url")

    # POST /admin/migrate-images (eigenes Rezept ohne Foto)
    monkeypatch.setattr(image_download, "fetch_image_bytes", _no_download)
    migrated = (await _create(db_client, "Migration", **link))["id"]
    rid, seen = migrated, {await _revision(db_client, migrated)}
    _serve_png(monkeypatch)
    r = await db_client.post("/api/v1/admin/migrate-images")
    assert r.status_code == 200, r.text
    assert (await _detail(db_client, rid))["data"]["imageurl"] is None
    await renewed("migrate-images")

    # POST /admin/strip-image-ids (Altbestand: die API speichert das Feld nicht mehr, W.56)
    altlast = await _create(db_client, "Altlast")
    rid = altlast["id"]
    await _store_legacy(db_session, rid, {**altlast["data"], "first_image_id": _new()})
    seen = {await _revision(db_client, rid)}
    assert (await db_client.post("/api/v1/admin/strip-image-ids")).status_code == 200
    assert "first_image_id" not in (await _detail(db_client, rid))["data"]
    await renewed("strip-image-ids")

    # ZIP-Import mit Überschreiben
    doc = _doc("Import")
    await _import(db_client, _zip([doc]))
    rid, seen = doc["id"], {await _revision(db_client, doc["id"])}
    summary = await _import(db_client, _zip([{**doc, "recipe_name": "Überschrieben"}]), "overwrite")
    assert summary["overwritten"] == 1
    await renewed("ZIP-Import")


async def test_photo_upload_keeps_revision(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path
) -> None:
    # Foto-Endpunkte bleiben bewusst ohne neue Revision (O7)
    await as_db_user("editor")
    created = await _create(db_client)

    r = await db_client.post(
        f"/api/v1/recipes/{created['id']}/images",
        files={"file": ("bild.png", png(), "image/png")},
        data={"kind": "photo"},
    )

    assert r.status_code == 201, r.text
    assert await _revision(db_client, created["id"]) == created["revision"]
