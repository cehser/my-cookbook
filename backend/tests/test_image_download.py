"""Download einer Bild-URL (``fetch_image_bytes``) und Abruf einer Rezeptseite
(``fetch_page_html``, W.65): SSRF-Schutz, Grenzen, Fehlertexte.

Ohne Netz: Namensauflösung (``_resolve``) und HTTP (``_download_client`` mit
``httpx.MockTransport``) sind ersetzt (Fixtures ``resolve`` und ``serve`` in ``conftest``).
"""

import io
import struct
import uuid

import httpx
import pytest
from PIL import Image

from app.services import image_download
from app.services import images as image_service
from app.services.image_download import ImageDownloadError, fetch_image_bytes, fetch_page_html
from tests.conftest import PUBLIC_IP

pytestmark = pytest.mark.anyio

HTML = {"content-type": "text/html; charset=utf-8"}


def _jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (30, 20), (200, 80, 40)).save(buf, "JPEG")
    return buf.getvalue()


async def test_downloads_from_pinned_ip_with_hostname(resolve, serve) -> None:
    content = _jpeg()
    # image/jpg ist kein gültiger MIME-Typ, kommt aber vor; geprüft wird erst der Inhalt
    seen = serve(
        lambda _r: httpx.Response(200, content=content, headers={"content-type": "image/jpg"})
    )

    assert await fetch_image_bytes("https://bilder.example/a/b.jpg?x=1") == content

    (request,) = seen
    assert request.url.host == PUBLIC_IP, "verbunden wird mit der geprüften IP"
    assert request.url.path == "/a/b.jpg" and request.url.query == b"x=1"
    assert request.headers["host"] == "bilder.example"
    assert request.extensions["sni_hostname"] == "bilder.example"
    assert "python-httpx" not in request.headers["user-agent"]
    # Unkomprimiert, damit gzip das Größenlimit nicht vor der Prüfung aufbläht
    assert request.headers["accept-encoding"] == "identity"


async def test_ipv6_target_and_plain_http(resolve, serve) -> None:
    seen = serve(lambda _r: httpx.Response(200, content=b"x"))
    assert await fetch_image_bytes("http://cdn.example:8080/b.png") == b"x"
    (request,) = seen
    assert request.url.host == "2606:2800:21f:cb07::1"
    assert request.url.port == 8080
    assert request.headers["host"] == "cdn.example:8080"
    assert "sni_hostname" not in request.extensions


@pytest.mark.parametrize(
    "url", ["ftp://bilder.example/a.jpg", "file:///etc/passwd", "bild.jpg", "https://", "http//x"]
)
async def test_only_http_urls(resolve, serve, url: str) -> None:
    seen = serve(lambda _r: httpx.Response(200))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes(url)
    assert exc.value.kind == "not_allowed"
    assert not seen


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.1.2.3",
        "172.16.0.1",
        "192.168.178.1",
        "169.254.169.254",
        "100.64.0.1",
        "0.0.0.0",
        "224.0.0.1",
        "::1",
        "fe80::1",
        "fc00::1",
        "::ffff:127.0.0.1",
        "::ffff:192.168.0.1",
        # NAT64 mit eingebetteter interner IPv4, lokales NAT64-Präfix
        "64:ff9b::7f00:1",
        "64:ff9b::a9fe:a9fe",
        "64:ff9b:1::5db8:d70e",
        # IPv4-kompatibel (::a.b.c.d), 6to4 auf interne IPv4, Site-Local
        "::7f00:1",
        "::a00:5",
        "2002:7f00:1::1",
        "2002:c0a8:1::1",
        "fec0::1",
    ],
)
async def test_private_targets_rejected(resolve, serve, address: str) -> None:
    resolve["intern.example"] = [address]
    seen = serve(lambda _r: httpx.Response(200))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://intern.example/a.jpg")
    assert exc.value.kind == "not_allowed"
    assert not seen, "keine Verbindung zu internen Zielen"


async def test_private_ip_literal_rejected(resolve, serve) -> None:
    seen = serve(lambda _r: httpx.Response(200))
    for url in ("http://127.0.0.1:8000/api/health", "http://[::1]/x", "http://10.0.0.5/x"):
        with pytest.raises(ImageDownloadError) as exc:
            await fetch_image_bytes(url)
        assert exc.value.kind == "not_allowed"
    assert not seen


async def test_any_private_address_rejects_host(resolve, serve) -> None:
    # Ein öffentlicher und ein interner Eintrag: abgelehnt (sonst Glückssache je Verbindung)
    resolve["gemischt.example"] = [PUBLIC_IP, "10.0.0.1"]
    seen = serve(lambda _r: httpx.Response(200))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://gemischt.example/a.jpg")
    assert exc.value.kind == "not_allowed"
    assert not seen


