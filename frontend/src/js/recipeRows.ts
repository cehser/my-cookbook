/**
 * Leere Zeilen im Editor (Konzept Editor 4.2): Vor dem Speichern fallen
 * komplett leere Zutaten (Menge, Einheit, Name) und leere Schritte weg, dazu
 * leere Notiz- und Verarbeitungseinträge (E-15). Das geschieht am Rezept im
 * Editor, nicht erst im Payload, damit `isDirty` nach dem Speichern stimmt.
 */
import { textList } from "@/js/textList";
import type { Ingredient, Recipe, Step } from "@/types/recipe";

type Rows = Pick<Recipe, "ingredients" | "steps">;

const blank = (s: unknown) => typeof s !== "string" || !s.trim();
// Altbestand: einzelner Text statt Liste zählt ebenso
const hasText = (list: unknown) => !textList(list).every(blank);

/** Weder Menge noch Einheit noch Name, keine Notiz, keine Verarbeitung */
export function isEmptyIngredient(ing: Ingredient): boolean {
  return (
    blank(ing.name) &&
    (ing.amounts ?? []).every((a) => a.amount === null && blank(a.unit)) &&
    !hasText(ing.notes) &&
    !hasText(ing.processing) &&
    !ing.substitutions?.length
  );
}

/** Kein Text und keine Notiz */
export function isEmptyStep(step: Step): boolean {
  return blank(step.step) && !hasText(step.notes);
}

/** Mindestens eine Zeile (wie `_has_content` im Backend, W.40) */
export function hasRows(recipe: Rows): boolean {
  return recipe.ingredients.length > 0 || recipe.steps.length > 0;
}

/** Bleibt nach `dropEmptyRows` mindestens eine Zeile? */
export function keepsRows(recipe: Rows): boolean {
  return (
    recipe.ingredients.some((i) => !isEmptyIngredient(i)) ||
    recipe.steps.some((s) => !isEmptyStep(s))
  );
}

// Nur Strings mit Text; andere Werte (Altbestand) bleiben unangetastet
const dropBlank = (list: unknown[]) =>
  list.filter((s) => typeof s !== "string" || !!s.trim());

/**
 * Leere Zeilen und leere Notiz-/Verarbeitungseinträge entfernen, an Ort und
 * Stelle: Die übrigen Einträge behalten ihre Identität (Zeilen, Fokus).
 */
export function dropEmptyRows(recipe: Rows): void {
  const ingredients = recipe.ingredients.filter((i) => !isEmptyIngredient(i));
  if (ingredients.length !== recipe.ingredients.length) {
    recipe.ingredients = ingredients;
  }
  const steps = recipe.steps.filter((s) => !isEmptyStep(s));
  if (steps.length !== recipe.steps.length) recipe.steps = steps;

  for (const item of [...recipe.ingredients, ...recipe.steps]) {
    if (Array.isArray(item.notes) && item.notes.some(blank)) {
      item.notes = dropBlank(item.notes) as string[];
    }
  }
  for (const ing of recipe.ingredients) {
    if (Array.isArray(ing.processing) && ing.processing.some(blank)) {
      ing.processing = dropBlank(ing.processing) as string[];
    }
  }
}

export const EMPTY_RECIPE_TEXT =
  "Ein Rezept braucht mindestens eine Zutat oder einen Schritt. Zum Entfernen das Rezept löschen.";

/** Neues Rezept ohne Inhalt (7.1): wird erst mit Zutat oder Schritt angelegt. */
export const NEW_RECIPE_EMPTY_TEXT =
  "Ein Rezept braucht mindestens eine Zutat oder einen Schritt.";

/** Ohne Titel lehnte das Backend ab (`min_length=1`). */
export const TITLE_MISSING_TEXT = "Bitte einen Titel eingeben.";

/**
 * Grund, nicht zu speichern, sonst `null`: ohne Titel (422); neues Rezept
 * ohne Zutat und Schritt (7.1); bliebe nach `dropEmptyRows` nichts übrig, wo
 * der gespeicherte Stand Zeilen hatte (W.40, „schon leer darf leer bleiben“).
 */
export function saveBlockedText(
  recipe: Recipe,
  saved: Recipe | null,
  isNew: boolean,
): string | null {
  if (!recipe.recipe_name?.trim()) return TITLE_MISSING_TEXT;
  if (keepsRows(recipe)) return null;
  if (isNew) return NEW_RECIPE_EMPTY_TEXT;
  return saved && hasRows(saved) ? EMPTY_RECIPE_TEXT : null;
}
