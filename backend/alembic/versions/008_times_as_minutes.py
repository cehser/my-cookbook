"""Zubereitungszeiten als Minuten (U.20, R-08).

``prep_time``, ``cook_time``, ``total_time``, ``bake_time`` im JSONB ``recipes.data`` werden
ganze Minuten oder ``null``. Umgerechnet wird mit einer eingefrorenen Kopie des Parsers aus
``app/recipe_time.py`` (Stand U.20, unten im Modul): Nicht eindeutiger Text (Spanne, „ca.“, Temperatur)
wird geleert und als „<Bezeichnung>: <Text>“ an ``notes`` gehängt (Text: neue Zeile, Liste:
neuer Eintrag); sind die Notizen weder Text noch Liste, bleibt das Feld unverändert.
``updated_at`` bleibt.

``downgrade``: Minuten zurück in Text „N Min.“; in die Notizen Übernommenes bleibt dort.

Revision ID: 008_times_as_minutes
Revises: 007_image_kind
Create Date: 2026-11-23
"""

import json
import math
import re
from typing import Any

import sqlalchemy as sa
from alembic import context, op

revision = "008_times_as_minutes"
down_revision = "007_image_kind"
branch_labels = None
depends_on = None

# --- Eingefrorene Kopie von app/recipe_time.py (Stand U.20) -----------------------------------
# Migrationen importieren keinen App-Code: Wird das Modul später geändert, umbenannt oder
# verschoben, muss 008 unverändert laden und dasselbe tun. Nicht an das App-Modul angleichen.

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


# --- Ende der Kopie ---------------------------------------------------------------------------

_FIELDS = list(TIME_FIELDS)


def _rows_with_times() -> list[tuple[object, dict]]:
    # Offline-Modus (``alembic upgrade --sql``): keine Daten lesbar, die Umrechnung läuft in
    # Python. Dort nur ein Hinweis im SQL; beim Start des Backends (online) läuft sie.
    if context.is_offline_mode():
        op.execute("-- 008_times_as_minutes: Datenmigration nur online (Python-Parser)")
        return []
    rows = (
        op.get_bind()
        .execute(
            sa.text("SELECT id, data FROM recipes WHERE data ?| CAST(:fields AS text[])"),
            {"fields": _FIELDS},
        )
        .all()
    )
    # Ohne Typangabe kann der Treiber JSONB als Text liefern
    return [(rid, json.loads(data) if isinstance(data, str) else data) for rid, data in rows]


def _store(recipe_id, data: dict) -> None:
    op.get_bind().execute(
        sa.text("UPDATE recipes SET data = CAST(:data AS jsonb) WHERE id = :id"),
        {"id": recipe_id, "data": json.dumps(data, ensure_ascii=False)},
    )


def upgrade() -> None:
    for recipe_id, data in _rows_with_times():
        before = json.dumps(data, sort_keys=True)
        normalize_times(data)
        if json.dumps(data, sort_keys=True) != before:
            _store(recipe_id, data)


def downgrade() -> None:
    for recipe_id, data in _rows_with_times():
        changed = False
        for field in _FIELDS:
            value = data.get(field)
            if isinstance(value, int) and not isinstance(value, bool):
                data[field] = f"{value} Min."
                changed = True
        if changed:
            _store(recipe_id, data)
