import type { Nutrition, Recipe } from "@/types/recipe";

/**
 * Formatierung der Nährwerte (13.2) für Ansicht und PDF. Werte je Portion,
 * wie das Backend sie nachgerechnet hat; der Portionsrechner ändert sie
 * nicht. Ohne Portionen bei der Schätzung gilt der Wert für das ganze
 * Rezept („je Rezept“). Gerundet: kcal auf 10, Gramm auf 1.
 */

export interface NutritionAssumption {
  ingredient: string;
  /** „250 g“ */
  grams: string;
  /** „900 kcal“ */
  kcal: string;
}

export interface NutritionSummary {
  /** „≈ 420 kcal · 15 g Eiweiß · 25 g Fett · 39 g KH“ */
  values: string;
  /** „je Portion (geschätzt)“ bzw. „je Rezept (geschätzt)“ */
  per: string;
  /** Für Screenreader ausgeschrieben */
  spoken: string;
  stale: boolean;
  items: NutritionAssumption[];
}

const roundKcal = (value: number) => Math.round(value / 10) * 10;
const roundGram = (value: number) => Math.round(value);

const number = (value: number) => value.toLocaleString("de-DE");

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Nur eine vollständige Schätzung; alles andere (Altbestand, Unfug) gilt als keine. */
export function recipeNutrition(
  recipe: Pick<Recipe, "nutrition"> | null | undefined,
): Nutrition | null {
  const n = recipe?.nutrition as Partial<Nutrition> | null | undefined;
  const p = n?.per_portion;
  if (!n || !p) return null;
  const values = [p.kcal, p.protein_g, p.fat_g, p.carbs_g];
  return values.every(isNumber) ? (n as Nutrition) : null;
}

export function nutritionSummary(
  recipe: Pick<Recipe, "nutrition"> | null | undefined,
): NutritionSummary | null {
  const n = recipeNutrition(recipe);
  if (!n) return null;
  const p = n.per_portion;
  const kcal = number(roundKcal(p.kcal));
  const protein = number(roundGram(p.protein_g));
  const fat = number(roundGram(p.fat_g));
  const carbs = number(roundGram(p.carbs_g));
  const perWord = n.portions ? "Portion" : "Rezept";
  const items = (Array.isArray(n.items) ? n.items : [])
    .filter((i) => typeof i?.ingredient === "string")
    .map((i) => ({
      ingredient: i.ingredient,
      grams: `${number(roundGram(isNumber(i.grams) ? i.grams : 0))} g`,
      kcal: `${number(roundKcal(isNumber(i.kcal) ? i.kcal : 0))} kcal`,
    }));
  return {
    values: `≈ ${kcal} kcal · ${protein} g Eiweiß · ${fat} g Fett · ${carbs} g KH`,
    per: `je ${perWord} (geschätzt)`,
    spoken:
      `Geschätzte Nährwerte je ${perWord}: etwa ${kcal} Kilokalorien, ` +
      `${protein} Gramm Eiweiß, ${fat} Gramm Fett, ${carbs} Gramm Kohlenhydrate` +
      (n.stale ? ", veraltet" : ""),
    stale: n.stale === true,
    items,
  };
}

/** Kompakte Zeile fürs PDF: „≈ 420 kcal · … je Portion (geschätzt, veraltet)“ */
export function nutritionLine(
  recipe: Pick<Recipe, "nutrition"> | null | undefined,
): string {
  const s = nutritionSummary(recipe);
  if (!s) return "";
  const per = s.stale ? s.per.replace(")", ", veraltet)") : s.per;
  return `${s.values} ${per}`;
}
