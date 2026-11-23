"""Zeiten als Minuten (U.20): Parser, Notiz für Nicht-Umrechenbares, Schema (ohne DB)."""

import pytest
from pydantic import ValidationError

from app.recipe_time import normalize_times, parse_minutes
from app.schemas.recipe import RecipeCreate, RecipeData, normalize_recipe_data

# Gleiche Tabelle wie src/js/recipeTime.spec.ts im Frontend
PARSE_TABLE = [
    # Bestand in Produktion (2026-11-23)
    ("45 Min.", 45),
    ("15 Minuten", 15),
    ("10 Min.", 10),
    ("15 Min.", 15),
    ("130°–150° ca. 25 Min Umluft", None),
    # eindeutige Dauer
    ("90", 90),
    (" 30 min ", 30),
    ("45min", 45),
    ("2 Std.", 120),
    ("1 h", 60),
    ("1,5 Std.", 90),
    ("1.5 h", 90),
    ("1h 30 Min.", 90),
    ("1h30", 90),
    ("1 Std. 30 Min.", 90),
    ("3 Stunden 30 Minuten", 210),
    ("1 Stunde", 60),
    ("24 Std.", 1440),
    ("1:30", 90),
    ("0 Min.", 0),
    # nicht eindeutig
    ("1,5", None),
    ("ca. 25 Min", None),
    ("50 - 60 minutes", None),
    ("20–25 Min.", None),
    ("Std.", None),
    ("über Nacht", None),
    ("", None),
    ("   ", None),
]


@pytest.mark.parametrize(("text", "minutes"), PARSE_TABLE)
def test_parse_minutes_text(text: str, minutes: int | None) -> None:
    assert parse_minutes(text) == minutes


@pytest.mark.parametrize(
    ("value", "minutes"),
    [(45, 45), (0, 0), (1.6, 2), (30.0, 30), (-5, None), (True, None), (None, None), ([], None)],
)
def test_parse_minutes_other_types(value: object, minutes: int | None) -> None:
    assert parse_minutes(value) == minutes


def test_unparseable_goes_to_notes() -> None:
    data = {"bake_time": "130°–150° ca. 25 Min Umluft", "notes": "Am Vortag backen"}
    normalize_times(data)
    assert data["bake_time"] is None
    assert data["notes"] == "Am Vortag backen\nBackzeit: 130°–150° ca. 25 Min Umluft"


def test_unparseable_without_notes_creates_them_and_keeps_order() -> None:
    data = {"prep_time": "über Nacht", "total_time": "ca. 2 Std.", "notes": None}
    normalize_times(data)
    assert (data["prep_time"], data["total_time"]) == (None, None)
    assert data["notes"] == "Vorbereitung: über Nacht\nGesamtzeit: ca. 2 Std."


def test_normalize_is_idempotent_and_never_duplicates_a_note() -> None:
    data = {"bake_time": "ca. 25 Min", "cook_time": "20 Min."}
    normalize_times(data)
    snapshot = dict(data)
    normalize_times(data)
    assert data == snapshot
    # Alter Client schickt denselben Text erneut, mit der ergänzten Notiz
    data["bake_time"] = "ca. 25 Min"
    normalize_times(data)
    assert data["notes"] == "Backzeit: ca. 25 Min"
    assert data["cook_time"] == 20


def test_missing_fields_stay_missing() -> None:
    assert normalize_times({"author": "x"}) == {"author": "x"}


def test_recipe_data_accepts_old_text_and_new_minutes() -> None:
    old = RecipeData.model_validate(
        {"prep_time": "15 Minuten", "bake_time": "130°–150° ca. 25 Min Umluft", "notes": ""}
    )
    assert old.prep_time == 15
    assert old.bake_time is None
    assert old.notes == "Backzeit: 130°–150° ca. 25 Min Umluft"

    new = RecipeData.model_validate({"total_time": 90, "cook_time": None})
    assert (new.total_time, new.cook_time) == (90, None)


def test_recipe_data_rejects_nothing_from_old_clients() -> None:
    # Alte PWA-Stände und YAML-Dateien: kein 422 wegen der Zeiten
    data = RecipeData.model_validate(
        {"prep_time": "", "cook_time": "1h 30 Min.", "total_time": "-", "bake_time": 15}
    )
    dumped = normalize_recipe_data(data.model_dump())
    assert dumped["prep_time"] is None
    assert dumped["cook_time"] == 90
    assert dumped["total_time"] is None
    assert dumped["bake_time"] == 15
    assert dumped["notes"] == "Gesamtzeit: -"


def test_old_yaml_file_creates_recipe_with_minutes() -> None:
    # Einzel-Export (YAML) vor U.20, wie ihn der Client per POST schickt
    body = RecipeCreate.model_validate(
        {
            "recipe_name": "Pfannkuchen",
            "data": {"bake_time": "15 Minuten", "total_time": "50 - 60 minutes"},
        }
    )
    assert body.data.bake_time == 15
    assert body.data.total_time is None
    assert body.data.notes == "Gesamtzeit: 50 - 60 minutes"


def test_negative_minutes_go_to_notes() -> None:
    # Negative Zahl ist keine Dauer: Notiz statt Fehler (wie Text)
    data = RecipeData.model_validate({"bake_time": -5})
    assert data.bake_time is None
    assert data.notes == "Backzeit: -5"


def test_other_types_are_dropped() -> None:
    data = RecipeData.model_validate({"bake_time": {"x": 1}, "cook_time": True})
    assert (data.bake_time, data.cook_time, data.notes) == (None, None, None)


def test_notes_of_wrong_type_still_fail_validation() -> None:
    # Die Notiz-Ergänzung ändert die übrige Validierung nicht
    with pytest.raises(ValidationError):
        RecipeData.model_validate({"bake_time": "ca. 5 Min", "notes": ["x"]})


@pytest.mark.parametrize(("value", "minutes"), [(2.5, 3), (0.5, 1), (1.5, 2), ("0,025 h", 2)])
def test_rounding_half_up_like_frontend(value: object, minutes: int) -> None:
    # Python ``round`` rundet 2,5 auf 2; Frontend ``Math.round`` auf 3: eine Regel für beide
    assert parse_minutes(value) == minutes


def test_notes_as_list_get_an_entry() -> None:
    data = {"bake_time": "ca. 25 Min", "notes": ["Alt"]}
    normalize_times(data)
    assert data["bake_time"] is None
    assert data["notes"] == ["Alt", "Backzeit: ca. 25 Min"]
    normalize_times({**data, "bake_time": "ca. 25 Min"})
    assert data["notes"] == ["Alt", "Backzeit: ca. 25 Min"]


def test_unappendable_notes_keep_the_time_text() -> None:
    # Notiz nicht anhängbar: Zeitfeld bleibt, nichts geht verloren
    data = {"bake_time": "ca. 25 Min", "cook_time": "20 Min.", "notes": {"x": 1}}
    normalize_times(data)
    assert data["bake_time"] == "ca. 25 Min"
    assert data["cook_time"] == 20
    assert data["notes"] == {"x": 1}