@pytest.mark.parametrize(
    "location",
    [
        "http://169.254.169.254/latest/meta-data/",
        "http://localhost.example/x",
        "file:///etc/passwd",
    ],
)
async def test_redirect_to_private_target_rejected(resolve, serve, location: str) -> None:
    resolve["localhost.example"] = ["127.0.0.1"]
    seen = serve(lambda _r: httpx.Response(302, headers={"location": location}))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://bilder.example/a.jpg")
    assert exc.value.kind == "not_allowed"
    assert len(seen) == 1, "dem internen Ziel wird nicht gefolgt"


async def test_redirect_to_public_target_followed(resolve, serve) -> None:
    content = _jpeg()

    def handler(request: httpx.Request) -> httpx.Response:
        if request.headers["host"] == "bilder.example":
            return httpx.Response(301, headers={"location": "https://cdn.example/neu.jpg"})
        return httpx.Response(200, content=content)

    seen = serve(handler)
    assert await fetch_image_bytes("https://bilder.example/alt.jpg") == content
    assert [r.headers["host"] for r in seen] == ["bilder.example", "cdn.example"]
    assert seen[1].url.host == "2606:2800:21f:cb07::1"


async def test_relative_redirect_keeps_host(resolve, serve) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/alt.jpg":
            return httpx.Response(302, headers={"location": "/neu.jpg"})
        return httpx.Response(200, content=b"ok")

    seen = serve(handler)
    assert await fetch_image_bytes("https://bilder.example/alt.jpg") == b"ok"
    assert [(r.headers["host"], r.url.path) for r in seen] == [
        ("bilder.example", "/alt.jpg"),
        ("bilder.example", "/neu.jpg"),
    ]


async def test_too_many_redirects(resolve, serve) -> None:
    serve(lambda _r: httpx.Response(302, headers={"location": "/wieder"}))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://bilder.example/a.jpg")
    assert exc.value.kind == "unreachable"
    assert "Weiterleitungen" in str(exc.value)


async def test_http_error_status(resolve, serve) -> None:
    serve(lambda _r: httpx.Response(404))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://bilder.example/a.jpg")
    assert exc.value.kind == "unreachable"
    assert str(exc.value) == "Bild nicht erreichbar (HTTP 404)"


async def test_unknown_host(resolve, serve) -> None:
    serve(lambda _r: httpx.Response(200))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://unbekannt.example/a.jpg")
    assert exc.value.kind == "unreachable"


async def test_connection_error(resolve, serve) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    serve(handler)
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://bilder.example/a.jpg")
    assert exc.value.kind == "unreachable"
    assert str(exc.value) == "Bild nicht erreichbar"


async def test_too_large_by_content_length(resolve, serve, monkeypatch) -> None:
    monkeypatch.setattr(image_download, "MAX_BYTES", 100)
    serve(lambda _r: httpx.Response(200, content=b"x" * 101))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://bilder.example/a.jpg")
    assert exc.value.kind == "too_large"


async def test_too_large_while_streaming(resolve, serve, monkeypatch) -> None:
    monkeypatch.setattr(image_download, "MAX_BYTES", 100)

    async def chunks():
        for _ in range(5):
            yield b"x" * 40

    # Ohne Content-Length: Grenze greift beim Lesen
    serve(lambda _r: httpx.Response(200, content=chunks()))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://bilder.example/a.jpg")
    assert exc.value.kind == "too_large"


async def test_nat64_with_public_ipv4_allowed(resolve, serve) -> None:
    # NAT64 (64:ff9b::/96) auf eine öffentliche IPv4 bleibt erlaubt (IPv6-only-Netze)
    resolve["nat64.example"] = ["64:ff9b::5db8:d70e"]
    seen = serve(lambda _r: httpx.Response(200, content=b"x"))
    assert await fetch_image_bytes("https://nat64.example/a.jpg") == b"x"
    assert seen[0].url.host == "64:ff9b::5db8:d70e"


@pytest.mark.parametrize("location", ["http://[::1", "//[zz]/x", "https://[::1"])
async def test_invalid_redirect_location_not_allowed(resolve, serve, location: str) -> None:
    serve(lambda _r: httpx.Response(302, headers={"location": location}))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://bilder.example/a.jpg")
    assert exc.value.kind == "not_allowed"


async def test_falls_back_to_next_address(resolve, serve) -> None:
    # Container ohne IPv6: AAAA zuerst, Verbindung scheitert, IPv4 gelingt
    resolve["dual.example"] = ["2606:2800:21f:cb07::1", PUBLIC_IP]

    def handler(request: httpx.Request) -> httpx.Response:
        if ":" in request.url.host:
            raise httpx.ConnectError("Network is unreachable", request=request)
        return httpx.Response(200, content=b"v4")

    seen = serve(handler)
    assert await fetch_image_bytes("https://dual.example/a.jpg") == b"v4"
    assert [r.url.host for r in seen] == ["2606:2800:21f:cb07::1", PUBLIC_IP]
    assert all(r.headers["host"] == "dual.example" for r in seen)


