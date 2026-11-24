/**
 * Inhaltlicher Vergleich zweier Rezeptfassungen (12.4, „Basis ohne
 * Revision“, Konzept 12 O17): gleich heißt, ein Speichern änderte auf dem
 * Server nichts am Inhalt.
 *
 * Verglichen wird die Nutzlast (`recipeToPayload`: Titel, `data`, Tags) nach
 * derselben Normalisierung wie beim Laden in den Editor (Zeiten, Abschnitte).
 * Leere Werte (`null`, `""`, `[]`, `{}`, fehlend) gelten als gleich, ebenso
 * die Reihenfolge der Schlüssel und der Tags (Menge). `nutrition` zählt nicht: Der PUT übernimmt
 * sie nie aus dem Body (13.2), sie steht allein beim Server. Bis 12.7 genügt
 * diese grobe Gleichheit, eine Abweichung führt zur Rückfrage.
 */

import { deepCopyJSON } from "@/js/deepCopy";
import { isEqualPlain } from "@/js/isEqualPlain";
import { recipeToPayload } from "@/js/recipeMapping";
import { normalizeForEditor } from "@/js/recipeSections";
import { normalizeRecipeTimes } from "@/js/recipeTime";
import type { Recipe } from "@/types/recipe";

/** Leere Werte entfernen (rekursiv); `undefined` für „leer“. */
function withoutEmpty(value: unknown): unknown {
  if (value === null || value === undefined || value === "") return undefined;
  if (Array.isArray(value)) {
    const items = value.map((v) => withoutEmpty(v) ?? null);
    return items.length ? items : undefined;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const cleaned = withoutEmpty(v);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return value;
}

function comparable(recipe: Recipe): unknown {
  const copy = normalizeRecipeTimes(deepCopyJSON(recipe));
  normalizeForEditor(copy);
  const payload = recipeToPayload(copy);
  const { nutrition: _n, ...data } = payload.data;
  // Tags als Menge: Der Server liefert sie nach Namen sortiert
  const tags = [...new Set(payload.tags ?? [])].sort();
  return withoutEmpty({ ...payload, tags, data });
}

/** Gleicher Inhalt im Sinne des Speicherns (siehe Modulkommentar). */
export function sameRecipeContent(a: Recipe, b: Recipe): boolean {
  return isEqualPlain(comparable(a), comparable(b));
}
