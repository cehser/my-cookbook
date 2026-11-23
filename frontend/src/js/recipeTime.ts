import type { Recipe } from "@/types/recipe";

/**
 * Zubereitungszeiten als Minuten (U.20, R-08). Spiegel von
 * `backend/app/recipe_time.py`: gleiche Regeln, gleiche Testtabelle.
 *
 * Alte Caches (IndexedDB, Entwürfe, Vormerkung) und YAML-Dateien enthalten
 * noch Freitext. `normalizeRecipeTimes` rechnet ihn beim Lesen um; was keine
 * eindeutige Dauer ist (Spanne, „ca.“, Temperatur), wird geleert und als
 * „<Bezeichnung>: <Text>“ an die Notizen gehängt, wie im Backend.
 */

export const TIME_FIELDS = {
  prep_time: "Vorbereitung",
  cook_time: "Koch-/Bratzeit",
  bake_time: "Backzeit",
  total_time: "Gesamtzeit",
} as const;

export type TimeField = keyof typeof TIME_FIELDS;

const NUM = String.raw`\d+(?:[.,]\d+)?`;
const HOURS = String.raw`h|hr|hrs|std\.?|stunde|stunden|hour|hours`;
const MINUTES = String.raw`min\.?|mins|minute|minuten|minutes`;

const DURATION = new RegExp(
  String.raw`^(?:(${NUM})\s*(?:${HOURS}))?\s*(?:(\d+)\s*(?:${MINUTES})?)?$`,
  "i",
);
const MINUTE_UNIT = new RegExp(MINUTES, "i");
const CLOCK = /^(\d+):([0-5]\d)$/;
const PLAIN = /^\d+$/;

/**
 * Minuten aus einer Zahl oder einem eindeutigen Text, sonst `null`.
 * Text: „45“, „45 Min.“, „15 Minuten“, „2 Std.“, „1,5 h“, „1 Std. 30 Min.“,
 * „1h30“, „1:30“.
 */
export function parseMinutes(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  if (PLAIN.test(text)) return Number(text);
  const clock = CLOCK.exec(text);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const match = DURATION.exec(text);
  if (!match) return null;
  const [, hours, minutes] = match;
  if (hours === undefined && minutes === undefined) return null;
  if (hours === undefined && !MINUTE_UNIT.test(text)) return null;
  const h = hours ? Number(hours.replace(",", ".")) : 0;
  return Math.round(h * 60) + (minutes ? Number(minutes) : 0);
}

/**
 * Zeile an die Notizen hängen; `false`, wenn das nicht geht. Text: neue
 * Zeile; Liste (fremde Datei): neuer Eintrag; fehlend: neuer Text. Steht die
 * Zeile schon da, nicht doppelt. Andere Typen bleiben unangetastet.
 */
function appendNote(recipe: Recipe, line: string): boolean {
  const notes: unknown = recipe.notes;
  if (notes === undefined || notes === null) {
    recipe.notes = line;
  } else if (typeof notes === "string") {
    if (notes.split("\n").some((n) => n.trim() === line)) return true;
    recipe.notes = notes.trim() ? `${notes.trimEnd()}\n${line}` : line;
  } else if (Array.isArray(notes)) {
    if (!notes.includes(line)) notes.push(line);
  } else {
    return false;
  }
  return true;
}

/**
 * Zeitfelder in-place auf Minuten bringen (Text alter Stände), Rezept
 * zurückgeben. Fehlende Felder bleiben fehlend; idempotent. Sind die
 * Notizen weder Text noch Liste, bleibt ein nicht umrechenbares Feld stehen.
 */
export function normalizeRecipeTimes<T extends Recipe>(recipe: T): T {
  if (!recipe || typeof recipe !== "object") return recipe;
  for (const [field, label] of Object.entries(TIME_FIELDS) as [
    TimeField,
    string,
  ][]) {
    if (!(field in recipe)) continue;
    const value: unknown = recipe[field];
    if (value === undefined) continue;
    const minutes = parseMinutes(value);
    if (minutes === null) {
      const text =
        typeof value === "string"
          ? value.trim()
          : typeof value === "number"
            ? String(value)
            : "";
      // Notiz nicht anhängbar: Feld unverändert lassen, Text nicht verlieren
      if (text && !appendNote(recipe, `${label}: ${text}`)) continue;
    }
    recipe[field] = minutes;
  }
  return recipe;
}
