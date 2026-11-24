import type { Nutrition, Recipe } from "@/types/recipe";

/**
 * Formatierung der Nährwerte (13.2) für Ansicht und PDF. Werte je Portion,
 * wie das Backend sie nachgerechnet hat; der Portionsrechner ändert sie
 * nicht. Bezug nach `nutritionPer`: Einheit von „Ergibt“ bei der Schätzung
 * („je Stück“), ohne oder unklare Einheit „je Portion“, ohne Portionen
 * „je Rezept“. Gerundet: kcal auf 10, Gramm auf 1.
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
  /** „je Portion (geschätzt)“, „je Stück (geschätzt)“, „je Rezept (geschätzt)“ */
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

/**
 * Einheiten von „Ergibt“, nach denen „je …“ grammatisch passt (Singular).
 * Schlüssel klein, Singular und Plural. Alles andere (auch Mengen wie „l“,
 * „kg“, „Liter“: „je Liter“ wäre nur bei 1 l Ergibt richtig gemeint) →
 * „je Portion“ (PO 2026-11-24).
 */
const PER_UNIT: Record<string, string> = Object.fromEntries(
  [
    ["Portion", "Portionen"],
    ["Stück", "Stück", "Stücke"],
    ["Person", "Personen"],
    ["Blech", "Bleche"],
    ["Glas", "Gläser"],
    ["Form", "Formen"],
    ["Kuchen"],
    ["Torte", "Torten"],
    ["Brot", "Brote"],
    ["Laib", "Laibe"],
    ["Pizza", "Pizzen", "Pizzas"],
    ["Scheibe", "Scheiben"],
    ["Muffin", "Muffins"],
    ["Keks", "Kekse"],
    ["Plätzchen"],
    ["Brötchen"],
    ["Waffel", "Waffeln"],
    ["Pfannkuchen"],
    ["Flasche", "Flaschen"],
    ["Becher"],
    ["Schale", "Schalen"],
    ["Tasse", "Tassen"],
    ["Riegel"],
    ["Kugel", "Kugeln"],
  ].flatMap(([singular, ...forms]) =>
    [singular, ...forms].map((f) => [f.toLowerCase(), singular]),
  ),
);

/** „Portion“, „Stück“ … für „je …“; ohne Portionen „Rezept“ */
export function nutritionPer(n: Pick<Nutrition, "portions" | "unit">): string {
  if (!n.portions) return "Rezept";
  return PER_UNIT[(n.unit ?? "").trim().toLowerCase()] ?? "Portion";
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
  const perWord = nutritionPer(n);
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
      // „veraltet“ liest der Hinweis daneben vor, hier nicht noch einmal
      `${protein} Gramm Eiweiß, ${fat} Gramm Fett, ${carbs} Gramm Kohlenhydrate`,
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
