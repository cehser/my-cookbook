"""Nährwerte je Portion (13.2): gespeicherte Form im Rezept und Antwortschema der KI.

``Nutrition`` liegt als ``data.nutrition`` im JSONB. Angezeigt wird nur, was das Backend
selbst nachgerechnet hat (Summe der Zutaten geteilt durch die Portionen), nie der
Portionswert der KI (Rule ``ai-import.md``, „Nährwerte“).
"""

from __future__ import annotations

from pydantic import BaseModel, Field


class NutritionValues(BaseModel):
    kcal: float = Field(ge=0)
    protein_g: float = Field(ge=0)
    fat_g: float = Field(ge=0)
    carbs_g: float = Field(ge=0)


class NutritionItem(NutritionValues):
    """Annahme der KI zu einer Zutat (ganze Rezeptmenge, nicht je Portion)."""

    ingredient: str
    grams: float = Field(ge=0)


class Nutrition(BaseModel):
    """Schätzung, wie sie im Rezept steht.

    ``portions``: Portionen bei der Schätzung, ``None`` = Werte für das ganze Rezept;
    ``unit`` deren Einheit (Anzeige „je Stück“, unklare „je Portion“).
    ``basis``: Fingerabdruck aus Zutaten und Portionen (``services/nutrition.fingerprint``).
    ``stale`` setzt nur das Backend (bei jedem PUT neu berechnet), nie der Client.
    """

    per_portion: NutritionValues
    portions: float | None = None
    # Einheit von ``yields[0]`` bei der Schätzung („Stück“); ``None``: ohne oder leer
    unit: str | None = None
    items: list[NutritionItem] = Field(default_factory=list)
    basis: str
    model: str
    # ISO-8601 als Text: ``model_dump`` landet unverändert im JSONB (kein ``datetime``)
    estimated_at: str
    stale: bool = False


# ---------------------------------------------------------------------------
# Structured Output (strict: alle Felder Pflicht). Feldnamen deutsch wie im Prompt.
# ---------------------------------------------------------------------------


class AINutritionItem(BaseModel):
    nr: int
    zutat: str
    gramm: float
    kcal: float
    eiweiss_g: float
    fett_g: float
    kohlenhydrate_g: float


class AINutrition(BaseModel):
    zutaten: list[AINutritionItem]
    portion_kcal: float
    portion_eiweiss_g: float
    portion_fett_g: float
    portion_kohlenhydrate_g: float