async def test_all_addresses_fail(resolve, serve) -> None:
    resolve["dual.example"] = ["2606:2800:21f:cb07::1", PUBLIC_IP]

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("timeout", request=request)

    seen = serve(handler)
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_image_bytes("https://dual.example/a.jpg")
    assert exc.value.kind == "unreachable"
    assert len(seen) == 2


# --- Rezeptseite (fetch_page_html, W.65) ------------------------------------


async def test_page_fetched_pinned_with_final_url(resolve, serve) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/r":
            return httpx.Response(301, headers={"location": "https://cdn.example/rezept"})
        body = "<html><head><title>Käse</title></head></html>".encode("latin-1")
        return httpx.Response(
            200, content=body, headers={"content-type": "text/html; charset=ISO-8859-1"}
        )

    seen = serve(handler)
    page = await fetch_page_html("https://bilder.example/r")
    assert page.html.startswith("<html><head><title>Käse")
    assert page.url == "https://cdn.example/rezept", "Basis relativer Links nach Weiterleitung"
    assert seen[0].url.host == PUBLIC_IP
    assert seen[0].headers["accept"].startswith("text/html")
    assert seen[0].headers["accept-encoding"] == "identity"
    assert "python-httpx" not in seen[0].headers["user-agent"]


@pytest.mark.parametrize("content_type", ["application/json", "image/jpeg", None])
async def test_page_not_html(resolve, serve, content_type: str | None) -> None:
    headers = {"content-type": content_type} if content_type else {}
    serve(lambda _r: httpx.Response(200, content=b"<html></html>", headers=headers))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_page_html("https://bilder.example/r")
    assert exc.value.kind == "not_html"


async def test_page_too_large(resolve, serve, monkeypatch) -> None:
    monkeypatch.setattr(image_download, "PAGE_MAX_BYTES", 100)

    async def chunks():
        for _ in range(5):
            yield b"x" * 40

    serve(lambda _r: httpx.Response(200, content=chunks(), headers=HTML))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_page_html("https://bilder.example/r")
    assert exc.value.kind == "too_large"


async def test_page_private_target_and_redirect_rejected(resolve, serve) -> None:
    resolve["intern.example"] = ["10.0.0.7"]
    seen = serve(
        lambda _r: httpx.Response(302, headers={"location": "http://169.254.169.254/latest/"})
    )
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_page_html("http://intern.example/rezept")
    assert exc.value.kind == "not_allowed"
    assert not seen
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_page_html("https://bilder.example/rezept")
    assert exc.value.kind == "not_allowed"
    assert len(seen) == 1, "der Weiterleitung auf das interne Ziel wird nicht gefolgt"


async def test_page_http_error_carries_status(resolve, serve) -> None:
    serve(lambda _r: httpx.Response(403, headers=HTML))
    with pytest.raises(ImageDownloadError) as exc:
        await fetch_page_html("https://bilder.example/r")
    assert (exc.value.kind, exc.value.status) == ("unreachable", 403)


@pytest.fixture
def no_photo(monkeypatch: pytest.MonkeyPatch) -> None:
    # Ohne DB: Das Rezept hat noch kein Foto (Prüfung vor dem Download)
    async def _no(*_args, **_kwargs) -> bool:
        return False

    monkeypatch.setattr(image_download, "_has_photo", _no)


@pytest.mark.parametrize("error", [EOFError(), SyntaxError("broken PNG"), struct.error("x")])
async def test_any_pillow_error_is_not_image(
    resolve, serve, no_photo, monkeypatch: pytest.MonkeyPatch, error: Exception
) -> None:
    serve(lambda _r: httpx.Response(200, content=b"\x89PNG kaputt"))

    def _broken(*_args, **_kwargs):
        raise error

    monkeypatch.setattr(image_download, "store_image_stream", _broken)
    with pytest.raises(ImageDownloadError) as exc:
        await image_download.download_and_store_image(
            "https://bilder.example/a.png",
            uuid.uuid4(),
            db=None,  # type: ignore[arg-type]
        )
    assert exc.value.kind == "not_image"


async def test_truncated_gif_is_not_image(
    resolve, serve, no_photo, monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    # Echter Pillow-Fehler jenseits von OSError/ValueError: abgeschnittenes GIF
    monkeypatch.setattr(image_service, "UPLOAD_DIR", tmp_path)
    buf = io.BytesIO()
    Image.new("RGB", (30, 20), (200, 80, 40)).save(buf, "GIF")
    serve(lambda _r: httpx.Response(200, content=buf.getvalue()[:20]))
    with pytest.raises(ImageDownloadError) as exc:
        await image_download.download_and_store_image(
            "https://bilder.example/a.gif",
            uuid.uuid4(),
            db=None,  # type: ignore[arg-type]
        )
    assert exc.value.kind == "not_image"
    assert not [p for p in tmp_path.rglob("*") if p.is_file()]
