"""Nährwerte (13.2) ohne DB und Netz: Fingerabdruck, ``stale``, Nachrechnen, Wiederholung.

Endpunkt mit Speichern, Revision und PUT gegen echte DB: ``tests/db/test_nutrition.py``.
"""

import copy
import uuid

import httpx
import pytest
from fastapi import HTTPException

from app.config import settings
from app.recipe_nutrition import (
    fingerprint,
    ingredient_entries,
    mark_nutrition_stale,
    portions_of,
    public_recipe_data,
    storable_data,
    unit_of,
)
from app.schemas.nutrition import AINutrition, AINutritionItem
from app.schemas.recipe import RecipeData
from app.services import nutrition as nutrition_service
from app.services.nutrition import (
    INCONSISTENT_DETAIL,
    InconsistentEstimate,
    build_input,
    check_estimate,
    estimate_nutrition,
)

pytestmark = pytest.mark.anyio

DATA = {
    "yields": [{"unit": "Portionen", "value": 4}],
    "ingredients": [
        {"name": "Mehl", "amounts": [{"amount": 250, "unit": "g"}], "section": ""},
        {"name": "Milch", "amounts": [{"amount": 500, "unit": "ml"}], "section": ""},
        {
            "name": "Eier",
            "amounts": [{"amount": 3, "unit": ""}],
            "section": "",
            "processing": ["verquirlt"],
        },
    ],
}


def _data(**changes) -> dict:
    data = copy.deepcopy(DATA)
    data.update(changes)
    return data


# --- Fingerabdruck --------------------------------------------------------


def test_format_changes_keep_fingerprint() -> None:
    base = fingerprint(DATA)
    reformatted = {
        # leere Einheit und „Portionen“ gelten gleich
        "yields": [{"unit": " ", "value": "4"}],
        "ingredients": [
            # andere Reihenfolge und Abschnitt, Leerzeichen, Groß/klein, Zahl als Text
            {
                "name": " eier ",
                "amounts": [{"amount": "3.0", "unit": ""}, {"amount": None, "unit": ""}],
                "section": "Teig",
                "processing": "Verquirlt",  # Altformat: einzelner Text
                "notes": ["", "  "],
            },
            {"name": "MEHL", "amounts": [{"amount": "250", "unit": "G"}], "section": "Teig"},
            {"name": "Milch", "amounts": [{"amount": 500.0, "unit": " ml"}], "section": ""},
            {"name": "", "amounts": [{"amount": None, "unit": ""}]},  # leere Zeile
        ],
        "steps": [{"step": "anders"}],
        "notes": "andere Notiz",
    }
    assert fingerprint(reformatted) == base


@pytest.mark.parametrize(
    "change",
    [
        {"yields": [{"unit": "Portionen", "value": 6}]},
        # PO 2026-11-24: Einheitenwechsel macht die Anzeige „je Stück“ falsch
        {"yields": [{"unit": "Stück", "value": 4}]},
        {"yields": None},
        {"ingredients": DATA["ingredients"][:2]},
        {
            "ingredients": [
                {"name": "Mehl", "amounts": [{"amount": 300, "unit": "g"}]},
                *DATA["ingredients"][1:],
            ]
        },
        {
            "ingredients": [
                {"name": "Vollkornmehl", "amounts": [{"amount": 250, "unit": "g"}]},
                *DATA["ingredients"][1:],
            ]
        },
        {
            "ingredients": [
                {"name": "Mehl", "amounts": [{"amount": 250, "unit": "g"}], "notes": ["Type 1050"]},
                *DATA["ingredients"][1:],
            ]
        },
    ],
)
def test_content_changes_change_fingerprint(change: dict) -> None:
    assert fingerprint(_data(**change)) != fingerprint(DATA)


@pytest.mark.parametrize(
    ("yields", "expected"),
    [
        ([{"unit": "Portionen", "value": 4}], 4.0),
        ([{"unit": "Stück", "value": "12"}], 12.0),
        ([{"unit": "Portionen", "value": 0}], None),
        ([], None),
        (None, None),
        (["kaputt"], None),
    ],
)
def test_portions_of(yields, expected) -> None:
    assert portions_of({"yields": yields}) == expected


