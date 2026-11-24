"""AI-Routen und Admin-Einstellungen: Rollen, fehlender Key, Fehlerabbildung, Antwortformat.

OpenAI wird nie aufgerufen: ohne Key bricht jede Route vorher mit 503 ab, der
Happy Path läuft gegen einen Fake-Client.
"""

import asyncio
import base64
from pathlib import Path

import httpx
import openai
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.config import settings
from app.routes import ai as ai_routes
from app.schemas.ai import AIRecipe
from app.services import page_image
from app.services.image_download import FetchedPage
from app.services.openai_client import translate_openai_error
from app.services.site_settings import SITE_DEFAULTS

pytestmark = pytest.mark.anyio

IMAGE = {"files": ("foto.png", b"PNG-fake", "image/png")}

RECIPE_JSON = {
    "recipe_name": "Pfannkuchen",
    "subtitle": None,
    "author": None,
    "source_url": None,
    "source_book": None,
    "prep_time": 10,
    "cook_time": None,
    "bake_time": None,
    "total_time": 90,
    "yields": [{"unit": "Portionen", "value": 4}],
    "ingredients": [
        {"name": "Mehl", "amounts": [{"amount": 250, "unit": "g"}], "section": ""},
        {"name": "Salz", "amounts": [{"amount": None, "unit": ""}], "section": ""},
    ],
    "steps": [{"step": "Verrühren.", "notes": [], "section": ""}],
    "sections": [{"section": ""}],
    "imageurl": None,
    "recalc_exp": 1,
}

REQUEST = httpx.Request("POST", "https://api.openai.com/v1/responses")


def _status_error(cls: type[openai.APIStatusError], code: int, body=None):
    return cls("boom", response=httpx.Response(code, request=REQUEST), body=body)


@pytest.fixture(autouse=True)
def _no_network(resolve) -> None:
    """URL-Import ruft die Seite selbst ab: nie ins Netz (unbekannte Hosts scheitern)."""


@pytest.fixture
def no_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "openai_api_key", "")


@pytest.fixture
def with_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "openai_api_key", "sk-test-secret")


# --- Rollen ----------------------------------------------------------------


@pytest.mark.parametrize("path", ["/api/v1/ai/import", "/api/v1/ai/import/image"])
async def test_ai_without_token_401(client: httpx.AsyncClient, override_db, path: str) -> None:
    response = await client.post(path, json={"text": "x"})
    assert response.status_code == 401


@pytest.mark.parametrize("role", ["pending", "readonly"])
async def test_ai_below_editor_403(client: httpx.AsyncClient, as_role, with_key, role: str) -> None:
    as_role(role)
    assert (await client.post("/api/v1/ai/import", json={"text": "x"})).status_code == 403
    assert (await client.post("/api/v1/ai/import/image", files=IMAGE)).status_code == 403


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/v1/admin/settings"),
        ("PUT", "/api/v1/admin/settings"),
        ("POST", "/api/v1/admin/ai/test"),
    ],
)
async def test_admin_ai_endpoints_editor_403(
    client: httpx.AsyncClient, as_role, method: str, path: str
) -> None:
    as_role("editor")
    assert (await client.request(method, path, json={})).status_code == 403


# --- Fehlender Key ----------------------------------------------------------


async def test_import_text_without_key_503(client: httpx.AsyncClient, as_role, no_key) -> None:
    as_role("editor")
    response = await client.post("/api/v1/ai/import", json={"text": "Rezept"})
    assert response.status_code == 503
    assert "API-Key" in response.json()["detail"]


async def test_import_image_without_key_503(client: httpx.AsyncClient, as_role, no_key) -> None:
    as_role("editor")
    response = await client.post("/api/v1/ai/import/image", files=IMAGE)
    assert response.status_code == 503


