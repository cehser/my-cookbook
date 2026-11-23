import { parseMinutes } from "./recipeTime";

export interface InfoTime {
  key: "total" | "prep" | "cook" | "bake";
  /** „Gesamtzeit“, „Vorbereitung“, „Kochen“, „Backen“ */
  label: string;
  text: string;
}

/**
 * Zeiten der Infozeile (U.21, auch PDF 10.1): mit Gesamtzeit nur diese,
 * sonst alle vorhandenen Einzelzeiten. Leer ohne Zeiten.
 */
export function infoTimes(recipe: {
  total_time?: number | string | null;
  prep_time?: number | string | null;
  cook_time?: number | string | null;
  bake_time?: number | string | null;
}): InfoTime[] {
  const total = formatRecipeTime(recipe.total_time);
  if (total) return [{ key: "total", label: "Gesamtzeit", text: total }];
  return (
    [
      ["prep", "Vorbereitung", recipe.prep_time],
      ["cook", "Kochen", recipe.cook_time],
      ["bake", "Backen", recipe.bake_time],
    ] as const
  )
    .map(([key, label, value]) => ({
      key,
      label,
      text: formatRecipeTime(value),
    }))
    .filter((t) => t.text);
}

/**
 * Anzeige einer Rezeptzeit (R-08, U.20): Minuten < 60 → „N Min.“, sonst
 * „H Std.“ bzw. „H Std. M Min.“. Text alter Stände (Cache, Entwurf) wird
 * umgerechnet; nicht Umrechenbares erscheint unverändert, nie ein
 * angehängtes „Min“. Leer bei fehlender Angabe.
 */
export function formatRecipeTime(
  value: number | string | null | undefined,
): string {
  if (value === null || value === undefined) return "";
  const minutes = parseMinutes(value);
  if (minutes === null) return typeof value === "string" ? value.trim() : "";
  if (minutes < 60) return `${minutes} Min.`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
}
