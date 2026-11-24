"""Nährwerte per KI schätzen (13.2): Anfrage, Prüfung, höchstens eine Wiederholung.

Angezeigt wird nur eine Zahl, die das Backend selbst nachgerechnet hat: Summe der
Zutatenwerte geteilt durch die Portionen. Der Portionswert der KI dient nur als
Gegenprobe. Weicht er um mehr als ``TOLERANCE`` ab, oder passen die Einträge nicht zu den
nummerierten Zutaten (fehlend, doppelt), wird einmal neu gefragt; bleibt es unstimmig,
502 ohne Speichern.

Hintergrund (Versuch 13.1): Die Summe der Zutatenwerte war in 4 von 5 Rezepten genau
doppelt so hoch wie der Portionswert der KI. Deshalb sind die Zutaten nummeriert, jede
muss genau einmal vorkommen; Einträge mit fremder Nummer (Summen- oder Gesamtzeilen)
fallen weg.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from fastapi import HTTPException, status
from pydantic import ValidationError

from app.recipe_nutrition import IngredientEntry
from app.schemas.nutrition import (
    AINutrition,
    Nutrition,
    NutritionItem,
    NutritionValues,
)
from app.services.openai_client import OPENAI_TIMEOUT_S, get_client, openai_errors

logger = logging.getLogger(__name__)

_PROMPT_PATH = Path(__file__).resolve().parents[2] / "prompts" / "nutrition_prompt.md"
# Fehlt die Datei, ist das Image kaputt: lieber nicht starten (wie der System-Prompt)
NUTRITION_PROMPT = _PROMPT_PATH.read_text(encoding="utf-8").strip()

MAX_OUTPUT_TOKENS = 6000
# Höchste Abweichung des KI-Portionswerts (kcal) vom nachgerechneten Wert
TOLERANCE = 0.15
# Beide Versuche teilen sich das Zeitbudget eines KI-Aufrufs (nginx 150 s für /api/v1/ai/).
# Ein zweiter Versuch nur mit mindestens so viel Restzeit.
MIN_RETRY_S = 20.0

INCONSISTENT_DETAIL = "Schätzung nicht stimmig, bitte erneut versuchen."


class InconsistentEstimate(Exception):
    """Antwort der KI passt nicht zu den Zutaten oder zu ihrem eigenen Portionswert."""


@dataclass(frozen=True)
class CheckedEstimate:
    per_portion: NutritionValues
    items: list[NutritionItem]
    dropped: int
    deviation: float


def build_input(title: str, portions: float | None, entries: list[IngredientEntry]) -> str:
    if portions:
        portion_line = f"Portionen: {portions:g}"
    else:
        portion_line = "Portionen: 1 (keine Angabe, Werte für das ganze Rezept)"
    lines = [f"{i}. {e.line}" for i, e in enumerate(entries, 1)]
    return "\n".join([f"Rezept: {title}", portion_line, "Zutaten:", *lines])


def _round(value: float) -> float:
    return round(value, 1)


def check_estimate(
    answer: AINutrition, entries: list[IngredientEntry], portions: float | None
) -> CheckedEstimate:
    """Nachrechnen; wirft ``InconsistentEstimate``, wenn die Antwort nicht stimmig ist."""
    count = len(entries)
    by_nr = {}
    dropped = 0
    for item in answer.zutaten:
        if not 1 <= item.nr <= count:
            dropped += 1
            continue
        if item.nr in by_nr:
            raise InconsistentEstimate(f"Zutat {item.nr} doppelt")
        values = (item.gramm, item.kcal, item.eiweiss_g, item.fett_g, item.kohlenhydrate_g)
        if any(v < 0 for v in values):
            raise InconsistentEstimate(f"Zutat {item.nr} mit negativem Wert")
        by_nr[item.nr] = item
    missing = sorted(set(range(1, count + 1)) - by_nr.keys())
    if missing:
        raise InconsistentEstimate(f"Zutaten fehlen: {missing}")

    ordered = [by_nr[nr] for nr in range(1, count + 1)]
    divisor = portions or 1.0
    per_portion = NutritionValues(
        kcal=_round(sum(i.kcal for i in ordered) / divisor),
        protein_g=_round(sum(i.eiweiss_g for i in ordered) / divisor),
        fat_g=_round(sum(i.fett_g for i in ordered) / divisor),
        carbs_g=_round(sum(i.kohlenhydrate_g for i in ordered) / divisor),
    )
    deviation = abs(answer.portion_kcal - per_portion.kcal) / max(per_portion.kcal, 1.0)
    if deviation > TOLERANCE:
        raise InconsistentEstimate(
            f"kcal je Portion: KI {answer.portion_kcal:.0f}, nachgerechnet "
            f"{per_portion.kcal:.0f} ({deviation:.0%})"
        )
    items = [
        NutritionItem(
            ingredient=entries[i.nr - 1].name or i.zutat,
            grams=_round(i.gramm),
            kcal=_round(i.kcal),
            protein_g=_round(i.eiweiss_g),
            fat_g=_round(i.fett_g),
            carbs_g=_round(i.kohlenhydrate_g),
        )
        for i in ordered
    ]
    return CheckedEstimate(per_portion, items, dropped, deviation)


def _unusable_answer() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail="Die KI-Antwort war unvollständig oder ungültig. Bitte erneut versuchen.",
    )


async def _ask(model: str, text: str, timeout: float) -> AINutrition:
    client = get_client(timeout=timeout)
    try:
        with openai_errors(model):
            response = await client.responses.parse(
                model=model,
                instructions=NUTRITION_PROMPT,
                input=text,
                text_format=AINutrition,
                max_output_tokens=MAX_OUTPUT_TOKENS,
            )
    except ValidationError as exc:
        logger.warning("Antwort passt nicht zum Nährwertschema (Modell %s): %s", model, exc)
        raise _unusable_answer() from exc
    answer = response.output_parsed
    if response.status != "completed" or answer is None:
        logger.warning(
            "Keine auswertbare Nährwert-Antwort (Modell %s, Status %s, %s)",
            model,
            response.status,
            response.incomplete_details,
        )
        raise _unusable_answer()
    return answer


async def estimate_nutrition(
    *,
    model: str,
    title: str,
    portions: float | None,
    entries: list[IngredientEntry],
    basis: str,
) -> Nutrition:
    """Schätzung mit höchstens einer Wiederholung bei unstimmiger Antwort."""
    text = build_input(title, portions, entries)
    deadline = time.monotonic() + OPENAI_TIMEOUT_S
    for attempt in (1, 2):
        remaining = deadline - time.monotonic()
        answer = await _ask(model, text, remaining)
        try:
            checked = check_estimate(answer, entries, portions)
        except InconsistentEstimate as exc:
            logger.warning("Nährwerte unstimmig (Modell %s, Versuch %d): %s", model, attempt, exc)
            if attempt == 1 and deadline - time.monotonic() >= MIN_RETRY_S:
                continue
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, INCONSISTENT_DETAIL) from exc
        logger.info(
            "Nährwerte geschätzt (Modell %s, Versuch %d, %d Zutaten, %d Zusatzzeilen verworfen,"
            " Abweichung KI %.1f %%)",
            model,
            attempt,
            len(entries),
            checked.dropped,
            checked.deviation * 100,
        )
        return Nutrition(
            per_portion=checked.per_portion,
            portions=portions,
            items=checked.items,
            basis=basis,
            model=model,
            estimated_at=datetime.now(UTC).isoformat(timespec="seconds"),
        )
    raise AssertionError("unerreichbar")  # pragma: no cover