@pytest.mark.parametrize(
    ("yields", "expected"),
    [
        ([{"unit": " Stück ", "value": 12}], "Stück"),
        ([{"unit": "", "value": 4}], None),
        ([{"unit": "Bleche", "value": 0}], None),  # ohne Portionen keine Einheit
        (None, None),
    ],
)
def test_unit_of(yields, expected) -> None:
    assert unit_of({"yields": yields}) == expected


def test_unit_goes_to_the_model() -> None:
    text = build_input("Brownies", 12.0, ENTRIES, "Stück")
    assert "Portionen: 12 (Stück)" in text


def test_ingredient_lines_for_the_model() -> None:
    entries = ingredient_entries(
        {
            "ingredients": [
                {"name": "Mehl", "amounts": [{"amount": 0.5, "unit": "kg"}]},
                {"name": "Salz", "amounts": [{"amount": None, "unit": ""}]},
                {"name": "Öl", "amounts": [{"amount": None, "unit": "zum Braten"}]},
                {"name": "Eier", "amounts": [{"amount": 3, "unit": ""}], "notes": "Größe M"},
            ]
        }
    )
    assert [e.line for e in entries] == [
        "0.5 kg Mehl",
        "Salz",
        "zum Braten Öl",
        "3 Eier (Größe M)",
    ]
    text = build_input("Test", None, entries)
    assert "Portionen: 1 (keine Angabe" in text
    assert "\n4. 3 Eier (Größe M)" in text


# --- stale beim Speichern -------------------------------------------------


def _nutrition(basis: str, stale: bool = False) -> dict:
    return {
        "per_portion": {"kcal": 400, "protein_g": 15, "fat_g": 13, "carbs_g": 60},
        "portions": 4,
        "items": [],
        "basis": basis,
        "model": "m",
        "estimated_at": "2026-11-24T12:00:00+00:00",
        "stale": stale,
    }


def test_stale_is_recomputed_never_taken_from_body() -> None:
    changed = _data(yields=[{"unit": "Portionen", "value": 2}])
    changed["nutrition"] = _nutrition(fingerprint(DATA), stale=False)
    mark_nutrition_stale(changed)
    assert changed["nutrition"]["stale"] is True

    same = _data(nutrition=_nutrition(fingerprint(DATA), stale=True))
    mark_nutrition_stale(same)
    assert same["nutrition"]["stale"] is False


def test_update_keeps_stored_estimate_when_body_lacks_it() -> None:
    stored = _data(nutrition=_nutrition(fingerprint(DATA)))
    sent = RecipeData.model_validate(_data(ingredients=DATA["ingredients"][:1]))
    data = storable_data(sent, stored, update=True)
    assert data["nutrition"]["basis"] == fingerprint(DATA)
    assert data["nutrition"]["stale"] is True
    assert stored["nutrition"]["stale"] is False  # gespeicherte Fassung unverändert


def test_update_ignores_estimate_from_body() -> None:
    # Nacharbeit 1: erfundene Werte mit passender `basis` kommen nicht durch
    stored = _data(nutrition=_nutrition(fingerprint(DATA)))
    forged = _nutrition(fingerprint(DATA))
    forged["per_portion"] = {"kcal": 1, "protein_g": 1, "fat_g": 1, "carbs_g": 1}
    sent = RecipeData.model_validate(_data(nutrition=forged))
    data = storable_data(sent, stored, update=True)
    assert data["nutrition"]["per_portion"]["kcal"] == 400

    # Ohne gespeicherte Schätzung bleibt es ohne
    assert "nutrition" not in storable_data(sent, _data(), update=True)


def test_update_null_removes_estimate() -> None:
    stored = _data(nutrition=_nutrition(fingerprint(DATA)))
    sent = RecipeData.model_validate(_data(nutrition=None))
    assert "nutrition" not in storable_data(sent, stored, update=True)


