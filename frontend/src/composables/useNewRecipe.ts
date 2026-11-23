/**
 * Modus „neu“ im Editor (7.1, Konzept Editor 6.1 b): Ein neues Rezept
 * entsteht erst beim ersten Speichern. FAB, KI-Import und Duplizieren öffnen
 * den Editor mit einer frischen UUID unter `/edit/<uuid>?neu=1`; das Rezept
 * gibt es auf dem Server nicht, der Editor lädt nichts und meldet nicht
 * „nicht ladbar“.
 *
 * Vorlage: KI-Import und Duplizieren übergeben ihr Rezept vor der Navigation
 * per `stageNewRecipe` (im Speicher des Tabs). Der Editor nimmt beim Öffnen
 * zuerst einen Entwurf (Home „Entwürfe“), sonst die Vorlage, sonst ein leeres
 * Rezept (FAB, Neuladen vor dem ersten Sichern).
 *
 * Schutz für vorhandene Rezepte: Steht die ID in der Rezeptliste, gilt das
 * Kennzeichen nicht; der Editor lädt sie wie jedes Rezept. Ohne Kennzeichen
 * bleibt eine unbekannte ID „nicht ladbar“ wie bisher.
 */

import { ref, type Ref } from "vue";
import { editUrl } from "@/js/slug";
import { generateUUID } from "@/js/uuid";
import { normalizeForEditor } from "@/js/recipeSections";
import { deepCopyJSON } from "@/js/deepCopy";
import type { Recipe } from "@/types/recipe";

/** Query-Parameter des Modus „neu“. */
export const NEW_QUERY = "neu";

interface StagedRecipe {
  recipe: Recipe;
  sources: Blob[];
  /**
   * Schon die Vorlage ist eine Änderung (KI-Import: Ergebnis einer
   * Erkennung): Verlassen fragt, der Entwurf wird gesichert. Sonst (FAB,
   * Duplikat) gilt die Vorlage als Ausgangsstand, nur Öffnen verlässt still.
   */
  changed: boolean;
}

const staged = new Map<string, StagedRecipe>();

/** URL des Editors im Modus „neu“. */
export function newRecipeUrl(uuid: string, name = ""): string {
  return `${editUrl(uuid, name)}?${NEW_QUERY}=1`;
}

/** Leeres neues Rezept: Titel leer, je eine leere Zutat- und Schrittzeile. */
export function blankRecipe(uuid: string = generateUUID()): Recipe {
  return {
    recipe_uuid: uuid,
    recipe_name: "",
    lastUpdated: new Date().toISOString(),
    sections: [{ section: "" }],
    ingredients: [
      { name: "", amounts: [{ amount: null, unit: "" }], section: "" },
    ],
    steps: [{ step: "", section: "" }],
    yields: [{ unit: "Portionen", value: 4 }],
    recalc_exp: 1,
  };
}

/**
 * Rezept für den Editor im Modus „neu“ bereitlegen; liefert die URL. Die
 * Vorlage gilt nur für das nächste Öffnen in diesem Tab.
 */
export function stageNewRecipe(
  recipe: Recipe,
  {
    sources = [],
    changed = false,
  }: { sources?: Blob[]; changed?: boolean } = {},
): string {
  const copy = deepCopyJSON(recipe);
  copy.recipe_uuid ||= generateUUID();
  staged.set(copy.recipe_uuid, {
    recipe: copy,
    sources: [...sources],
    changed,
  });
  return newRecipeUrl(copy.recipe_uuid, copy.recipe_name);
}

/** Nur Tests: bereitgelegte Vorlagen verwerfen. */
export function resetStagedRecipes() {
  staged.clear();
}

export interface NewRecipeMode {
  /** Editor zeigt ein noch nie gespeichertes Rezept */
  isNew: Ref<boolean>;
  /** Vorlagenseiten des KI-Imports aus der bereitgelegten Vorlage */
  initialSources: Blob[];
  /**
   * Ausgangsstand für „geändert“ (normalisiert): die Vorlage bzw. bei
   * `changed` ein leeres Rezept. `null` außerhalb des Modus.
   */
  baseline: () => Recipe | null;
}

/**
 * Prüft das Kennzeichen und setzt im Modus „neu“ das Rezept des Editors
 * (`current`, `isLoaded`). Den Entwurf stellt `Edit.vue` danach wie gewohnt
 * über `useDraft` her.
 */
export function useNewRecipe({
  id,
  flagged,
  known,
  current,
  isLoaded,
}: {
  id: string;
  /** Route trägt das Kennzeichen */
  flagged: boolean;
  /** ID steht in der Rezeptliste */
  known: boolean;
  current: Ref<Recipe | null>;
  isLoaded: Ref<boolean>;
}): NewRecipeMode {
  const isNew = ref(flagged && !known);
  let initialSources: Blob[] = [];
  let base: Recipe | null = null;
  if (isNew.value) {
    const seed = staged.get(id);
    staged.delete(id);
    const recipe = seed ? seed.recipe : blankRecipe(id);
    recipe.recipe_uuid = id;
    initialSources = seed?.sources ?? [];
    base = seed?.changed ? blankRecipe(id) : deepCopyJSON(recipe);
    base.lastUpdated = recipe.lastUpdated;
    normalizeForEditor(base);
    current.value = recipe;
    isLoaded.value = true;
  }
  return {
    isNew,
    initialSources,
    baseline: () => (base ? deepCopyJSON(base) : null),
  };
}
