"""Nährwerte (13.2) gegen die echte DB: Speichern, Revision, ``stale`` beim PUT, 409.

OpenAI ist ersetzt (``services.nutrition.get_client``), wie in ``tests/test_nutrition.py``.
"""

from collections.abc import Awaitable

import httpx
import pytest

from app.config import settings
from app.schemas.nutrition import AINutrition, AINutritionItem
from app.services import nutrition as nutrition_service

pytestmark = pytest.mark.anyio

INGREDIENTS = [
    {"name": "Mehl", "amounts": [{"amount": 250, "unit": "g"}], "section": ""},
    {"name": "Milch", "amounts": [{"amount": 500, "unit": "ml"}], "section": ""},
]
DATA = {
    "yields": [{"unit": "Portionen", "value": 4}],
    "ingredients": INGREDIENTS,
    "steps": [{"step": "Verrühren", "section": ""}],
}


def _answer(portion_kcal: float = 305) -> AINutrition:
    def item(nr: int, kcal: float) -> AINutritionItem:
        return AINutritionItem(
            nr=nr, zutat="x", gramm=100, kcal=kcal, eiweiss_g=8, fett_g=4, kohlenhydrate_g=40
        )

    # (900 + 320) / 4 = 305
    return AINutrition(
        zutaten=[item(1, 900), item(2, 320)],
        portion_kcal=portion_kcal,
        portion_eiweiss_g=4,
        portion_fett_g=2,
        portion_kohlenhydrate_g=20,
    )


@pytest.fixture
def openai(monkeypatch: pytest.MonkeyPatch):
    """Antworten der Reihe nach; ``before`` läuft im Aufruf (z. B. ein PUT dazwischen)."""
    monkeypatch.setattr(settings, "openai_api_key", "sk-test")
    state: dict = {"answers": [], "calls": 0, "before": None}

    class _Responses:
        async def parse(self, **_kwargs):
            state["calls"] += 1
            if state["before"]:
                await state["before"]()
            return type(
                "R",
                (),
                {
                    "output_parsed": state["answers"].pop(0),
                    "status": "completed",
                    "incomplete_details": None,
                },
            )()

    monkeypatch.setattr(
        nutrition_service,
        "get_client",
        lambda timeout: type("C", (), {"responses": _Responses()})(),
    )
    return state


async def _create(client: httpx.AsyncClient, data: dict | None = None) -> dict:
    r = await client.post(
        "/api/v1/recipes", json={"recipe_name": "Pfannkuchen", "data": data or DATA, "tags": ["A"]}
    )
    assert r.status_code == 201, r.text
    return r.json()


def _estimate(client: httpx.AsyncClient, rid: str) -> Awaitable[httpx.Response]:
    return client.post(f"/api/v1/ai/recipes/{rid}/nutrition")


def _put(client: httpx.AsyncClient, recipe: dict, **changes) -> Awaitable[httpx.Response]:
    body = {"recipe_name": recipe["recipe_name"], "data": recipe["data"], **changes}
    return client.put(f"/api/v1/recipes/{recipe['id']}", json=body)


async def test_estimate_saves_and_renews_revision(
    db_client: httpx.AsyncClient, as_db_user, openai
) -> None:
    await as_db_user("editor")
    recipe = await _create(db_client)
    openai["answers"] = [_answer()]

    r = await _estimate(db_client, recipe["id"])

    assert r.status_code == 200, r.text
    body = r.json()
    assert body["revision"] != recipe["revision"]
    nutrition = body["data"]["nutrition"]
    assert nutrition["per_portion"] == {"kcal": 305, "protein_g": 4, "fat_g": 2, "carbs_g": 20}
    assert nutrition["portions"] == 4
    assert [i["ingredient"] for i in nutrition["items"]] == ["Mehl", "Milch"]
    assert nutrition["stale"] is False
    assert nutrition["model"]
    stored = (await db_client.get(f"/api/v1/recipes/{recipe['id']}")).json()
    assert stored["data"]["nutrition"] == nutrition
    assert stored["revision"] == body["revision"]
    assert stored["tags"] == ["A"]


