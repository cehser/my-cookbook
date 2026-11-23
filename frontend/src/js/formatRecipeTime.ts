import { parseMinutes } from "./recipeTime";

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
