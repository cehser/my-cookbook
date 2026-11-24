"""Pydantic schemas for Recipe CRUD."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, field_validator, model_validator

from app.recipe_time import normalize_times
from app.schemas.nutrition import Nutrition

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _to_number(val: object) -> float | int | None:
    """Coerce a value to a number.  Return None if not possible."""
    if val is None or val == "":
        return None
    if isinstance(val, (int, float)):
        return val
    if isinstance(val, str):
        try:
            f = float(val)
            return int(f) if f == int(f) else f
        except ValueError, OverflowError:
            return None
    return None


# ---------------------------------------------------------------------------
# Nested data structures – fixed-key format (Sprint D1)
#
#   Ingredient: {"name": "Rosinen", "amounts": [...], "section": ""}
#   YieldEntry: {"unit": "Portionen", "value": 4}
# ---------------------------------------------------------------------------


class Amount(BaseModel):
    amount: float | int | None = None
    unit: str = ""


class Section(BaseModel):
    section: str = ""


class Ingredient(BaseModel):
    """Single ingredient with an explicit ``name`` field."""

    name: str
    amounts: list[Amount] = Field(default_factory=lambda: [Amount()])
    section: str = ""
    notes: list[str] = Field(default_factory=list)
    processing: list[str] = Field(default_factory=list)
    substitutions: list[Any] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def coerce_amounts(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        data.setdefault("section", "")
        if not isinstance(data["section"], str):
            data["section"] = str(data["section"] or "")
        for amt in data.get("amounts", []):
            if isinstance(amt, dict):
                amt["amount"] = _to_number(amt.get("amount"))
                amt.setdefault("unit", "")
        return data


class YieldEntry(BaseModel):
    """A single yield entry, e.g. ``{"unit": "Portionen", "value": 4}``."""

    unit: str = "Portionen"
    value: float | int = 1

    @model_validator(mode="before")
    @classmethod
    def coerce_value(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        num = _to_number(data.get("value"))
        if num is not None:
            data["value"] = num
        return data


class Step(BaseModel):
    step: str
    haccp: dict[str, Any] = Field(default_factory=dict)
    notes: list[str] = Field(default_factory=list)
    section: str = ""


# Neben dem Rezept geführt (Spalte bzw. berechnet), nie im JSONB: ``revision`` (12.2),
# ``first_image_id`` (aus ``recipe_images``), ``created_by`` (Spalte), ``lastUpdated``
# (Frontend-Name für ``updated_at``)
DERIVED_FIELDS = frozenset({"revision", "first_image_id", "created_by", "lastUpdated"})


class RecipeData(BaseModel):
    """The full recipe body stored in the JSONB ``data`` column."""

    author: str | None = None
    source_url: str | None = None
    source_book: str | None = None
    # Minuten (U.20); Text alter Clients und Dateien rechnet ``coerce_times`` um
    prep_time: int | None = Field(default=None, ge=0)
    cook_time: int | None = Field(default=None, ge=0)
    total_time: int | None = Field(default=None, ge=0)
    bake_time: int | None = Field(default=None, ge=0)
    servings: str | None = None
    difficulty: str | None = None
    notes: str | None = None
    subtitle: str | None = None
    yields: list[YieldEntry] | None = None
    ingredients: list[Ingredient] = []
    steps: list[Step] = []
    sections: list[Section] = Field(default_factory=lambda: [Section()])
    imageurl: str | None = None
    recalc_exp: float | None = None
    # KI-Schätzung (13.2); `stale` berechnet das Backend bei jedem Speichern neu
    nutrition: Nutrition | None = None
    model_config = {"extra": "allow"}

    @model_validator(mode="before")
    @classmethod
    def drop_derived_fields(cls, data: Any) -> Any:
        """Felder neben dem Rezept nie ins JSONB (``extra: "allow"`` nähme sie sonst an).

        Spalten bzw. Antwortfelder (``DERIVED_FIELDS``): Alte PWA-Stände und Importe
        packen sie mit in ``data``; verworfen statt 422, Altbestand verliert sie beim
        nächsten Speichern (W.56).
        """
        if isinstance(data, dict) and not DERIVED_FIELDS.isdisjoint(data):
            data = {k: v for k, v in data.items() if k not in DERIVED_FIELDS}
        return data

    @model_validator(mode="before")
    @classmethod
    def ensure_sections(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        if not data.get("sections"):
            data["sections"] = [{"section": ""}]
        return data

    @model_validator(mode="before")
    @classmethod
    def coerce_times(cls, data: Any) -> Any:
        """Zeiten als Text (alte PWA-Stände, YAML, ZIP) in Minuten statt 422.

        Nicht Umrechenbares landet in ``notes`` (``normalize_times``).
        """
        if isinstance(data, dict):
            normalize_times(data)
        return data


# ---------------------------------------------------------------------------
# Normalisation – safety net that runs on the plain dict before DB storage
# ---------------------------------------------------------------------------


def normalize_recipe_data(data: dict) -> dict:
    """Normalise a recipe data dict in-place and return it."""
    # --- ingredients ---
    for ing in data.get("ingredients", []):
        if not isinstance(ing, dict):
            continue
        ing.setdefault("name", "")
        ing.setdefault("section", "")
        if not isinstance(ing["section"], str):
            ing["section"] = str(ing["section"] or "")
        for amt in ing.get("amounts", []):
            if isinstance(amt, dict):
                amt["amount"] = _to_number(amt.get("amount"))
                amt.setdefault("unit", "")

    # --- steps ---
    for step in data.get("steps", []):
        if not isinstance(step, dict):
            continue
        step.setdefault("section", "")
        if not isinstance(step["section"], str):
            step["section"] = str(step["section"] or "")
        step.setdefault("haccp", {})
        step.setdefault("notes", [])

    # --- yields ---
    for yld in data.get("yields", []) or []:
        if not isinstance(yld, dict):
            continue
        yld.setdefault("unit", "Portionen")
        num = _to_number(yld.get("value"))
        if num is not None:
            yld["value"] = num

    # --- sections ---
    if not data.get("sections"):
        data["sections"] = [{"section": ""}]

    # --- Zeiten in Minuten (idempotent; RecipeData hat sie schon umgerechnet) ---
    normalize_times(data)

    return data


def _has_content(data: dict | None) -> bool:
    """Zutaten oder Schritte vorhanden; ``sections`` zählt nicht (füllt ``ensure_sections``)."""
    if not data:
        return False
    return bool(data.get("ingredients")) or bool(data.get("steps"))


def would_empty_recipe(stored: dict | None, new: dict) -> bool:
    """Ein PUT nähme einem Rezept mit Inhalt sowohl Zutaten als auch Schritte.

    Schutz gegen Clients, die eine Listenzeile (ohne Zutaten und Schritte) als
    vollständige Fassung zurückschreiben. Ein schon leeres Rezept darf leer bleiben.
    """
    return _has_content(stored) and not _has_content(new)


# Der Client zeigt den Text als Grund an („Rezept nicht gespeichert: …“), auch
# alte PWA-Stände: kurz halten. Deckt beide Ursachen ab: Fassung nicht
# vollständig geladen (neu laden) und bewusst geleert (löschen statt leeren).
EMPTYING_UPDATE_DETAIL = (
    "Zutaten und Schritte würden geleert, Rezept unverändert. "
    "Bitte neu laden oder, falls gewollt, das Rezept löschen"
)


# ---------------------------------------------------------------------------
# Request / Response schemas
# ---------------------------------------------------------------------------


class RecipeCreate(BaseModel):
    # Optional vom Client vergeben (idempotente Wiederholung); 409, falls sie schon existiert
    id: uuid.UUID | None = None
    recipe_name: str = Field(..., min_length=1, max_length=500)
    data: RecipeData = Field(default_factory=RecipeData)
    tags: list[str] | None = None

    @field_validator("id")
    @classmethod
    def _reject_nil_uuid(cls, value: uuid.UUID | None) -> uuid.UUID | None:
        # Nil-UUID ist kein vergebener Wert, sondern ein Platzhalter
        if value is not None and value.int == 0:
            raise ValueError("Nil-UUID ist als Rezept-ID nicht erlaubt")
        return value


class RecipeUpdate(BaseModel):
    recipe_name: str | None = Field(None, min_length=1, max_length=500)
    data: RecipeData | None = None
    tags: list[str] | None = None
    base_revision: uuid.UUID | None = Field(
        None,
        description=(
            "Revision, auf der die Änderung beruht. Weicht die gespeicherte ab: 409 mit "
            "`detail.current`. Ohne: unbedingt wie bisher."
        ),
    )
    revision: uuid.UUID | None = Field(
        None,
        description=(
            "Neue Revision (vom Client vergeben, je Änderung neu), Pflicht mit "
            "`base_revision`. Steht der Server schon darauf, ist es eine Wiederholung: 200 "
            "ohne zweite Änderung. Ohne `base_revision` ignoriert."
        ),
    )

    @model_validator(mode="after")
    def _check_revisions(self) -> RecipeUpdate:
        if self.base_revision is None:
            return self
        if self.revision is None:
            raise ValueError("`base_revision` erfordert `revision`")
        if self.revision == self.base_revision:
            raise ValueError("`revision` muss sich von `base_revision` unterscheiden")
        return self


# --- Response schemas ---


class RecipeListItem(BaseModel):
    """Slim recipe for gallery/list views."""

    id: uuid.UUID
    recipe_name: str
    author: str | None = None
    subtitle: str | None = None
    tags: list[str] = []
    imageurl: str | None = None
    first_image_id: uuid.UUID | None = None
    updated_at: datetime
    created_by: uuid.UUID | None = None
    revision: uuid.UUID

    model_config = {"from_attributes": True}


class RecipeResponse(BaseModel):
    """Full recipe detail."""

    id: uuid.UUID
    recipe_name: str
    data: dict
    tags: list[str] = []
    first_image_id: uuid.UUID | None = None
    created_by: uuid.UUID | None = None
    updated_by: uuid.UUID | None = None
    created_at: datetime
    updated_at: datetime
    revision: uuid.UUID

    model_config = {"from_attributes": True}


class RecipeListResponse(BaseModel):
    items: list[RecipeListItem]
    total: int
    page: int
    page_size: int