async def test_inconsistent_twice_saves_nothing(
    db_client: httpx.AsyncClient, as_db_user, openai
) -> None:
    await as_db_user("editor")
    recipe = await _create(db_client)
    openai["answers"] = [_answer(152), _answer(152)]  # Portionswert halb so groß wie die Summe

    r = await _estimate(db_client, recipe["id"])

    assert r.status_code == 502
    assert r.json()["detail"] == nutrition_service.INCONSISTENT_DETAIL
    assert openai["calls"] == 2
    stored = (await db_client.get(f"/api/v1/recipes/{recipe['id']}")).json()
    assert "nutrition" not in stored["data"]
    assert stored["revision"] == recipe["revision"]


async def test_without_ingredients_422(db_client: httpx.AsyncClient, as_db_user, openai) -> None:
    await as_db_user("editor")
    recipe = await _create(db_client, {"steps": [{"step": "Nur Schritte"}]})
    r = await _estimate(db_client, recipe["id"])
    assert r.status_code == 422
    assert "ohne Zutaten" in r.json()["detail"]
    assert openai["calls"] == 0


async def test_unknown_recipe_404(db_client: httpx.AsyncClient, as_db_user, openai) -> None:
    await as_db_user("editor")
    r = await _estimate(db_client, "00000000-0000-4000-8000-000000000001")
    assert r.status_code == 404


async def test_readonly_403(db_client: httpx.AsyncClient, as_db_user, openai) -> None:
    await as_db_user("editor")
    recipe = await _create(db_client)
    await as_db_user("readonly")
    assert (await _estimate(db_client, recipe["id"])).status_code == 403
    assert openai["calls"] == 0


async def _estimated(client: httpx.AsyncClient, openai) -> dict:
    recipe = await _create(client)
    openai["answers"].append(_answer())
    r = await _estimate(client, recipe["id"])
    assert r.status_code == 200, r.text
    return r.json()


async def test_put_marks_stale_only_on_content_change(
    db_client: httpx.AsyncClient, as_db_user, openai
) -> None:
    await as_db_user("editor")
    recipe = await _estimated(db_client, openai)

    # Nur Titel und Tags
    r = await _put(db_client, recipe, recipe_name="Crêpes", tags=["B"])
    assert r.json()["data"]["nutrition"]["stale"] is False

    # Reine Formatänderung: Reihenfolge, Abschnitt, Zahl als Text, Groß/klein
    reformatted = {
        **recipe["data"],
        "ingredients": [
            {"name": "milch", "amounts": [{"amount": "500", "unit": "ml"}], "section": "Teig"},
            {"name": "Mehl ", "amounts": [{"amount": 250.0, "unit": "g"}], "section": "Teig"},
        ],
        "sections": [{"section": "Teig"}],
        "steps": [{"step": "Anders verrühren", "section": "Teig"}],
    }
    r = await _put(db_client, recipe, data=reformatted)
    assert r.json()["data"]["nutrition"]["stale"] is False

    # Zutat geändert; der Client schickt `stale: false` mit, das Backend rechnet selbst
    changed = {
        **recipe["data"],
        "ingredients": [{**INGREDIENTS[0], "amounts": [{"amount": 400, "unit": "g"}]}],
    }
    changed["nutrition"] = {**recipe["data"]["nutrition"], "stale": False}
    r = await _put(db_client, recipe, data=changed)
    nutrition = r.json()["data"]["nutrition"]
    assert nutrition["stale"] is True
    assert nutrition["per_portion"] == recipe["data"]["nutrition"]["per_portion"]  # Werte bleiben

    # Portionen geändert, Zutaten wieder wie geschätzt: stale bleibt
    r = await _put(db_client, recipe, data={**recipe["data"], "yields": [{"value": 2}]})
    assert r.json()["data"]["nutrition"]["stale"] is True

    # Zurück auf den geschätzten Stand: nicht mehr veraltet
    r = await _put(db_client, recipe)
    assert r.json()["data"]["nutrition"]["stale"] is False


async def test_put_without_nutrition_keeps_estimate(
    db_client: httpx.AsyncClient, as_db_user, openai
) -> None:
    await as_db_user("editor")
    recipe = await _estimated(db_client, openai)
    without = {k: v for k, v in recipe["data"].items() if k != "nutrition"}
    r = await _put(db_client, recipe, data={**without, "ingredients": INGREDIENTS[:1]})
    assert r.json()["data"]["nutrition"]["stale"] is True


