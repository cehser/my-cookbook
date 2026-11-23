"""Import ``POST /v1/admin/import`` ohne DB: Größe, Format und Bildablage aus einem Strom."""

import io
import json
import uuid
import zipfile
from pathlib import Path

import httpx
import pytest
from PIL import Image

from app.config import settings
from app.services import images as image_service

pytestmark = pytest.mark.anyio

URL = "/api/v1/admin/import"


def _zip(entries: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, content in entries.items():
            zf.writestr(name, content)
    return buf.getvalue()


def _manifest(**overrides: object) -> bytes:
    return json.dumps({"format": "my-cookbook-export", "version": 1, **overrides}).encode()


async def _post(client: httpx.AsyncClient, content: bytes) -> httpx.Response:
    return await client.post(URL, files={"file": ("export.zip", content, "application/zip")})


@pytest.mark.parametrize(
    ("content", "detail"),
    [
        (b"kein zip", "Keine gültige ZIP-Datei"),
        (_zip({"recipes/x.json": b"{}"}), "manifest.json fehlt"),
        (_zip({"manifest.json": b"{kaputt"}), "manifest.json ist nicht lesbar"),
        (_zip({"manifest.json": _manifest(format="anders")}), "Kein my-cookbook-Export"),
        (_zip({"manifest.json": _manifest(version=2)}), "Exportversion 2"),
    ],
)
async def test_wrong_format_422(
    client: httpx.AsyncClient, as_role, content: bytes, detail: str
) -> None:
    as_role("admin")
    r = await _post(client, content)
    assert r.status_code == 422
    assert detail in r.json()["detail"]


async def test_without_file_422(client: httpx.AsyncClient, as_role) -> None:
    as_role("admin")
    r = await client.post(URL, data={"other": "x"})
    assert r.status_code == 422
    assert "file" in r.json()["detail"]


async def test_too_large_413(
    client: httpx.AsyncClient, as_role, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_role("admin")
    monkeypatch.setattr(settings, "max_import_size_mb", 0)
    r = await _post(client, _zip({"manifest.json": _manifest()}))
    assert r.status_code == 413
    assert "Maximum: 0 MB" in r.json()["detail"]


async def test_on_conflict_validated(client: httpx.AsyncClient, as_role) -> None:
    as_role("admin")
    r = await client.post(URL, params={"on_conflict": "merge"}, files={"file": ("a", b"x")})
    assert r.status_code == 422


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (30, 20), (200, 30, 30)).save(buf, "PNG")
    return buf.getvalue()


def test_store_image_stream_ext_from_content(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(image_service, "UPLOAD_DIR", tmp_path)
    recipe_id, image_id = uuid.uuid4(), uuid.uuid4()
    stored = image_service.store_image_stream(recipe_id, image_id, io.BytesIO(_png()))
    originals = tmp_path / str(recipe_id) / "originals"
    assert stored.base_name == f"{image_id}.png"
    assert sorted(p.name for p in originals.iterdir()) == [f"{image_id}.png", f"{image_id}.webp"]
    assert (tmp_path / stored.thumbnail_path).is_file()


def test_store_image_stream_rejects_non_image(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(image_service, "UPLOAD_DIR", tmp_path)
    recipe_id = uuid.uuid4()
    with pytest.raises(Exception):  # noqa: B017 - Pillow wirft UnidentifiedImageError
        image_service.store_image_stream(recipe_id, uuid.uuid4(), io.BytesIO(b"<svg/>"))
    assert not any(p.is_file() for p in (tmp_path / str(recipe_id)).rglob("*"))