def test_create_takes_estimate_from_body_and_none_is_not_stored() -> None:
    # POST (Duplikat) und Gesamtimport: aus dem Body, `stale` neu berechnet
    sent = RecipeData.model_validate(_data(nutrition=_nutrition(fingerprint(DATA), stale=True)))
    data = storable_data(sent)
    assert data["nutrition"]["stale"] is False
    assert "nutrition" not in storable_data(RecipeData.model_validate(_data()))
    assert "nutrition" not in storable_data(RecipeData.model_validate(_data(nutrition=None)))


def test_public_recipe_data_hides_basis_and_model() -> None:
    data = _data(nutrition=_nutrition("b"))
    public = public_recipe_data(data)
    assert "basis" not in public["nutrition"]
    assert "model" not in public["nutrition"]
    assert public["nutrition"]["per_portion"]["kcal"] == 400
    assert data["nutrition"]["basis"] == "b"  # Original unverändert
    assert public_recipe_data(_data()) == _data()


def test_storable_data_validates_estimate() -> None:
    bad = _data(nutrition={"per_portion": {"kcal": -1}})
    with pytest.raises(ValueError):
        RecipeData.model_validate(bad)


# --- Nachrechnen ----------------------------------------------------------

ENTRIES = ingredient_entries(DATA)


def _item(nr: int, kcal: float, **kw) -> AINutritionItem:
    values = {"gramm": 100, "eiweiss_g": 10, "fett_g": 5, "kohlenhydrate_g": 20, **kw}
    return AINutritionItem(nr=nr, zutat=f"Zutat {nr}", kcal=kcal, **values)


def _answer(items: list[AINutritionItem], portion_kcal: float) -> AINutrition:
    return AINutrition(
        zutaten=items,
        portion_kcal=portion_kcal,
        portion_eiweiss_g=0,
        portion_fett_g=0,
        portion_kohlenhydrate_g=0,
    )


def test_check_computes_per_portion_from_items() -> None:
    checked = check_estimate(
        _answer([_item(1, 900), _item(2, 320), _item(3, 220)], 360), ENTRIES, 4.0
    )
    assert checked.per_portion.kcal == 360
    assert checked.per_portion.protein_g == 7.5
    assert [i.ingredient for i in checked.items] == ["Mehl", "Milch", "Eier"]
    assert checked.dropped == 0


def test_check_drops_sum_row_with_foreign_number() -> None:
    # Befund 13.1: Summenzeile verdoppelte die Summe
    items = [_item(1, 900), _item(2, 320), _item(3, 220), _item(4, 1440)]
    checked = check_estimate(_answer(items, 360), ENTRIES, 4.0)
    assert checked.per_portion.kcal == 360
    assert checked.dropped == 1


def test_check_adds_split_ingredient() -> None:
    # Echter Lauf 2026-11-24: „Salz, Pfeffer“ als zwei Einträge
    items = [_item(1, 900), _item(2, 300), _item(2, 20, gramm=1), _item(3, 220)]
    checked = check_estimate(_answer(items, 360), ENTRIES, 4.0)
    assert checked.per_portion.kcal == 360
    assert checked.merged == 1
    assert [(i.ingredient, i.kcal, i.grams) for i in checked.items] == [
        ("Mehl", 900, 100),
        ("Milch", 320, 101),
        ("Eier", 220, 100),
    ]


def test_check_without_portions_is_per_recipe() -> None:
    checked = check_estimate(
        _answer([_item(1, 900), _item(2, 320), _item(3, 220)], 1440), ENTRIES, None
    )
    assert checked.per_portion.kcal == 1440


@pytest.mark.parametrize(
    ("items", "portion_kcal", "reason"),
    [
        # doppelte Zutat: addiert, fällt in der Gegenprobe auf (440 statt 360)
        ([_item(1, 900), _item(2, 320), _item(2, 320), _item(3, 220)], 360, "nachgerechnet"),
        ([_item(1, 900), _item(3, 220)], 280, "fehlen"),
        ([_item(1, 900), _item(2, 320), _item(3, 220)], 720, "nachgerechnet"),
        ([_item(1, 900), _item(2, 320), _item(3, -5)], 300, "negativ"),
    ],
)
def test_check_rejects_inconsistent_answers(items, portion_kcal, reason) -> None:
    with pytest.raises(InconsistentEstimate, match=reason):
        check_estimate(_answer(items, portion_kcal), ENTRIES, 4.0)


