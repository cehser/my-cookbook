"""Zubereitungszeiten als Minuten (U.20, R-08).

Die vier Zeitfelder eines Rezepts (``TIME_FIELDS``) sind ganze Minuten oder ``None``. Ältere
Clients sowie alte YAML- und ZIP-Dateien liefern Freitext. ``parse_minutes`` rechnet ihn nur um,
wenn die ganze Angabe eine Dauer ist; alles andere (Spannen, „ca.“, Temperaturen) gibt ``None``.
``normalize_times`` leert solche Felder und hängt den Text an die Rezept-Notizen an, damit nichts
verloren geht. Das Schema (``RecipeData``) nutzt dieses Modul; Migration 008 enthält eine
eingefrorene Kopie (Migrationen importieren keinen App-Code). Das Frontend spiegelt die Regeln
in ``src/js/recipeTime.ts``.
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


def _round(value: float) -> int:
    """Kaufmännisch runden (0,5 auf), wie ``Math.round`` im Frontend; ``round`` rundet 2,5 auf 2."""
    return math.floor(value + 0.5)


def parse_minutes(value: Any) -> int | None:
    """Minuten aus einer Zahl oder einem eindeutigen Text, sonst ``None``.

    Zahlen gelten als Minuten (kaufmännisch gerundet, nicht negativ). Text: ``45``, ``45 Min.``,
    ``15 Minuten``, ``2 Std.``, ``1,5 h``, ``1 Std. 30 Min.``, ``1h30``, ``1:30``. Eine Zahl ohne
    Einheit nach Stunden zählt als Minuten (``1h30``); eine Zahl mit Komma ohne Einheit ist
    nicht eindeutig.
    """
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        if not math.isfinite(value) or value < 0:
            return None
        return _round(value)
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
    return _round(hours * 60) + minutes


def _append_note(data: dict, line: str) -> bool:
    """Zeile an die Notizen hängen; ``False``, wenn das nicht geht.

    Text: neue Zeile; Liste (Altbestand oder fremde Datei): neuer Eintrag; fehlend: neuer Text.
    Steht die Zeile schon da, nicht doppelt (ein alter Client schickt denselben Text samt der
    ergänzten Notizen erneut). Andere Typen bleiben unangetastet.
    """
    notes = data.get("notes")
    if notes is None:
        data["notes"] = line
    elif isinstance(notes, str):
        if line in (n.strip() for n in notes.splitlines()):
            return True
        data["notes"] = f"{notes.rstrip()}\n{line}" if notes.strip() else line
    elif isinstance(notes, list):
        if line not in notes:
            notes.append(line)
    else:
        return False
    return True


def normalize_times(data: dict) -> dict:
    """Zeitfelder in-place auf Minuten bringen und ``data`` zurückgeben.

    Leer bzw. ohne Angabe → ``None``. Nicht umrechenbarer Text → ``None`` und als
    „<Bezeichnung>: <Text>“ in die Notizen. Lässt sich die Notiz nicht anhängen (``notes`` weder
    Text noch Liste), bleibt das Feld unverändert: kein Datenverlust, das Schema lehnt es ab.
    Idempotent: Minuten bleiben unverändert.
    """
    for field, label in TIME_FIELDS.items():
        if field not in data:
            continue
        value = data[field]
        minutes = parse_minutes(value)
        if minutes is None and not isinstance(value, bool):
            text = value.strip() if isinstance(value, str) else None
            if isinstance(value, (int, float)):
                text = str(value)
            if text and not _append_note(data, f"{label}: {text}"):
                continue
        data[field] = minutes
    return data
