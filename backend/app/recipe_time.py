"""Zubereitungszeiten als Minuten (U.20, R-08).

Die vier Zeitfelder eines Rezepts (``TIME_FIELDS``) sind ganze Minuten oder ``None``. Ältere
Clients sowie alte YAML- und ZIP-Dateien liefern Freitext. ``parse_minutes`` rechnet ihn nur um,
wenn die ganze Angabe eine Dauer ist; alles andere (Spannen, „ca.“, Temperaturen) gibt ``None``.
``normalize_times`` leert solche Felder und hängt den Text an die Rezept-Notizen an, damit nichts
verloren geht. Dieselben Regeln nutzen Schema (``RecipeData``) und Migration 008; das Frontend
spiegelt sie in ``src/js/recipeTime.ts``.
"""

from __future__ import annotations

import math
import re
from typing import Any

# Feld → Bezeichnung für die Notiz (wie im Editor)
TIME_FIELDS: dict[str, str] = {
    "prep_time": "Vorbereitung",
    "cook_time": "Koch-/Bratzeit",
    "bake_time": "Backzeit",
    "total_time": "Gesamtzeit",
}

_NUM = r"\d+(?:[.,]\d+)?"
_HOURS = r"h|hr|hrs|std\.?|stunde|stunden|hour|hours"
_MINUTES = r"min\.?|mins|minute|minuten|minutes"

# „1 Std. 30 Min.“, „1h30“, „1,5 Std.“, „45 Min.“ – ganze Angabe, Stunden vor Minuten
_DURATION = re.compile(
    rf"^(?:(?P<h>{_NUM})\s*(?:{_HOURS}))?\s*(?:(?P<m>\d+)\s*(?:{_MINUTES})?)?$",
    re.IGNORECASE,
)
_CLOCK = re.compile(r"^(?P<h>\d+):(?P<m>[0-5]\d)$")
_PLAIN = re.compile(r"^\d+$")


def _to_float(text: str) -> float:
    return float(text.replace(",", "."))


def parse_minutes(value: Any) -> int | None:
    """Minuten aus einer Zahl oder einem eindeutigen Text, sonst ``None``.

    Zahlen gelten als Minuten (gerundet, nicht negativ). Text: ``45``, ``45 Min.``,
    ``15 Minuten``, ``2 Std.``, ``1,5 h``, ``1 Std. 30 Min.``, ``1h30``, ``1:30``. Eine Zahl ohne
    Einheit nach Stunden zählt als Minuten (``1h30``); eine Zahl mit Komma ohne Einheit ist
    nicht eindeutig.
    """
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        if not math.isfinite(value) or value < 0:
            return None
        return round(value)
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not text:
        return None
    if _PLAIN.match(text):
        return int(text)
    if clock := _CLOCK.match(text):
        return int(clock["h"]) * 60 + int(clock["m"])
    match = _DURATION.match(text)
    if not match or (match["h"] is None and match["m"] is None):
        return None
    if match["h"] is None and not re.search(_MINUTES, text, re.IGNORECASE):
        return None  # reine Zahl ist oben schon erledigt; hier fehlte die Einheit
    hours = _to_float(match["h"]) if match["h"] else 0.0
    minutes = int(match["m"]) if match["m"] else 0
    return round(hours * 60) + minutes


def _append_note(data: dict, line: str) -> None:
    """Zeile an die Notizen hängen; steht sie schon da, nicht doppelt.

    Schickt ein alter Client denselben Text samt der schon ergänzten Notizen erneut, entsteht
    keine zweite Zeile.
    """
    notes = data.get("notes")
    if notes is not None and not isinstance(notes, str):
        return  # ungültige Notizen nicht überschreiben; das Schema lehnt sie ab
    if isinstance(notes, str) and line in (n.strip() for n in notes.splitlines()):
        return
    if isinstance(notes, str) and notes.strip():
        data["notes"] = f"{notes.rstrip()}\n{line}"
    else:
        data["notes"] = line


def normalize_times(data: dict) -> dict:
    """Zeitfelder in-place auf Minuten bringen und ``data`` zurückgeben.

    Leer bzw. ohne Angabe → ``None``. Nicht umrechenbarer Text → ``None`` und als
    „<Bezeichnung>: <Text>“ in die Notizen. Idempotent: Minuten bleiben unverändert.
    """
    for field, label in TIME_FIELDS.items():
        if field not in data:
            continue
        value = data[field]
        minutes = parse_minutes(value)
        if minutes is None and isinstance(value, str) and value.strip():
            _append_note(data, f"{label}: {value.strip()}")
        elif minutes is None and isinstance(value, (int, float)) and not isinstance(value, bool):
            _append_note(data, f"{label}: {value}")
        data[field] = minutes
    return data