def test_check_tolerance_boundary() -> None:
    items = [_item(1, 900), _item(2, 320), _item(3, 220)]  # 360 je Portion
    check_estimate(_answer(items, 360 * 1.15), ENTRIES, 4.0)
    with pytest.raises(InconsistentEstimate):
        check_estimate(_answer(items, 360 * 1.16), ENTRIES, 4.0)


# --- Wiederholung ---------------------------------------------------------

GOOD = _answer([_item(1, 900), _item(2, 320), _item(3, 220)], 360)
DOUBLED = _answer([_item(1, 900), _item(2, 320), _item(3, 220)], 180)


class _FakeResponses:
    def __init__(self, answers: list[AINutrition]) -> None:
        self.answers = list(answers)
        self.calls: list[dict] = []

    async def parse(self, **kwargs):
        self.calls.append(kwargs)
        return type(
            "R",
            (),
            {
                "output_parsed": self.answers.pop(0),
                "status": "completed",
                "incomplete_details": None,
            },
        )()


def _install(monkeypatch: pytest.MonkeyPatch, answers: list[AINutrition]) -> _FakeResponses:
    fake = _FakeResponses(answers)
    timeouts: list[float] = []

    def _client(timeout: float):
        timeouts.append(timeout)
        return type("C", (), {"responses": fake})()

    monkeypatch.setattr(nutrition_service, "get_client", _client)
    fake.timeouts = timeouts  # type: ignore[attr-defined]
    return fake


async def _estimate():
    return await estimate_nutrition(
        model="m", title="Pfannkuchen", portions=4.0, entries=ENTRIES, basis="b"
    )


async def test_estimate_consistent_first_try(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = _install(monkeypatch, [GOOD])
    result = await _estimate()
    assert len(fake.calls) == 1
    assert fake.calls[0]["model"] == "m"
    assert "1. 250 g Mehl" in fake.calls[0]["input"]
    assert result.per_portion.kcal == 360
    assert result.portions == 4.0
    assert result.basis == "b"
    assert result.stale is False


async def test_estimate_retries_once_then_succeeds(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = _install(monkeypatch, [DOUBLED, GOOD])
    result = await _estimate()
    assert len(fake.calls) == 2
    assert result.per_portion.kcal == 360
    # Zweiter Versuch nur mit der Restzeit desselben Budgets
    assert fake.timeouts[1] <= fake.timeouts[0] <= 120


async def test_estimate_inconsistent_twice_502(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = _install(monkeypatch, [DOUBLED, DOUBLED])
    with pytest.raises(HTTPException) as exc:
        await _estimate()
    assert exc.value.status_code == 502
    assert exc.value.detail == INCONSISTENT_DETAIL
    assert len(fake.calls) == 2


async def test_estimate_no_retry_without_time(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(nutrition_service, "MIN_RETRY_S", 1000.0)
    fake = _install(monkeypatch, [DOUBLED, GOOD])
    with pytest.raises(HTTPException):
        await _estimate()
    assert len(fake.calls) == 1


# --- Endpunkt ohne DB -----------------------------------------------------

PATH = f"/api/v1/ai/recipes/{uuid.uuid4()}/nutrition"


async def test_endpoint_without_key_503(
    client: httpx.AsyncClient, as_role, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "openai_api_key", "")
    as_role("editor")
    response = await client.post(PATH)
    assert response.status_code == 503
    assert "API-Key" in response.json()["detail"]


@pytest.mark.parametrize("role", ["pending", "readonly"])
async def test_endpoint_below_editor_403(client: httpx.AsyncClient, as_role, role: str) -> None:
    as_role(role)
    assert (await client.post(PATH)).status_code == 403
