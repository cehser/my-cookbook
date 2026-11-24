export interface Amount {
  amount: number | null;
  unit: string;
}

export interface Ingredient {
  name: string;
  amounts: Amount[];
  section: string;
  notes?: string[];
  processing?: string[];
  substitutions?: unknown[];
}

export interface Step {
  step: string;
  haccp?: Record<string, string>;
  notes?: string[];
  section: string;
}

export interface Section {
  section: string;
}

export interface Yield {
  unit: string;
  value: number;
}

/** Nährwerte (13.2): kcal und Gramm */
export interface NutritionValues {
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
}

/** Annahme der KI zu einer Zutat (ganze Rezeptmenge) */
export interface NutritionItem extends NutritionValues {
  ingredient: string;
  grams: number;
}

/**
 * KI-Schätzung der Nährwerte (13.2), vom Backend nachgerechnet und
 * gespeichert. `basis` und `stale` setzt nur das Backend; ein PUT übernimmt
 * das Feld nicht aus dem Body (nur `null` entfernt es). Im geteilten Link
 * fehlen `basis` und `model`.
 */
export interface Nutrition {
  per_portion: NutritionValues;
  /** Portionen bei der Schätzung, `null`: Werte für das ganze Rezept */
  portions: number | null;
  /** Einheit der Portionen bei der Schätzung („Stück“), `null`: ohne */
  unit?: string | null;
  items: NutritionItem[];
  basis?: string;
  model?: string;
  estimated_at: string;
  /** Zutaten, Portionen oder deren Einheit seit der Schätzung geändert */
  stale: boolean;
}

export interface Recipe {
  recipe_uuid: string;
  recipe_name: string;
  author?: string;
  source_url?: string | null;
  source_book?: string | null;
  /** Zeiten in Minuten (U.20); Text alter Stände rechnet `js/recipeTime.ts` um */
  prep_time?: number | null;
  cook_time?: number | null;
  total_time?: number | null;
  bake_time?: number | null;
  servings?: string;
  difficulty?: "easy" | "medium" | "hard";
  notes?: string;
  yields?: Yield[];
  subtitle?: string;
  ingredients: Ingredient[];
  steps: Step[];
  imageurl?: string | null;
  recalc_exp?: number;
  /** KI-Schätzung (13.2), nur Anzeige; der Editor zeigt sie nicht */
  nutrition?: Nutrition;
  sections: Section[];
  lastUpdated: string;
  first_image_id?: string;
  tags?: string[];
  /** `sub` des Erstellers laut Backend (keine Rezeptdaten, nicht im Payload) */
  created_by?: string;
  /**
   * Nur Listenzeile (ohne Zutaten, Schritte, Notizen): Speichern und
   * Anlegen lehnt der Store ab. Nur im Speicher, nie in IndexedDB oder im
   * Payload (`recipeMapping.ts`).
   */
  listOnly?: true;
}
