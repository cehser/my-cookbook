"""Import ``POST /v1/admin/import`` gegen die echte DB und ein temporäres ``UPLOAD_DIR``."""

import io
import json
import uuid
import zipfile
from datetime import datetime
from pathlib import Path

import httpx
import pytest
from PIL import Image
from sqlalchemy import select

from app.models.image import RecipeImage
from app.models.recipe import Recipe
from app.models.user import AppUser
from app.services import images as image_service
from app.services import import_zip

pytestmark = pytest.mark.anyio

IMPORT = "/api/v1/admin/import"


@pytest.fixture
def uploads(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "uploads"
    path.mkdir()
    monkeypatch.setattr(image_service, "UPLOAD_DIR", path)
    return path


@pytest.fixture
async def clean_recipes(db_session) -> None:
    """Rezepte anderer Tests entfernen: Der Rundlauf vergleicht den ganzen Bestand."""
    for recipe in (await db_session.execute(select(Recipe))).scalars():
        await db_session.delete(recipe)
    await db_session.commit()


def _image_bytes(fmt: str, color: tuple[int, int, int] = (40, 120, 200)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (60, 40), color).save(buf, fmt)
    return buf.getvalue()


def _zip(recipes: list[dict], images: dict[str, bytes] | None = None, **extra: bytes) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("manifest.json", json.dumps({"format": "my-cookbook-export", "version": 1}))
        for doc in recipes:
            zf.writestr(f"recipes/{doc['id']}.json", json.dumps(doc))
        for name, content in (images or {}).items():
            zf.writestr(name, content)
        for name, content in extra.items():
            zf.writestr(name, content)
    return buf.getvalue()


def _doc(name: str = "Import", **fields) -> dict:
    return {
        "id": str(uuid.uuid4()),
        "recipe_name": name,
        "data": {"ingredients": [{"name": "Mehl"}], "steps": [{"step": "Rühren"}]},
        "tags": [],
        "created_at": "2024-05-01T10:00:00+00:00",
        "created_by": None,
        "updated_by": None,
        "images": [],
        **fields,
    }


async def _import(client: httpx.AsyncClient, content: bytes, on_conflict: str = "skip") -> dict:
    r = await client.post(
        IMPORT,
        params={"on_conflict": on_conflict},
        files={"file": ("export.zip", content, "application/zip")},
    )
    assert r.status_code == 200, r.text
    return r.json()


async def _upload(client, recipe_id: str, name: str, content: bytes, mime: str, kind: str) -> dict:
    r = await client.post(
        f"/api/v1/recipes/{recipe_id}/images",
        files={"file": (name, content, mime)},
        data={"kind": kind},
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _snapshot(client: httpx.AsyncClient) -> dict:
    """Rezepte mit Tags und Bildern, wie sie die API liefert (ohne ``updated_*``)."""
    items = (await client.get("/api/v1/recipes", params={"page_size": 200})).json()["items"]
    result = {}
    for item in items:
        detail = (await client.get(f"/api/v1/recipes/{item['id']}")).json()
        imgs = (await client.get(f"/api/v1/recipes/{item['id']}/images")).json()
        result[item["id"]] = {
            "recipe_name": detail["recipe_name"],
            "data": detail["data"],
            "tags": detail["tags"],
            "first_image_id": detail["first_image_id"],
            "created_by": detail["created_by"],
            "created_at": datetime.fromisoformat(detail["created_at"]),
            # Ohne file_size: Bei einem WebP-Upload exportiert 11.1 die optimierte Fassung
            # (das Original wurde überschrieben), deren Größe weicht vom Upload ab
            "images": [(i["id"], i["kind"], i["sort_order"], i["filename"]) for i in imgs],
        }
    return result


async def test_roundtrip_export_import(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, clean_recipes
) -> None:
    await as_db_user("admin")
    first = (
        await db_client.post(
            "/api/v1/recipes",
            json={
                "recipe_name": "Kuchen",
                "data": {"author": "CI", "prep_time": 30, "ingredients": [{"name": "Ei"}]},
                "tags": ["Backen", "Süß"],
            },
        )
    ).json()
    second = (await db_client.post("/api/v1/recipes", json={"recipe_name": "Suppe"})).json()
    await _upload(db_client, first["id"], "foto.jpg", _image_bytes("JPEG"), "image/jpeg", "photo")
    await _upload(db_client, first["id"], "zwei.png", _image_bytes("PNG"), "image/png", "photo")
    await _upload(
        db_client, first["id"], "seite.webp", _image_bytes("WEBP"), "image/webp", "source"
    )
    before = await _snapshot(db_client)
    assert len(before) == 2

    export = await db_client.get("/api/v1/admin/export")
    assert export.status_code == 200
    for recipe_id in (first["id"], second["id"]):
        assert (await db_client.delete(f"/api/v1/recipes/{recipe_id}")).status_code == 204
    assert await _snapshot(db_client) == {}

    summary = await _import(db_client, export.content)
    assert summary == {
        "created": 2,
        "skipped": 0,
        "overwritten": 0,
        "failed": 0,
        "images": 3,
        "errors": [],
    }
    after = await _snapshot(db_client)
    assert after.keys() == before.keys()
    for rid, expected in before.items():
        for key, value in expected.items():
            assert after[rid][key] == value, (rid, key)
    # Thumbnails neu erzeugt, Originale mit Endung aus dem Inhalt
    for image_id, *_ in before[first["id"]]["images"]:
        r = await db_client.get(f"/api/v1/images/{image_id}/thumbnail")
        assert r.status_code == 200 and r.content.startswith(b"RIFF")
    originals = uploads / first["id"] / "originals"
    assert {p.suffix for p in originals.iterdir()} == {".jpg", ".png", ".webp"}


async def test_skip_and_overwrite(
    db_client: httpx.AsyncClient, as_db_user, db_session, uploads: Path
) -> None:
    await as_db_user("admin")
    image_id = str(uuid.uuid4())
    doc = _doc(
        "Original",
        tags=["Alt"],
        images=[
            {
                "id": image_id,
                "kind": "photo",
                "sort_order": 0,
                "filename": "a.jpg",
                "mime_type": "image/webp",
                "file": f"images/{image_id}.jpg",
            }
        ],
    )
    content = _zip([doc], {f"images/{image_id}.jpg": _image_bytes("JPEG")})
    assert (await _import(db_client, content))["created"] == 1
    rid = doc["id"]

    # Lokal ändern: anderer Name, Tags, zusätzliches Bild
    r = await db_client.put(
        f"/api/v1/recipes/{rid}", json={"recipe_name": "Geändert", "tags": ["Neu"]}
    )
    assert r.status_code == 200
    extra = await _upload(db_client, rid, "b.png", _image_bytes("PNG"), "image/png", "photo")

    summary = await _import(db_client, content, "skip")
    assert (summary["skipped"], summary["created"], summary["overwritten"]) == (1, 0, 0)
    detail = (await db_client.get(f"/api/v1/recipes/{rid}")).json()
    assert (detail["recipe_name"], detail["tags"]) == ("Geändert", ["Neu"])

    old_files = sorted(p.name for p in (uploads / rid).rglob("*") if p.is_file())
    summary = await _import(db_client, content, "overwrite")
    assert (summary["overwritten"], summary["skipped"], summary["images"]) == (1, 0, 1)
    detail = (await db_client.get(f"/api/v1/recipes/{rid}")).json()
    assert (detail["recipe_name"], detail["tags"]) == ("Original", ["Alt"])
    imgs = (await db_client.get(f"/api/v1/recipes/{rid}/images")).json()
    assert len(imgs) == 1 and imgs[0]["filename"] == "a.jpg"
    # Die Bild-ID war schon vergeben (ersetztes Bild): neu, alte Dateien weg
    assert imgs[0]["id"] not in (image_id, extra["id"])
    files = {p.name for p in (uploads / rid).rglob("*") if p.is_file()}
    assert not files & set(old_files)
    assert files == {f"{imgs[0]['id']}.jpg", f"{imgs[0]['id']}.webp"}
    await db_client.delete(f"/api/v1/recipes/{rid}")


async def test_broken_recipe_listed_rest_imported(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path
) -> None:
    await as_db_user("admin")
    good = _doc("Gut")
    invalid = _doc("Ungültig", data={"ingredients": "kein Array"})
    unreadable_id = str(uuid.uuid4())
    bad_image_id = str(uuid.uuid4())
    bad_image = _doc(
        "Kaputtes Bild",
        images=[{"id": bad_image_id, "kind": "photo", "file": f"images/{bad_image_id}.jpg"}],
    )
    content = _zip(
        [good, invalid, bad_image],
        {f"images/{bad_image_id}.jpg": b"kein Bild"},
        **{f"recipes/{unreadable_id}.json": b"{kaputt"},
    )
    summary = await _import(db_client, content)
    assert (summary["created"], summary["failed"]) == (1, 3)
    errors = {e["id"]: e for e in summary["errors"]}
    assert errors[invalid["id"]]["recipe_name"] == "Ungültig"
    assert "data.ingredients" in errors[invalid["id"]]["reason"]
    assert "nicht lesbar" in errors[unreadable_id]["reason"]
    assert "Bildverarbeitung" in errors[bad_image["id"]]["reason"]
    for failed in (invalid["id"], bad_image["id"], unreadable_id):
        assert (await db_client.get(f"/api/v1/recipes/{failed}")).status_code == 404
    assert not (uploads / bad_image["id"]).exists() or not any(
        p.is_file() for p in (uploads / bad_image["id"]).rglob("*")
    )
    assert (await db_client.get(f"/api/v1/recipes/{good['id']}")).status_code == 200
    await db_client.delete(f"/api/v1/recipes/{good['id']}")


async def test_zip_slip_rejected(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, tmp_path: Path
) -> None:
    await as_db_user("admin")
    image_id = str(uuid.uuid4())
    doc = _doc(
        "Slip",
        images=[{"id": image_id, "kind": "photo", "file": "images/../../evil.jpg"}],
    )
    content = _zip(
        [doc],
        {"images/../../evil.jpg": _image_bytes("JPEG")},
        **{"recipes/../../evil.json": json.dumps(_doc()).encode()},
    )
    summary = await _import(db_client, content)
    assert (summary["created"], summary["failed"]) == (0, 2)
    reasons = sorted(e["reason"] for e in summary["errors"])
    assert reasons[0].startswith("Ungültiger Bildpfad im ZIP")
    assert reasons[1].startswith("Ungültiger Pfad im ZIP")
    assert not list(tmp_path.rglob("evil*"))
    assert (await db_client.get(f"/api/v1/recipes/{doc['id']}")).status_code == 404


async def test_text_times_converted(db_client: httpx.AsyncClient, as_db_user, uploads) -> None:
    await as_db_user("admin")
    doc = _doc(
        "Alt",
        data={
            "prep_time": "45 Min.",
            "bake_time": "1,5 Std.",
            "cook_time": "ca. 10 Min.",
            "ingredients": [{"name": "Mehl"}],
        },
    )
    assert (await _import(db_client, _zip([doc])))["created"] == 1
    data = (await db_client.get(f"/api/v1/recipes/{doc['id']}")).json()["data"]
    assert (data["prep_time"], data["bake_time"], data["cook_time"]) == (45, 90, None)
    assert "ca. 10 Min." in data["notes"]
    await db_client.delete(f"/api/v1/recipes/{doc['id']}")


async def test_created_by_known_or_admin(
    db_client: httpx.AsyncClient, as_db_user, db_session, uploads
) -> None:
    author = AppUser(oidc_sub=uuid.uuid4(), display_name="Autor", role="editor", settings=None)
    db_session.add(author)
    await db_session.commit()
    admin = await as_db_user("admin")
    known = _doc("Bekannt", created_by=str(author.oidc_sub), updated_by=str(author.oidc_sub))
    unknown = _doc("Unbekannt", created_by=str(uuid.uuid4()))
    assert (await _import(db_client, _zip([known, unknown])))["created"] == 2

    rows = {
        r.recipe_name: r
        for r in (
            await db_session.execute(
                select(Recipe).where(
                    Recipe.id.in_([uuid.UUID(known["id"]), uuid.UUID(unknown["id"])])
                )
            )
        ).scalars()
    }
    assert rows["Bekannt"].created_by == author.oidc_sub
    assert rows["Bekannt"].updated_by == author.oidc_sub
    assert rows["Unbekannt"].created_by == admin.oidc_sub
    assert rows["Unbekannt"].updated_by == admin.oidc_sub
    # created_at aus dem Export, updated_at = Zeitpunkt des Imports
    assert rows["Bekannt"].created_at == datetime.fromisoformat("2024-05-01T10:00:00+00:00")
    assert rows["Bekannt"].updated_at > rows["Bekannt"].created_at
    for doc in (known, unknown):
        await db_client.delete(f"/api/v1/recipes/{doc['id']}")


async def test_foreign_image_id_gets_new_id(
    db_client: httpx.AsyncClient, as_db_user, db_session, uploads
) -> None:
    await as_db_user("admin")
    other = (await db_client.post("/api/v1/recipes", json={"recipe_name": "Fremd"})).json()
    taken = await _upload(
        db_client, other["id"], "x.jpg", _image_bytes("JPEG"), "image/jpeg", "photo"
    )
    doc = _doc(
        "Kollision",
        images=[{"id": taken["id"], "kind": "photo", "file": f"images/{taken['id']}.png"}],
    )
    content = _zip([doc], {f"images/{taken['id']}.png": _image_bytes("PNG")})
    assert (await _import(db_client, content))["images"] == 1
    rows = (
        (
            await db_session.execute(
                select(RecipeImage).where(RecipeImage.recipe_id == uuid.UUID(doc["id"]))
            )
        )
        .scalars()
        .all()
    )
    assert len(rows) == 1 and str(rows[0].id) != taken["id"]
    # Das fremde Bild ist unberührt
    assert (await db_client.get(f"/api/v1/images/{taken['id']}")).status_code == 200
    for rid in (doc["id"], other["id"]):
        await db_client.delete(f"/api/v1/recipes/{rid}")


async def test_non_admin_403(db_client: httpx.AsyncClient, as_db_user) -> None:
    await as_db_user("editor")
    r = await db_client.post(IMPORT, files={"file": ("e.zip", _zip([_doc()]), "application/zip")})
    assert r.status_code == 403


async def test_image_over_limit_fails_recipe(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await as_db_user("admin")
    monkeypatch.setattr(import_zip, "MAX_IMAGE_BYTES", 100)
    image_id = str(uuid.uuid4())
    doc = _doc("Großes Bild", images=[{"id": image_id, "file": f"images/{image_id}.jpg"}])
    summary = await _import(
        db_client, _zip([doc], {f"images/{image_id}.jpg": _image_bytes("JPEG")})
    )
    assert (summary["created"], summary["failed"]) == (0, 1)
    assert summary["errors"][0]["reason"].startswith(f"Bild {image_id} zu groß")
    assert not (uploads / doc["id"]).exists()


async def test_nil_uuid_rejected(db_client: httpx.AsyncClient, as_db_user, uploads) -> None:
    await as_db_user("admin")
    nil = "00000000-0000-0000-0000-000000000000"
    summary = await _import(db_client, _zip([_doc("Nil", id=nil)]))
    assert (summary["created"], summary["failed"]) == (0, 1)
    assert summary["errors"][0]["id"] == nil
    assert "Nil-UUID" in summary["errors"][0]["reason"]
    assert (await db_client.get(f"/api/v1/recipes/{nil}")).status_code == 404


@pytest.mark.filterwarnings("ignore:Duplicate name")
async def test_duplicate_entries_reported(
    db_client: httpx.AsyncClient, as_db_user, uploads: Path
) -> None:
    await as_db_user("admin")
    twice = _doc("Doppelt")
    image_id = str(uuid.uuid4())
    shared = _doc("Doppeltes Bild", images=[{"id": image_id, "file": f"images/{image_id}.jpg"}])
    single = _doc("Einmal")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("manifest.json", json.dumps({"format": "my-cookbook-export", "version": 1}))
        for doc in (twice, twice, shared, single):
            zf.writestr(f"recipes/{doc['id']}.json", json.dumps(doc))
        for _ in range(2):
            zf.writestr(f"images/{image_id}.jpg", _image_bytes("JPEG"))
    summary = await _import(db_client, buf.getvalue())
    assert (summary["created"], summary["failed"]) == (1, 2)
    errors = {e["id"]: e["reason"] for e in summary["errors"]}
    assert errors[twice["id"]] == "Rezept doppelt im ZIP, nicht importiert"
    assert errors[shared["id"]].startswith("Bilddatei doppelt im ZIP")
    for doc, status in ((twice, 404), (shared, 404), (single, 200)):
        assert (await db_client.get(f"/api/v1/recipes/{doc['id']}")).status_code == status
    await db_client.delete(f"/api/v1/recipes/{single['id']}")
