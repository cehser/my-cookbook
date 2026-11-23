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

export interface RecipePictures {
  [recipe_uuid: string]: File[]; // ✅ Use File[] instead of (Blob | File)[]
}

export interface RecipeImages {
  [recipe_uuid: string]: File[];
}
