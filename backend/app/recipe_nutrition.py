"""Grundlage einer Nährwert-Schätzung (13.2): Zutaten, Portionen, Fingerabdruck, ``stale``.

Der Fingerabdruck (``basis``) wird nur hier berechnet, nie im Frontend nachgebaut. Er
umfasst, was die Schätzung beeinflusst: Portionen (``yields[0].value``) und je Zutat
Name, Mengen, Verarbeitung und Notizen. Reine Formatänderungen zählen nicht:
Reihenfolge und Abschnitt der Zutaten, Leerzeichen, Groß-/Kleinschreibung, ``"250"``
statt ``250``, leere Mengen und Zeilen, Altformat einzelner Text statt Liste
(``notes``/``processing``, wie ``textList`` im Frontend).
"""

from __future__ import annotations

import copy
import hashlib
import json
from dataclasses import dataclass
from typing import Any

from app.schemas.recipe import RecipeData, _to_number, normalize_recipe_data


@dataclass(frozen=True)
class IngredientEntry:
    """Zutat, wie sie an die KI geht (``line``) und in den Fingerabdruck (``key``)."""

    name: str
    line: str
    key: str


def _clean(value: object) -> str:
    return " ".join(str(value).split()) if value is not None else ""


def _text_list(value: object) -> list[str]:
    """Liste erwartet, einzelner Text oder Zahl geduldet (Altbestand); leere fallen weg."""
    items = value if isinstance(value, list) else [] if value is None else [value]
    out = [_clean(x) for x in items if isinstance(x, (str, int, float))]
    return [x for x in out if x]


def _number_text(value: float) -> str:
    return f"{value:g}"


def _first_yield(data: dict[str, Any]) -> dict[str, Any] | None:
    yields = data.get("yields") or []
    first = yields[0] if isinstance(yields, list) and yields else None
    return first if isinstance(first, dict) else None


def portions_of(data: dict[str, Any]) -> float | None:
    """Portionen aus ``yields[0].value``; fehlend, 0 oder unlesbar → ``None`` (ganzes Rezept)."""
    first = _first_yield(data)
    value = _to_number(first.get("value")) if first else None
    return float(value) if value and value > 0 else None


def unit_of(data: dict[str, Any]) -> str | None:
    """Einheit aus ``yields[0].unit`` (z. B. „Stück“); ohne Portionen oder leer ``None``.

    Die Anzeige macht daraus „je Stück“ (``js/nutrition.ts``), unklare Einheiten „je Portion“.
    """
    first = _first_yield(data)
    if portions_of(data) is None or first is None:
        return None
    return _clean(first.get("unit")) or None


def _unit_key(unit: str | None) -> str:
    """Einheit für den Fingerabdruck: leer und „Portion(en)“ sind dasselbe."""
    key = (unit or "").casefold()
    return "portion" if key in ("", "portion", "portionen") else key


def ingredient_entries(data: dict[str, Any]) -> list[IngredientEntry]:
    """Zutaten in Rezeptreihenfolge, ohne leere Zeilen."""
    entries: list[IngredientEntry] = []
    for ing in data.get("ingredients") or []:
        if not isinstance(ing, dict):
            continue
        name = _clean(ing.get("name"))
        amounts: list[tuple[float | None, str]] = []
        for amt in ing.get("amounts") or []:
            if not isinstance(amt, dict):
                continue
            number = _to_number(amt.get("amount"))
            unit = _clean(amt.get("unit"))
            if number is None and not unit:
                continue
            amounts.append((None if number is None else round(float(number), 6), unit))
        processing = _text_list(ing.get("processing"))
        notes = _text_list(ing.get("notes"))
        if not name and not amounts:
            continue

        quantity = " oder ".join(
            " ".join(x for x in (_number_text(n) if n is not None else "", u) if x)
            for n, u in amounts
        )
        line = " ".join(x for x in (quantity, name) if x)
        if processing:
            line += ", " + ", ".join(processing)
        if notes:
            line += f" ({'; '.join(notes)})"
        key = json.dumps(
            {
                "name": name.casefold(),
                "amounts": [[n, u.casefold()] for n, u in amounts],
                "processing": [x.casefold() for x in processing],
                "notes": [x.casefold() for x in notes],
            },
            sort_keys=True,
            ensure_ascii=False,
        )
        entries.append(IngredientEntry(name=name, line=line, key=key))
    return entries


def fingerprint(data: dict[str, Any]) -> str:
    """Fingerabdruck aus Portionen, ihrer Einheit und den Zutaten (Reihenfolge egal)."""
    payload = {
        "portions": portions_of(data),
        "unit": _unit_key(unit_of(data)),
        "ingredients": sorted(e.key for e in ingredient_entries(data)),
    }
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]


def mark_nutrition_stale(data: dict[str, Any]) -> None:
    """``nutrition.stale`` vor dem Speichern neu berechnen (an Ort und Stelle).

    Den Wert ``stale`` aus dem Body übernimmt das Backend nie; ohne Schätzung kein Feld.
    """
    nutrition = data.get("nutrition")
    if not isinstance(nutrition, dict):
        data.pop("nutrition", None)
        return
    nutrition["stale"] = nutrition.get("basis") != fingerprint(data)


def public_recipe_data(data: dict[str, Any]) -> dict[str, Any]:
    """``data`` für geteilte Links (13.2): Nährwerte ohne ``basis`` und ``model``.

    Die Ansicht braucht nur Werte, Einheit, Annahmen und ``stale``; Fingerabdruck und
    Modellname gehen Empfänger ohne Konto nichts an.
    """
    nutrition = data.get("nutrition")
    if not isinstance(nutrition, dict):
        return data
    public = {k: v for k, v in nutrition.items() if k not in ("basis", "model")}
    return {**data, "nutrition": public}


def storable_data(
    data: RecipeData, stored: dict[str, Any] | None = None, *, update: bool = False
) -> dict[str, Any]:
    """``data`` für das JSONB: normalisiert, ``nutrition.stale`` neu berechnet.

    Einziger Weg für POST, PUT und Gesamtimport. ``nutrition`` zählt nur als gesendet,
    wenn der Body es enthält (``model_dump`` setzt sonst ``None`` ein).

    - ``update`` (PUT): Eine Schätzung schreibt nur der Endpunkt. Vom Body zählt nur
      ``nutrition: null`` (entfernen). Fehlt das Feld oder steht dort eine Schätzung, gilt
      die gespeicherte aus ``stored`` (ohne: keine). So schreibt kein Client erfundene
      oder ältere Werte mit passender ``basis``.
    - sonst (POST, Gesamtimport): ``nutrition`` aus dem Body, etwa beim Duplikat.
    """
    raw = normalize_recipe_data(data.model_dump())
    sent = "nutrition" in data.model_fields_set
    if update:
        previous = (stored or {}).get("nutrition")
        if (sent and raw.get("nutrition") is None) or not isinstance(previous, dict):
            raw.pop("nutrition", None)
        else:
            raw["nutrition"] = copy.deepcopy(previous)
    elif not sent:
        raw.pop("nutrition", None)
    mark_nutrition_stale(raw)
    return raw
