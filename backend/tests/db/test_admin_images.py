"""Zählung ``GET /v1/admin/external-images`` gegen die echte DB."""

import io
from pathlib import Path

import httpx
import pytest
from PIL import Image

from app.routes import recipes as recipe_routes
from app.services import images as image_service

pytestmark = pytest.mark.anyio


async def _no_download(*_args, **_kwargs):
    # Download scheitert: Die URL bleibt im Rezept (wie bei toten Links)
    return None


async def _create(client: httpx.AsyncClient, name: str, imageurl: str | None) -> str:
    r = await client.post(
        "/api/v1/recipes", json={"recipe_name": name, "data": {"imageurl": imageurl}}
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def _upload(client: httpx.AsyncClient, recipe_id: str, kind: str) -> None:
    buf = io.BytesIO()
    Image.new("RGB", (40, 30), (200, 80, 40)).save(buf, "PNG")
    r = await client.post(
        f"/api/v1/recipes/{recipe_id}/images",
        files={"file": ("bild.png", buf.getvalue(), "image/png")},
        data={"kind": kind},
    )
    assert r.status_code == 201, r.text


async def test_count_external_images(
    db_client: httpx.AsyncClient, as_db_user, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(image_service, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(recipe_routes, "download_and_store_image", _no_download)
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