async def test_admin_test_without_key_503(
    client: httpx.AsyncClient, as_role, no_key, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_role("admin")

    async def _settings(_db):
        return dict(SITE_DEFAULTS)

    monkeypatch.setattr("app.routes.admin.get_site_settings", _settings)
    assert (await client.post("/api/v1/admin/ai/test")).status_code == 503


async def test_admin_put_model_without_key_503(client: httpx.AsyncClient, as_role, no_key) -> None:
    as_role("admin")
    response = await client.put("/api/v1/admin/settings", json={"ai_model_text": "gpt-6-luna"})
    assert response.status_code == 503


async def test_admin_put_invalid_model_id_422(client: httpx.AsyncClient, as_role, with_key) -> None:
    as_role("admin")
    response = await client.put("/api/v1/admin/settings", json={"ai_model_text": "../x y"})
    assert response.status_code == 422


# --- Validierung / Antwort ---------------------------------------------------


async def test_import_text_empty_400(client: httpx.AsyncClient, as_role, with_key) -> None:
    as_role("editor")
    assert (await client.post("/api/v1/ai/import", json={"text": "  "})).status_code == 400


async def test_import_image_not_an_image_400(client: httpx.AsyncClient, as_role, with_key) -> None:
    as_role("editor")
    files = {"files": ("a.txt", b"x", "text/plain")}
    assert (await client.post("/api/v1/ai/import/image", files=files)).status_code == 400


async def test_import_image_too_large_413(
    client: httpx.AsyncClient, as_role, with_key, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_role("editor")
    monkeypatch.setattr(ai_routes, "MAX_IMAGE_MB", 0)
    response = await client.post("/api/v1/ai/import/image", files=IMAGE)
    assert response.status_code == 413
    assert "zu groß" in response.json()["detail"]


async def test_import_image_total_too_large_413(
    client: httpx.AsyncClient, as_role, with_key, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_role("editor")
    monkeypatch.setattr(ai_routes, "MAX_TOTAL_MB", 0)
    response = await client.post("/api/v1/ai/import/image", files=IMAGE)
    assert response.status_code == 413
    assert "gesamt" in response.json()["detail"]


async def test_import_image_none_422(client: httpx.AsyncClient, as_role, with_key) -> None:
    as_role("editor")
    response = await client.post("/api/v1/ai/import/image")
    assert response.status_code == 422
    assert "Kein Bild" in response.json()["detail"]


async def test_import_image_too_many_pages_422(
    client: httpx.AsyncClient, as_role, with_key
) -> None:
    as_role("editor")
    files = [("files", (f"{i}.png", b"x", "image/png")) for i in range(ai_routes.MAX_PAGES + 1)]
    response = await client.post("/api/v1/ai/import/image", files=files)
    assert response.status_code == 422
    assert "Zu viele Seiten" in response.json()["detail"]


class _FakeResponses:
    def __init__(self, parsed, error: Exception | None = None, status: str = "completed") -> None:
        self.parsed = parsed
        self.error = error
        self.status = status
        self.calls: list[dict] = []

    async def parse(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return type(
            "R",
            (),
            {"output_parsed": self.parsed, "status": self.status, "incomplete_details": None},
        )()


def _install_fake(monkeypatch: pytest.MonkeyPatch, responses: _FakeResponses) -> None:
    async def _settings(_db):
        return {**SITE_DEFAULTS, "ai_model_text": "text-model", "ai_model_image": "image-model"}

    monkeypatch.setattr(ai_routes, "get_site_settings", _settings)
    monkeypatch.setattr(ai_routes, "get_client", lambda: type("C", (), {"responses": responses})())


async def test_import_text_uses_admin_model_and_returns_recipe(
    client: httpx.AsyncClient, as_role, with_key, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_role("editor")
    fake = _FakeResponses(AIRecipe.model_validate(RECIPE_JSON))
    _install_fake(monkeypatch, fake)

    response = await client.post(
        "/api/v1/ai/import", json={"text": "Pfannkuchen", "model": "gpt-teuer"}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["model"] == "text-model"
    assert body["recipe"]["ingredients"][0]["amounts"][0]["amount"] == 250
    assert body["recipe"]["ingredients"][1]["amounts"][0]["amount"] is None
    assert body["recipe"]["prep_time"] == 10  # Zeiten als Minuten (U.20)
    assert body["recipe"]["total_time"] == 90
    assert body["recipe"]["bake_time"] is None
    assert fake.calls[0]["model"] == "text-model"  # Modell im Body wird ignoriert
    assert "tools" not in fake.calls[0]
    assert "sk-test-secret" not in response.text


async def test_import_url_uses_web_search(
    client: httpx.AsyncClient, as_role, with_key, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_role("editor")
    fake = _FakeResponses(AIRecipe.model_validate(RECIPE_JSON))
    _install_fake(monkeypatch, fake)
    await client.post("/api/v1/ai/import", json={"text": " https://example.com/r "})
    assert fake.calls[0]["tools"] == [{"type": "web_search"}]


# --- URL-Import: eigenes Bild (W.65) -----------------------------------------

FIXTURES = Path(__file__).parent / "fixtures"
CHEFKOCH_PATH = "/rezepte/4338851730109694/Lemon-Tree-Zitronenpasta-mit-Haehnchen.html"
CHEFKOCH_960 = (
    "https://img.chefkoch-cdn.de/rezepte/4338851730109694/bilder/1573289/crop-960x540/"
    "lemon-tree-zitronenpasta-mit-haehnchen.jpg"
)
CHEFKOCH_640 = CHEFKOCH_960.replace("crop-960x540", "crop-640x427")
HTML_HEADERS = {"content-type": "text/html; charset=utf-8"}


def _recipe(imageurl: str | None) -> AIRecipe:
    return AIRecipe.model_validate({**RECIPE_JSON, "imageurl": imageurl})


async def _import_url(client: httpx.AsyncClient, url: str) -> dict:
    response = await client.post("/api/v1/ai/import", json={"text": url})
    assert response.status_code == 200, response.text
    return response.json()


async def test_url_import_prefers_jsonld_image(
    client, as_role, with_key, monkeypatch, resolve, serve, caplog
) -> None:
    as_role("editor")
    resolve["www.chefkoch.de"] = ["93.184.215.14"]
    html = (FIXTURES / "chefkoch_lemon_tree.html").read_bytes()
    seen = serve(lambda _r: httpx.Response(200, content=html, headers=HTML_HEADERS))
    _install_fake(monkeypatch, _FakeResponses(_recipe(CHEFKOCH_640)))

    with caplog.at_level("INFO", logger="app.routes.ai"):
        body = await _import_url(client, f"https://www.chefkoch.de{CHEFKOCH_PATH}")

    assert body["recipe"]["imageurl"] == CHEFKOCH_960
    assert body["image_source"] == "jsonld"
    assert seen[0].headers["host"] == "www.chefkoch.de"
    assert "Bildquelle www.chefkoch.de: jsonld" in caplog.text
    assert "Zitronen" not in caplog.text, "kein Seiteninhalt im Log"


@pytest.mark.parametrize(("ai_link", "expected"), [(CHEFKOCH_640, "ai"), (None, None)])
async def test_url_import_fetch_fails_keeps_ai_link(
    client, as_role, with_key, monkeypatch, resolve, serve, caplog, ai_link, expected
) -> None:
    as_role("editor")
    resolve["www.chefkoch.de"] = ["93.184.215.14"]
    serve(lambda _r: httpx.Response(503, headers=HTML_HEADERS))
    _install_fake(monkeypatch, _FakeResponses(_recipe(ai_link)))

    with caplog.at_level("WARNING", logger="app.routes.ai"):
        body = await _import_url(client, f"https://www.chefkoch.de{CHEFKOCH_PATH}")

    assert body["recipe"]["imageurl"] == ai_link
    assert body["image_source"] == expected
    assert "Seitenabruf www.chefkoch.de gescheitert: unreachable (HTTP 503" in caplog.text


async def test_url_import_ai_link_not_in_page_dropped(
    client, as_role, with_key, monkeypatch, resolve, serve
) -> None:
    as_role("editor")
    page = b"<html><head><title>Rezept</title></head><body><p>Kein Bild</p></body></html>"
    serve(lambda _r: httpx.Response(200, content=page, headers=HTML_HEADERS))
    _install_fake(monkeypatch, _FakeResponses(_recipe("https://bilder.example/geraten.jpg")))

    body = await _import_url(client, "https://bilder.example/rezept")

    assert body["recipe"]["imageurl"] is None
    assert body["image_source"] is None


@pytest.mark.parametrize("redirect", [False, True], ids=["private-url", "redirect-private"])
async def test_url_import_private_target_not_fetched(
    client, as_role, with_key, monkeypatch, resolve, serve, redirect: bool
) -> None:
    as_role("editor")
    resolve["intern.example"] = ["192.168.178.1"]
    seen = serve(lambda _r: httpx.Response(302, headers={"location": "http://intern.example/x"}))
    _install_fake(monkeypatch, _FakeResponses(_recipe("https://bilder.example/r.jpg")))

    url = "https://bilder.example/umleitung" if redirect else "http://intern.example/rezept"
    body = await _import_url(client, url)

    # Import läuft trotzdem; ohne HTML gilt der KI-Link
    assert body["recipe"]["recipe_name"] == "Pfannkuchen"
    assert body["image_source"] == "ai"
    assert [r.headers["host"] for r in seen] == (["bilder.example"] if redirect else [])


async def test_url_import_fetch_runs_parallel_to_openai(
    client, as_role, with_key, monkeypatch
) -> None:
    as_role("editor")
    page_started = asyncio.Event()

    async def _fetch(url: str) -> FetchedPage:
        page_started.set()
        return FetchedPage(html="<html></html>", url=url)

    class _WaitsForPage(_FakeResponses):
        async def parse(self, **kwargs):
            # Liefe der Abruf erst nach OpenAI, wartete das hier vergeblich
            await asyncio.wait_for(page_started.wait(), timeout=5)
            return await super().parse(**kwargs)

    monkeypatch.setattr(ai_routes, "fetch_page_html", _fetch)
    _install_fake(monkeypatch, _WaitsForPage(_recipe(None)))
    body = await _import_url(client, "https://bilder.example/rezept")
    assert body["image_source"] is None


async def test_url_import_openai_error_cancels_fetch(
    client, as_role, with_key, monkeypatch
) -> None:
    as_role("editor")
    started = asyncio.Event()
    cancelled = asyncio.Event()

    async def _fetch(_url: str) -> FetchedPage:
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.set()
            raise
        raise AssertionError("unerreichbar")

    class _FailsAfterStart(_FakeResponses):
        async def parse(self, **kwargs):
            await asyncio.wait_for(started.wait(), timeout=5)
            return await super().parse(**kwargs)

    monkeypatch.setattr(ai_routes, "fetch_page_html", _fetch)
    _install_fake(monkeypatch, _FailsAfterStart(None, _status_error(openai.RateLimitError, 429)))
    response = await client.post("/api/v1/ai/import", json={"text": "https://bilder.example/r"})
    assert response.status_code == 429
    await asyncio.wait_for(cancelled.wait(), timeout=5)


async def test_url_import_hostile_jsonld_still_200(
    client, as_role, with_key, monkeypatch, resolve, serve
) -> None:
    # Nacharbeit 1: tief verschachteltes JSON-LD (RecursionError) bricht nichts ab,
    # und der KI-Link gilt nur, wenn er in der Seite steht (hier nicht)
    as_role("editor")
    page = f'<html><head><script type="application/ld+json">{"[" * 100_000}</script></head>'
    serve(lambda _r: httpx.Response(200, content=page.encode(), headers=HTML_HEADERS))
    _install_fake(monkeypatch, _FakeResponses(_recipe("https://bilder.example/geraten.jpg")))

    body = await _import_url(client, "https://bilder.example/rezept")

    assert body["recipe"]["recipe_name"] == "Pfannkuchen"
    assert (body["recipe"]["imageurl"], body["image_source"]) == (None, None)


async def test_url_import_image_choice_in_thread_and_guarded(
    client, as_role, with_key, monkeypatch, caplog
) -> None:
    # Parsen bis 3 MB im Thread (Event-Loop frei); scheitert es dort, kein Bild, 200
    as_role("editor")
    calls: list[bool] = []

    async def _fetch(url: str) -> FetchedPage:
        return FetchedPage(html="<html></html>", url=url)

    def _choose(*_args):
        try:
            asyncio.get_running_loop()
            calls.append(True)  # im Event-Loop: falsch
        except RuntimeError:
            calls.append(False)  # im Worker-Thread ohne Loop
        raise RuntimeError("unerwartet")

    monkeypatch.setattr(ai_routes, "fetch_page_html", _fetch)
    monkeypatch.setattr(ai_routes, "choose_image", _choose)
    _install_fake(monkeypatch, _FakeResponses(_recipe("https://bilder.example/r.jpg")))

    with caplog.at_level("ERROR", logger="app.routes.ai"):
        body = await _import_url(client, "https://bilder.example/rezept")

    assert calls == [False], "choose_image läuft im Thread, nicht im Event-Loop"
    assert (body["recipe"]["imageurl"], body["image_source"]) == (None, None)
    assert "Bildwahl bilder.example gescheitert" in caplog.text


async def test_url_import_log_without_credentials(
    client, as_role, with_key, monkeypatch, resolve, serve, caplog
) -> None:
    as_role("editor")
    serve(lambda _r: httpx.Response(404, headers=HTML_HEADERS))
    _install_fake(monkeypatch, _FakeResponses(_recipe(None)))
    with caplog.at_level("INFO", logger="app.routes.ai"):
        await _import_url(client, "https://nutzer:geheim@bilder.example:8443/rezept")
    assert "Seitenabruf bilder.example gescheitert" in caplog.text
    assert "geheim" not in caplog.text and "nutzer" not in caplog.text


AI_IMG = "https://bilder.example/r.jpg?w=1&h=2"


@pytest.mark.parametrize(
    ("text", "ai_link", "expected"),
    [
        # Text: Link steht im Text → übernommen
        (f"Pfannkuchen\nBild: {AI_IMG}\n250 g Mehl", AI_IMG, AI_IMG),
        # Text: Link fehlt im Text (aus der Erinnerung der KI) → verworfen
        ("Pfannkuchen\n250 g Mehl", AI_IMG, None),
        # Text: relativer Link im Text → keine Seite zum Auflösen, verworfen
        ("Bild: /img/r.jpg", "/img/r.jpg", None),
        # HTML: relativer Link → verworfen
        ('<html><body><img src="/img/r.jpg">Rezept</body></html>', "/img/r.jpg", None),
        # HTML: protokollrelativ → verworfen
        ('<html><img src="//bilder.example/r.jpg"></html>', "//bilder.example/r.jpg", None),
        # HTML: absoluter Link im HTML, mit Entität → übernommen
        (
            '<html><head><meta property="og:image" content="https://bilder.example/r.jpg?w=1&amp;h=2">'
            "</head><body>Rezept</body></html>",
            AI_IMG,
            AI_IMG,
        ),
        # HTML: absoluter Link nicht im HTML → verworfen
        ("<html><body>Rezept</body></html>", AI_IMG, None),
        # HTML: kein http(s) → verworfen
        ('<html><img src="data:image/png;base64,AAAA"></html>', "data:image/png;base64,AAAA", None),
        # ohne Bild von der KI
        ("Pfannkuchen", None, None),
    ],
)
async def test_text_and_html_import_ai_image_checked(
    client, as_role, with_key, monkeypatch, serve, text, ai_link, expected
) -> None:
    # Text- bzw. HTML-Import (W.69): kein eigener Abruf, KI-Link nur geprüft, dann "ai"
    as_role("editor")
    seen = serve(lambda _r: httpx.Response(200))
    _install_fake(monkeypatch, _FakeResponses(_recipe(ai_link)))
    response = await client.post("/api/v1/ai/import", json={"text": text})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["recipe"]["imageurl"] == expected
    assert body["image_source"] == ("ai" if expected else None)
    assert not seen


def test_ai_image_in_input_never_raises(monkeypatch) -> None:
    def boom(*_a):
        raise RuntimeError("kaputt")

    monkeypatch.setattr(page_image, "link_in_html", boom)
    assert page_image.ai_image_in_input(AI_IMG, AI_IMG) is None


async def test_import_image_uses_image_model(
    client: httpx.AsyncClient, as_role, with_key, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_role("editor")
    fake = _FakeResponses(_recipe("https://bilder.example/r.jpg"))
    _install_fake(monkeypatch, fake)
    response = await client.post("/api/v1/ai/import/image", files=IMAGE)
    assert response.status_code == 200
    assert fake.calls[0]["model"] == "image-model"
    # Foto-Import: Bild-Link unverändert, ohne Herkunft (W.69)
    assert response.json()["image_source"] is None


def _validation_error() -> ValidationError:
    try:
        AIRecipe.model_validate({})
    except ValidationError as exc:
        return exc
    raise AssertionError("leeres Objekt muss ungültig sein")


@pytest.mark.parametrize(
    "fake",
    [
        _FakeResponses(None),  # Modell lieferte nichts Auswertbares
        _FakeResponses(None, _validation_error()),  # parse() validiert selbst und wirft
        _FakeResponses(AIRecipe.model_validate(RECIPE_JSON), status="incomplete"),
    ],
    ids=["leer", "validation-error", "incomplete"],
)
async def test_unusable_answer_502(
    client: httpx.AsyncClient, as_role, with_key, monkeypatch: pytest.MonkeyPatch, fake
) -> None:
    as_role("editor")
    _install_fake(monkeypatch, fake)
    response = await client.post("/api/v1/ai/import", json={"text": "x"})
    assert response.status_code == 502
    assert "unvollständig oder ungültig" in response.json()["detail"]


async def test_auth_error_log_has_no_key_fragment(
    client: httpx.AsyncClient,
    as_role,
    with_key,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    as_role("editor")
    error = openai.AuthenticationError(
        "Incorrect API key provided: sk-proj-****abcd",
        response=httpx.Response(401, request=REQUEST),
        body=None,
    )
    _install_fake(monkeypatch, _FakeResponses(None, error))
    with caplog.at_level("WARNING"):
        response = await client.post("/api/v1/ai/import", json={"text": "x"})
    assert response.status_code == 503
    assert "AuthenticationError" in caplog.text
    assert "abcd" not in caplog.text
    assert "sk-" not in response.text


async def test_openai_error_mapped_in_route(
    client: httpx.AsyncClient, as_role, with_key, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_role("editor")
    _install_fake(monkeypatch, _FakeResponses(None, _status_error(openai.RateLimitError, 429)))
    response = await client.post("/api/v1/ai/import", json={"text": "x"})
    assert response.status_code == 429
    assert "boom" not in response.text


# --- Fehlerabbildung --------------------------------------------------------


@pytest.mark.parametrize(
    ("exc", "expected"),
    [
        (openai.APITimeoutError(request=REQUEST), 504),
        (openai.APIConnectionError(request=REQUEST), 502),
        (_status_error(openai.RateLimitError, 429), 429),
        (
            _status_error(openai.RateLimitError, 429, {"error": {"code": "insufficient_quota"}}),
            503,
        ),
        (_status_error(openai.AuthenticationError, 401), 503),
        (_status_error(openai.PermissionDeniedError, 403), 503),
        (_status_error(openai.NotFoundError, 404), 503),
        (
            _status_error(openai.BadRequestError, 400, {"error": {"code": "model_not_found"}}),
            503,
        ),
        (_status_error(openai.BadRequestError, 400), 502),
        (_status_error(openai.InternalServerError, 500), 502),
    ],
)
def test_translate_openai_error(exc: Exception, expected: int) -> None:
    result = translate_openai_error(exc, "m")
    assert isinstance(result, HTTPException)
    assert result.status_code == expected
    assert "boom" not in result.detail


def test_recipe_schema_is_strict_compatible() -> None:
    """Strict Structured Outputs: Zahlen für Mengen, alle Felder Pflicht."""
    schema = AIRecipe.model_json_schema()
    assert set(schema["required"]) == set(schema["properties"])
    amount = schema["$defs"]["AIAmount"]["properties"]["amount"]
    assert {t["type"] for t in amount["anyOf"]} == {"number", "null"}
    assert schema["$defs"]["AIYield"]["properties"]["value"]["type"] == "number"
    # Zeiten: ganze Minuten oder null, ohne Grenzen (minimum o. Ä. nicht nötig)
    for field in ("prep_time", "cook_time", "bake_time", "total_time"):
        prop = schema["properties"][field]
        assert prop["anyOf"] == [{"type": "integer"}, {"type": "null"}], field


async def test_import_image_pages_in_order_one_call_detail_high(
    client: httpx.AsyncClient, as_role, with_key, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_role("editor")
    fake = _FakeResponses(AIRecipe.model_validate(RECIPE_JSON))
    _install_fake(monkeypatch, fake)
    files = [("files", (f"{n}.jpg", n.encode(), "image/jpeg")) for n in ("eins", "zwei", "drei")]

    response = await client.post("/api/v1/ai/import/image", files=files)

    assert response.status_code == 200
    assert len(fake.calls) == 1
    content = fake.calls[0]["input"][0]["content"]
    assert "3 Bildern" in content[0]["text"]
    images = content[1:]
    assert [i["type"] for i in images] == ["input_image"] * 3
    assert all(i["detail"] == "high" for i in images)
    payloads = [base64.b64decode(i["image_url"].split(",", 1)[1]) for i in images]
    assert payloads == [b"eins", b"zwei", b"drei"]