async def test_new_estimate_clears_stale(db_client: httpx.AsyncClient, as_db_user, openai) -> None:
    await as_db_user("editor")
    recipe = await _estimated(db_client, openai)
    r = await _put(db_client, recipe, data={**recipe["data"], "yields": [{"value": 2}]})
    assert r.json()["data"]["nutrition"]["stale"] is True

    # (900 + 320) / 2 = 610
    openai["answers"] = [_answer(610)]
    r = await _estimate(db_client, recipe["id"])
    assert r.status_code == 200, r.text
    nutrition = r.json()["data"]["nutrition"]
    assert nutrition["stale"] is False
    assert nutrition["portions"] == 2
    assert nutrition["per_portion"]["kcal"] == 610


async def test_put_during_estimate_409_keeps_put(
    db_client: httpx.AsyncClient, as_db_user, openai
) -> None:
    await as_db_user("editor")
    recipe = await _create(db_client)
    changed = {**DATA, "ingredients": INGREDIENTS[:1]}

    async def _put_meanwhile() -> None:
        r = await _put(db_client, recipe, data=changed)
        assert r.status_code == 200, r.text

    openai["before"] = _put_meanwhile
    openai["answers"] = [_answer()]

    r = await _estimate(db_client, recipe["id"])

    assert r.status_code == 409
    assert "inzwischen geändert" in r.json()["detail"]
    stored = (await db_client.get(f"/api/v1/recipes/{recipe['id']}")).json()
    assert [i["name"] for i in stored["data"]["ingredients"]] == ["Mehl"]
    assert "nutrition" not in stored["data"]


async def test_put_during_estimate_title_only_still_saves(
    db_client: httpx.AsyncClient, as_db_user, openai
) -> None:
    await as_db_user("editor")
    recipe = await _create(db_client)

    async def _rename() -> None:
        assert (await _put(db_client, recipe, recipe_name="Umbenannt")).status_code == 200

    openai["before"] = _rename
    openai["answers"] = [_answer()]
    r = await _estimate(db_client, recipe["id"])
    assert r.status_code == 200, r.text
    assert r.json()["recipe_name"] == "Umbenannt"
    assert r.json()["data"]["nutrition"]["stale"] is False


async def test_put_cannot_forge_estimate(db_client: httpx.AsyncClient, as_db_user, openai) -> None:
    # Nacharbeit 1: Werte aus dem Body (erfunden, alter Tab) kommen beim PUT nicht durch
    await as_db_user("editor")
    recipe = await _estimated(db_client, openai)
    forged = {
        **recipe["data"]["nutrition"],
        "per_portion": {"kcal": 1, "protein_g": 1, "fat_g": 1, "carbs_g": 1},
    }
    r = await _put(db_client, recipe, data={**recipe["data"], "nutrition": forged})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["nutrition"] == recipe["data"]["nutrition"]

    # Ohne gespeicherte Schätzung schreibt ein PUT keine
    plain = await _create(db_client)
    r = await _put(db_client, plain, data={**plain["data"], "nutrition": forged})
    assert "nutrition" not in r.json()["data"]

    # `null` entfernt sie
    r = await _put(db_client, recipe, data={**recipe["data"], "nutrition": None})
    assert "nutrition" not in r.json()["data"]


async def test_unit_is_stored_and_unit_change_is_stale(
    db_client: httpx.AsyncClient, as_db_user, openai
) -> None:
    await as_db_user("editor")
    recipe = await _create(db_client, {**DATA, "yields": [{"unit": "Stück", "value": 4}]})
    openai["answers"] = [_answer()]
    r = await _estimate(db_client, recipe["id"])
    assert r.status_code == 200, r.text
    recipe = r.json()
    assert recipe["data"]["nutrition"]["unit"] == "Stück"

    r = await _put(
        db_client, recipe, data={**recipe["data"], "yields": [{"unit": "Bleche", "value": 4}]}
    )
    assert r.json()["data"]["nutrition"]["stale"] is True


async def test_shared_link_shows_estimate_without_basis_and_model(
    db_client: httpx.AsyncClient, as_db_user, openai
) -> None:
    # PO 2026-11-24: geteiltes Rezept zeigt die Nährwerte, ohne Fingerabdruck und Modell
    await as_db_user("editor")
    recipe = await _estimated(db_client, openai)
    share = await db_client.post(f"/api/v1/recipes/{recipe['id']}/share", json={})
    assert share.status_code == 201, share.text
    shared = await db_client.get(f"/api/v1/shared/{share.json()['token']}")
    nutrition = shared.json()["data"]["nutrition"]
    assert nutrition["per_portion"] == recipe["data"]["nutrition"]["per_portion"]
    assert "basis" not in nutrition
    assert "model" not in nutrition
