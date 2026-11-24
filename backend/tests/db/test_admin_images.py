"""Verlinkte Bilder gegen die echte DB: Zählung ``GET /v1/admin/external-images``,
Übernahme je Rezept ``POST /v1/recipes/{id}/image-from-url`` und Sammelmigration.

Der Download (``fetch_image_bytes``) ist ersetzt; SSRF und Grenzen prüft
``tests/test_image_download.py``.
"""

import asyncio
import uuid
from pathlib import Path

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.services import image_download
from app.services import images as image_service
from tests.db.helpers import png, waiting_on_locks

pytestmark = pytest.mark.anyio

# Echter Download (die Fixture `uploads` ersetzt ihn)
_REAL_FETCH = image_download.fetch_image_bytes


async def _no_download(*_args, **_kwargs):
    # Download scheitert: Die URL bleibt im Rezept (wie bei toten Links)
    raise image_download.ImageDownloadError("unreachable", "Bild nicht erreichbar")


async def _create(client: httpx.AsyncClient, name: str, imageurl: str | None) -> str:
    r = await client.post(
        "/api/v1/recipes", json={"recipe_name": name, "data": {"imageurl": imageurl}}
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def _upload(client: httpx.AsyncClient, recipe_id: str, kind: str) -> None:
    r = await client.post(
        f"/api/v1/recipes/{recipe_id}/images",
        files={"file": ("bild.png", png(), "image/png")},
        data={"kind": kind},
    )
    assert r.status_code == 201, r.text


@pytest.fixture
def uploads(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(image_service, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(image_download, "fetch_image_bytes", _no_download)
    return tmp_path


def _serve(monkeypatch: pytest.MonkeyPatch, content: bytes) -> list[str]:
    urls: list[str] = []

    async def _fetch(url: str) -> bytes:
        urls.append(url)
        return content

    monkeypatch.setattr(image_download, "fetch_image_bytes", _fetch)
    return urls


async def test_count_external_images(db_client: httpx.AsyncClient, as_db_user, uploads) -> None:
    await as_db_user("admin")

    async def count() -> int:
        r = await db_client.get("/api/v1/admin/external-images")
        assert r.status_code == 200, r.text
        return r.json()["count"]

    before = await count()

    await _create(db_client, "Verlinkt", "https://example.org/a.jpg")
    with_source = await _create(db_client, "Verlinkt mit Vorlage", "http://example.org/b.jpg")
    await _upload(db_client, with_source, "source")
    with_photo = await _create(db_client, "Verlinkt mit Foto", "https://example.org/c.jpg")
    await _upload(db_client, with_photo, "photo")
    await _create(db_client, "Ohne Bild", None)
    await _create(db_client, "Leer", "")
    await _create(db_client, "Kein Link", "bild.jpg")

    # Zählen: nur http(s)-URLs ohne gespeichertes Foto; eine Vorlage zählt nicht als Bild
    assert await count() == before + 2


async def test_adopt_linked_image(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await as_db_user("admin")
    recipe_id = await _create(db_client, "Verlinkt", "https://example.org/a.jpg")
    editor = await as_db_user("editor")
    urls = _serve(monkeypatch, png())

    r = await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")

    assert r.status_code == 200, r.text
    body = r.json()
    assert urls == ["https://example.org/a.jpg"]
    assert body["data"]["imageurl"] is None
    assert body["updated_by"] == str(editor.oidc_sub)
    image_id = body["first_image_id"]
    assert image_id, "neues Foto ist Titelbild"
    images = (await db_client.get(f"/api/v1/recipes/{recipe_id}/images")).json()
    assert [(i["id"], i["kind"]) for i in images] == [(image_id, "photo")]
    assert list(uploads.rglob(f"{image_id}.webp"))
    assert (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()["data"]["imageurl"] is None

    # Danach kein verlinktes Bild mehr: 422
    again = await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")
    assert again.status_code == 422
    assert again.json()["detail"] == "Rezept hat kein verlinktes Bild"


@pytest.mark.parametrize("imageurl", [None, "", "bild.jpg"])
async def test_adopt_without_link_422(
    db_client: httpx.AsyncClient, as_db_user, uploads, imageurl: str | None
) -> None:
    await as_db_user("editor")
    recipe_id = await _create(db_client, "Ohne Link", imageurl)
    r = await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")
    assert r.status_code == 422
    assert r.json()["detail"] == "Rezept hat kein verlinktes Bild"


async def test_adopt_unreachable_502_keeps_link(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path
) -> None:
    await as_db_user("editor")
    recipe_id = await _create(db_client, "Toter Link", "https://example.org/weg.jpg")

    r = await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")

    assert r.status_code == 502
    assert r.json()["detail"] == "Bild nicht erreichbar"
    detail = (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()
    assert detail["data"]["imageurl"] == "https://example.org/weg.jpg"
    assert detail["first_image_id"] is None


async def test_adopt_not_an_image_422_leaves_no_files(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await as_db_user("editor")
    recipe_id = await _create(db_client, "HTML statt Bild", "https://example.org/seite")
    _serve(monkeypatch, b"<!doctype html><title>Rezept</title>")

    r = await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")

    assert r.status_code == 422
    assert r.json()["detail"] == "Unter dem Bild-Link liegt kein Bild"
    assert not [p for p in uploads.rglob("*") if p.is_file()]
    detail = (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()
    assert detail["data"]["imageurl"] == "https://example.org/seite"


async def test_adopt_readonly_403_unknown_404(
    db_client: httpx.AsyncClient, as_db_user, uploads
) -> None:
    await as_db_user("editor")
    recipe_id = await _create(db_client, "Verlinkt", "https://example.org/a.jpg")
    await as_db_user("readonly")
    assert (await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")).status_code == 403
    await as_db_user("editor")
    unknown = await db_client.post(f"/api/v1/recipes/{uuid.uuid4()}/image-from-url")
    assert unknown.status_code == 404


async def test_save_and_migration_use_shared_download(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await as_db_user("admin")
    dead = await _create(db_client, "Tot", "https://example.org/tot.jpg")
    alive = await _create(db_client, "Lebt", "https://example.org/lebt.jpg")

    async def _fetch(url: str) -> bytes:
        if "tot" in url:
            raise image_download.ImageDownloadError("unreachable", "Bild nicht erreichbar")
        return png()

    monkeypatch.setattr(image_download, "fetch_image_bytes", _fetch)
    r = await db_client.post("/api/v1/admin/migrate-images")
    assert r.status_code == 200, r.text
    assert r.json()["failed"] >= 1 and r.json()["migrated"] >= 1

    assert (await db_client.get(f"/api/v1/recipes/{alive}")).json()["data"]["imageurl"] is None
    dead_detail = (await db_client.get(f"/api/v1/recipes/{dead}")).json()
    assert dead_detail["data"]["imageurl"] == "https://example.org/tot.jpg"

    # Speichern (POST) übernimmt einen erreichbaren Link sofort
    created = await db_client.post(
        "/api/v1/recipes",
        json={"recipe_name": "Neu", "data": {"imageurl": "https://example.org/neu.jpg"}},
    )
    assert created.status_code == 201
    assert created.json()["data"]["imageurl"] is None
    assert created.json()["first_image_id"]


async def _photos(client: httpx.AsyncClient, recipe_id: str) -> list[str]:
    images = (await client.get(f"/api/v1/recipes/{recipe_id}/images")).json()
    return [i["id"] for i in images if i["kind"] == "photo"]


def _files(uploads: Path) -> list[Path]:
    return [p for p in uploads.rglob("*") if p.is_file()]


async def test_adopt_with_photo_409_keeps_link(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await as_db_user("editor")
    recipe_id = await _create(db_client, "Mit Foto", "https://example.org/a.jpg")
    await _upload(db_client, recipe_id, "photo")
    photos = await _photos(db_client, recipe_id)
    files = _files(uploads)
    urls = _serve(monkeypatch, png())

    r = await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")

    assert r.status_code == 409
    assert r.json()["detail"] == "Rezept hat schon ein Foto."
    assert urls == [], "kein Download"
    assert await _photos(db_client, recipe_id) == photos
    assert _files(uploads) == files
    detail = (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()
    assert detail["data"]["imageurl"] == "https://example.org/a.jpg"


async def test_save_with_photo_clears_link_without_download(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Etwa ↶ nach „Bild übernehmen“: Der Editor schickt die alte imageurl erneut
    await as_db_user("editor")
    recipe_id = await _create(db_client, "Mit Foto", None)
    await _upload(db_client, recipe_id, "photo")
    photos = await _photos(db_client, recipe_id)
    urls = _serve(monkeypatch, png())

    r = await db_client.put(
        f"/api/v1/recipes/{recipe_id}",
        json={"data": {"imageurl": "https://example.org/alt.jpg"}},
    )

    assert r.status_code == 200, r.text
    assert r.json()["data"]["imageurl"] is None
    assert urls == []
    assert await _photos(db_client, recipe_id) == photos


@pytest.mark.parametrize("second", ["adopt", "save"])
async def test_concurrent_adoption_yields_one_photo(
    db_client: httpx.AsyncClient,
    as_db_user,
    uploads: Path,
    monkeypatch: pytest.MonkeyPatch,
    db_engine: AsyncEngine,
    second: str,
) -> None:
    await as_db_user("editor")
    recipe_id = await _create(db_client, "Gleichzeitig", "https://example.org/a.jpg")
    urls = _serve(monkeypatch, png())

    async def adopt() -> httpx.Response:
        return await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")

    async def save() -> httpx.Response:
        return await db_client.put(
            f"/api/v1/recipes/{recipe_id}",
            json={"data": {"imageurl": "https://example.org/a.jpg"}},
        )

    # Eine dritte Verbindung hält die Rezeptzeile, bis beide Anfragen (nach dem Download)
    # an der Sperre warten: So laufen sie sicher gleichzeitig. Ohne Neuprüfung unter der
    # Sperre legten beide ein Foto ab.
    async with db_engine.connect() as holder:
        tx = await holder.begin()
        await holder.execute(
            text("SELECT id FROM recipes WHERE id = :id FOR UPDATE"), {"id": recipe_id}
        )
        requests = asyncio.gather(adopt(), adopt() if second == "adopt" else save())
        try:
            async with asyncio.timeout(10):
                while await waiting_on_locks(db_engine) < 2:
                    await asyncio.sleep(0.05)
        finally:
            await tx.rollback()
        results = await requests

    assert len(urls) == 2, "beide haben geladen"
    photos = await _photos(db_client, recipe_id)
    assert len(photos) == 1
    # Kein Datei-Waise: nur die Dateien des einen Fotos (WebP, Thumbnail, Original)
    assert {p.stem for p in _files(uploads)} == {photos[0]}
    detail = (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()
    assert detail["data"]["imageurl"] is None
    assert detail["first_image_id"] == photos[0]
    first, other = (r.status_code for r in results)
    if second == "adopt":
        assert sorted([first, other]) == [200, 409]
    else:
        # Speichern scheitert nie am Bild; die Übernahme verliert, wenn es zuerst sperrt
        assert other == 200
        assert first in (200, 409)


@pytest.mark.parametrize("keep_link", [False, True])
async def test_put_during_download_wins(
    db_client: httpx.AsyncClient,
    as_db_user,
    uploads: Path,
    monkeypatch: pytest.MonkeyPatch,
    keep_link: bool,
) -> None:
    # Ein PUT committet, während die Übernahme lädt: Dessen Inhalt bleibt, ein entfernter
    # Link wird nicht doch übernommen (kein Lost Update)
    await as_db_user("editor")
    link = "https://example.org/a.jpg"
    recipe_id = await _create(db_client, "Während des Downloads", link)
    new_data = {"subtitle": "vom PUT", "imageurl": link if keep_link else None}
    calls: list[str] = []

    async def _fetch(url: str) -> bytes:
        calls.append(url)
        if len(calls) > 1:
            # Download des PUT selbst (Link behalten): scheitert, der Link bleibt
            raise image_download.ImageDownloadError("unreachable", "Bild nicht erreichbar")
        r = await db_client.put(f"/api/v1/recipes/{recipe_id}", json={"data": new_data})
        assert r.status_code == 200, r.text
        return png()

    monkeypatch.setattr(image_download, "fetch_image_bytes", _fetch)

    r = await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")

    detail = (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()
    assert detail["data"]["subtitle"] == "vom PUT"
    assert detail["data"]["imageurl"] is None
    if keep_link:
        assert r.status_code == 200, r.text
        assert len(await _photos(db_client, recipe_id)) == 1
    else:
        assert r.status_code == 409
        assert r.json()["detail"] == "Bild-Link wurde inzwischen geändert."
        assert await _photos(db_client, recipe_id) == []
        assert _files(uploads) == []


async def test_failed_commit_leaves_no_files(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Nach dem Ablegen des Fotos scheitert das Speichern noch (hier sync_tags)
    from app.routes import recipes as recipes_route

    await as_db_user("editor")
    recipe_id = await _create(db_client, "Scheitert spät", None)
    _serve(monkeypatch, png())

    async def _broken(*_args, **_kwargs) -> None:
        raise RuntimeError("Tags kaputt")

    monkeypatch.setattr(recipes_route, "sync_tags", _broken)
    with pytest.raises(RuntimeError):
        await db_client.put(
            f"/api/v1/recipes/{recipe_id}",
            json={"data": {"imageurl": "https://example.org/a.jpg"}, "tags": ["x"]},
        )

    assert _files(uploads) == []
    assert await _photos(db_client, recipe_id) == []


def _redirect_to(monkeypatch: pytest.MonkeyPatch, location: str) -> None:
    """Echter Download-Pfad ohne Netz: jeder Abruf antwortet 302 auf ``location``."""

    async def _resolve(_host: str, _port: int) -> list[str]:
        return ["93.184.215.14"]

    transport = httpx.MockTransport(lambda _r: httpx.Response(302, headers={"location": location}))
    monkeypatch.setattr(image_download, "fetch_image_bytes", _REAL_FETCH)
    monkeypatch.setattr(image_download, "_resolve", _resolve)
    monkeypatch.setattr(
        image_download,
        "_download_client",
        lambda: httpx.AsyncClient(transport=transport, follow_redirects=False),
    )


async def test_adopt_invalid_redirect_422(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await as_db_user("editor")
    recipe_id = await _create(db_client, "Kaputte Weiterleitung", "https://example.org/a.jpg")
    _redirect_to(monkeypatch, "http://[::1")

    r = await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")

    assert r.status_code == 422
    assert r.json()["detail"] == "Bild-Link leitet auf eine ungültige Adresse weiter"
    detail = (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()
    assert detail["data"]["imageurl"] == "https://example.org/a.jpg"


async def test_save_with_invalid_redirect_keeps_link(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await as_db_user("editor")
    _redirect_to(monkeypatch, "//[zz]/x")
    r = await db_client.post(
        "/api/v1/recipes",
        json={"recipe_name": "Weiterleitung", "data": {"imageurl": "https://example.org/w.jpg"}},
    )
    assert r.status_code == 201, r.text
    assert r.json()["data"]["imageurl"] == "https://example.org/w.jpg"


async def _three_candidates(client: httpx.AsyncClient) -> tuple[list[str], dict[str, str]]:
    """Drei verlinkte Rezepte; IDs in Reihenfolge der Sammelmigration (nach ID), dazu
    Link → ID. Der „mittlere“ ist der zweite dieser Reihenfolge."""
    token = uuid.uuid4().hex
    by_url: dict[str, str] = {}
    for i in range(3):
        url = f"https://example.org/{token}-{i}.jpg"
        by_url[url] = await _create(client, f"Sammel {i}", url)
    return sorted(by_url.values(), key=uuid.UUID), by_url


async def _external_count(client: httpx.AsyncClient) -> int:
    r = await client.get("/api/v1/admin/external-images")
    assert r.status_code == 200, r.text
    return r.json()["count"]


async def _locked_elsewhere(engine: AsyncEngine, recipe_id: str) -> bool:
    """Hält eine andere Transaktion die Rezeptzeile (``FOR UPDATE NOWAIT`` scheitert)?"""
    async with engine.connect() as conn:
        tx = await conn.begin()
        try:
            await conn.execute(
                text("SELECT id FROM recipes WHERE id = :id FOR UPDATE NOWAIT"), {"id": recipe_id}
            )
        except Exception:
            return True
        finally:
            await tx.rollback()
        return False


async def test_migration_commits_per_recipe(
    db_client: httpx.AsyncClient,
    as_db_user,
    uploads: Path,
    monkeypatch: pytest.MonkeyPatch,
    db_engine: AsyncEngine,
) -> None:
    # W.58: Der mittlere scheitert; erstes und drittes sind übernommen, und ein schon
    # fertiges Rezept ist während des weiteren Laufs nicht mehr gesperrt
    await as_db_user("admin")
    others = await _external_count(db_client)  # Altkandidaten anderer Tests scheitern unten
    order, by_url = await _three_candidates(db_client)
    first, middle, last = order
    fetched: list[str] = []
    locked: dict[str, bool] = {}

    async def _fetch(url: str) -> bytes:
        recipe_id = by_url.get(url)
        if recipe_id is None:
            raise image_download.ImageDownloadError("unreachable", "fremder Kandidat")
        for done in fetched:
            locked[f"{done} beim Laden von {recipe_id}"] = await _locked_elsewhere(db_engine, done)
        fetched.append(recipe_id)
        if recipe_id == middle:
            raise image_download.ImageDownloadError("unreachable", "Bild nicht erreichbar")
        return png()

    monkeypatch.setattr(image_download, "fetch_image_bytes", _fetch)

    r = await db_client.post("/api/v1/admin/migrate-images")

    assert r.status_code == 200, r.text
    assert r.json() == {"total_candidates": others + 3, "migrated": 2, "failed": others + 1}
    assert fetched == order
    assert locked and not any(locked.values()), locked
    for recipe_id in (first, last):
        detail = (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()
        assert detail["data"]["imageurl"] is None
        assert detail["first_image_id"]
    kept = (await db_client.get(f"/api/v1/recipes/{middle}")).json()
    assert kept["data"]["imageurl"] in by_url
    assert kept["first_image_id"] is None


async def test_migration_survives_db_error(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Ein DB-Fehler nach dem Ablegen des Fotos vergiftet die Transaktion des mittleren
    # Rezepts: Rollback, seine Dateien sind weg, die übrigen werden trotzdem übernommen
    await as_db_user("admin")
    order, by_url = await _three_candidates(db_client)
    first, middle, last = order
    real_adopt = image_download.adopt_linked_image
    middle_images: list[str] = []

    async def _fetch(url: str) -> bytes:
        if url not in by_url:
            raise image_download.ImageDownloadError("unreachable", "fremder Kandidat")
        return png()

    async def _adopt(recipe, db, uploaded_by=None, **kwargs):
        img = await real_adopt(recipe, db, uploaded_by, **kwargs)
        if str(recipe.id) == middle:
            middle_images.append(str(img.id))
            await db.execute(text("SELECT 1 / 0"))
        return img

    monkeypatch.setattr(image_download, "fetch_image_bytes", _fetch)
    monkeypatch.setattr(image_download, "adopt_linked_image", _adopt)

    r = await db_client.post("/api/v1/admin/migrate-images")

    assert r.status_code == 200, r.text
    assert r.json()["migrated"] == 2
    for recipe_id in (first, last):
        assert (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()["data"][
            "imageurl"
        ] is None
        assert len(await _photos(db_client, recipe_id)) == 1
    kept = (await db_client.get(f"/api/v1/recipes/{middle}")).json()
    assert kept["data"]["imageurl"] in by_url
    assert await _photos(db_client, middle) == []
    assert len(middle_images) == 1
    assert not [p for p in _files(uploads) if p.stem == middle_images[0]]
    # Die übernommenen Fotos behalten ihre Dateien
    for recipe_id in (first, last):
        (photo,) = await _photos(db_client, recipe_id)
        assert [p for p in _files(uploads) if p.stem == photo]


async def test_unexpected_error_never_breaks_save_or_migration(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Letzter Rückfall: Speichern und Sammellauf scheitern nie an einem einzelnen Bild
    await as_db_user("admin")
    broken = await _create(db_client, "Bricht", "https://example.org/bricht.jpg")
    fine = await _create(db_client, "Geht", "https://example.org/geht.jpg")

    async def _fetch(url: str) -> bytes:
        if "bricht" in url:
            raise RuntimeError("unerwartet")
        return png()

    monkeypatch.setattr(image_download, "fetch_image_bytes", _fetch)

    saved = await db_client.put(
        f"/api/v1/recipes/{broken}",
        json={"data": {"imageurl": "https://example.org/bricht.jpg"}},
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["data"]["imageurl"] == "https://example.org/bricht.jpg"

    r = await db_client.post("/api/v1/admin/migrate-images")
    assert r.status_code == 200, r.text
    assert r.json()["failed"] >= 1 and r.json()["migrated"] >= 1
    assert (await db_client.get(f"/api/v1/recipes/{fine}")).json()["data"]["imageurl"] is None
    kept = (await db_client.get(f"/api/v1/recipes/{broken}")).json()["data"]["imageurl"]
    assert kept == "https://example.org/bricht.jpg"


# ---------------------------------------------------------------------------
# Upload unter der Rezeptsperre (W.59)
# ---------------------------------------------------------------------------


async def _images(client: httpx.AsyncClient, recipe_id: str) -> list[dict]:
    return (await client.get(f"/api/v1/recipes/{recipe_id}/images")).json()


async def _post_upload(client: httpx.AsyncClient, recipe_id: str) -> httpx.Response:
    return await client.post(
        f"/api/v1/recipes/{recipe_id}/images",
        files={"file": ("bild.png", png(), "image/png")},
        data={"kind": "photo"},
    )


async def _until_waiting(engine: AsyncEngine, count: int) -> None:
    async with asyncio.timeout(10):
        while await waiting_on_locks(engine) < count:
            await asyncio.sleep(0.05)


def _hold_under_lock(monkeypatch: pytest.MonkeyPatch, module: object) -> asyncio.Event:
    """``next_sort_order`` in ``module`` wartet auf das Ereignis (läuft unter der Sperre)."""
    release = asyncio.Event()
    real = image_service.next_sort_order

    async def _held(*args, **kwargs) -> int:
        await release.wait()
        return await real(*args, **kwargs)

    monkeypatch.setattr(module, "next_sort_order", _held)
    return release


async def test_concurrent_uploads_get_distinct_sort_order(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, db_engine: AsyncEngine
) -> None:
    # Eine dritte Verbindung hält die Rezeptzeile, bis beide Uploads (nach der
    # Verarbeitung) warten. Ohne Sperre im Upload bekämen beide dieselbe sort_order.
    await as_db_user("editor")
    recipe_id = await _create(db_client, "Zwei Uploads", None)

    async with db_engine.connect() as holder:
        tx = await holder.begin()
        await holder.execute(
            text("SELECT id FROM recipes WHERE id = :id FOR UPDATE"), {"id": recipe_id}
        )
        requests = asyncio.gather(
            _post_upload(db_client, recipe_id), _post_upload(db_client, recipe_id)
        )
        try:
            await _until_waiting(db_engine, 2)
        finally:
            await tx.rollback()
        results = await requests

    assert [r.status_code for r in results] == [201, 201], [r.text for r in results]
    assert sorted(i["sort_order"] for i in await _images(db_client, recipe_id)) == [0, 1]


async def test_upload_waits_for_adoption(
    db_client: httpx.AsyncClient,
    as_db_user,
    uploads: Path,
    monkeypatch: pytest.MonkeyPatch,
    db_engine: AsyncEngine,
) -> None:
    # Die Übernahme hält die Sperre; der Upload wartet und legt danach sein Foto an
    # (ein hochgeladenes Foto ergänzt immer). Die Übernahme läuft genau einmal.
    await as_db_user("editor")
    recipe_id = await _create(db_client, "Übernahme zuerst", "https://example.org/a.jpg")
    urls = _serve(monkeypatch, png())
    release = _hold_under_lock(monkeypatch, image_download)

    adoption = asyncio.ensure_future(db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url"))
    async with asyncio.timeout(10):
        while not await _locked_elsewhere(db_engine, recipe_id):  # Übernahme sperrt
            await asyncio.sleep(0.05)
    upload = asyncio.ensure_future(_post_upload(db_client, recipe_id))
    try:
        await _until_waiting(db_engine, 1)
    finally:
        release.set()
    adopted, uploaded = await adoption, await upload

    assert adopted.status_code == 200, adopted.text
    assert uploaded.status_code == 201, uploaded.text
    images = await _images(db_client, recipe_id)
    assert [(i["kind"], i["sort_order"]) for i in images] == [("photo", 0), ("photo", 1)]
    assert images[1]["id"] == uploaded.json()["id"]
    assert urls == ["https://example.org/a.jpg"]
    detail = (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()
    assert detail["data"]["imageurl"] is None
    assert detail["first_image_id"] == images[0]["id"], "übernommenes Foto bleibt Titelbild"
    # Kein Link mehr, also keine zweite Übernahme
    assert (await db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url")).status_code == 422


async def test_adoption_waits_for_upload_and_sees_photo(
    db_client: httpx.AsyncClient,
    as_db_user,
    uploads: Path,
    monkeypatch: pytest.MonkeyPatch,
    db_engine: AsyncEngine,
) -> None:
    # Der Upload hält die Sperre; die Übernahme wartet, sieht danach das Foto: 409, Link
    # bleibt, die geladenen Dateien sind weg. Ohne Sperre im Upload: zwei Fotos.
    await as_db_user("editor")
    recipe_id = await _create(db_client, "Upload zuerst", "https://example.org/a.jpg")
    urls = _serve(monkeypatch, png())
    release = _hold_under_lock(monkeypatch, image_service)

    upload = asyncio.ensure_future(_post_upload(db_client, recipe_id))
    async with asyncio.timeout(10):
        while not await _locked_elsewhere(db_engine, recipe_id):  # Upload sperrt
            await asyncio.sleep(0.05)
    adoption = asyncio.ensure_future(db_client.post(f"/api/v1/recipes/{recipe_id}/image-from-url"))
    try:
        await _until_waiting(db_engine, 1)
    finally:
        release.set()
    uploaded, adopted = await upload, await adoption

    assert uploaded.status_code == 201, uploaded.text
    assert adopted.status_code == 409, adopted.text
    assert adopted.json()["detail"] == "Rezept hat schon ein Foto."
    assert len(urls) == 1, "die Übernahme hat vor der Sperre geladen"
    photo = uploaded.json()["id"]
    assert await _photos(db_client, recipe_id) == [photo]
    assert {p.stem for p in _files(uploads)} == {photo}
    detail = (await db_client.get(f"/api/v1/recipes/{recipe_id}")).json()
    assert detail["data"]["imageurl"] == "https://example.org/a.jpg"


async def test_upload_for_deleted_recipe_404_leaves_no_files(
    db_client: httpx.AsyncClient,
    as_db_user,
    uploads: Path,
    monkeypatch: pytest.MonkeyPatch,
    db_engine: AsyncEngine,
) -> None:
    # Das Rezept wird gelöscht, nachdem der Upload verarbeitet hat und bevor er sperrt
    from app.routes import images as images_route

    await as_db_user("editor")
    recipe_id = await _create(db_client, "Gleich weg", None)
    real_lock = images_route._lock_recipe_row
    stored: list[Path] = []

    async def _delete_then_lock(rid, db) -> None:
        stored.extend(_files(uploads))
        async with db_engine.begin() as conn:
            await conn.execute(text("DELETE FROM recipes WHERE id = :id"), {"id": recipe_id})
        await real_lock(rid, db)

    monkeypatch.setattr(images_route, "_lock_recipe_row", _delete_then_lock)

    r = await _post_upload(db_client, recipe_id)

    assert r.status_code == 404, r.text
    assert r.json()["detail"] == "Rezept nicht gefunden"
    assert stored, "Dateien lagen schon vor der Sperre"
    assert _files(uploads) == []
