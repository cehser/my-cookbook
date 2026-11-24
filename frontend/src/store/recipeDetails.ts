/**
 * Vollständige Rezepte (Detail) laden: von der API, aus dem Detail-Cache
 * (`recipe:<uuid>` in `js/offlineCache.ts`) und als Prefetch für offline.
 *
 * Die Liste kennt nur Listenzeilen (`listOnly`, ohne Zutaten und Schritte);
 * wer die vollständige Fassung braucht, holt sie hier. Der Store hat dafür
 * dünne Aktionen (`loadCompleteRecipe`, `loadRecipeDetailFromApi`,
 * `prefetchRecipeDetails`).
 */

import { recipeApi } from "@/api/recipes";
import { isAuthenticated } from "@/auth/session";
import {
  detailToRecipe,
  looksLikeListRow,
  withoutListOnly,
} from "@/js/recipeMapping";
import { readRecipeDetail, writeRecipeDetail } from "@/js/offlineCache";
import type { Recipe } from "@/types/recipe";

/**
 * Vollständige Fassung zum Bearbeiten, Duplizieren oder Exportieren:
 * Listenzeile (`listOnly`, ohne Zutaten) → Detail von der API, sonst aus
 * dem Detail-Cache. `null`, wenn eine Listenzeile nicht vervollständigt
 * werden kann; nie die Listenzeile selbst.
 */
export async function loadCompleteRecipe(
  recipe: Recipe,
): Promise<Recipe | null> {
  if (!recipe.listOnly && recipe.ingredients?.length) return recipe;
  if (navigator.onLine && (await isAuthenticated())) {
    try {
      return await loadRecipeDetailFromApi(recipe.recipe_uuid);
    } catch {
      // API nicht erreichbar: Detail-Cache
    }
  }
  const cached = await readRecipeDetail(recipe.recipe_uuid);
  // Ein leerer Cache-Eintrag kann eine früher gespeicherte Listenzeile
  // sein (Tag-Fehler vor W.37): nicht als vollständig nehmen
  if (cached && !(recipe.listOnly && looksLikeListRow(cached))) {
    return withoutListOnly(cached);
  }
  // Vorgemerkt bzw. neu ohne Zutaten: ist bereits vollständig
  return recipe.listOnly ? null : recipe;
}

/** Detail von der API holen und in den Detail-Cache schreiben. */
export async function loadRecipeDetailFromApi(id: string): Promise<Recipe> {
  const recipe = detailToRecipe(await recipeApi.get(id));
  void writeRecipeDetail(recipe);
  return recipe;
}

/**
 * Details der Liste für offline holen (best effort, 5 parallel); übersprungen,
 * wenn der Cache denselben Stand (`lastUpdated`) mit Zutatmengen hat.
 */
export async function prefetchRecipeDetails(recipes: Recipe[]): Promise<void> {
  let fetched = 0;
  const batchSize = 5;
  for (let i = 0; i < recipes.length; i += batchSize) {
    const batch = recipes.slice(i, i + batchSize);
    await Promise.allSettled(
      batch.map(async (r) => {
        try {
          const cached = await readRecipeDetail(r.recipe_uuid);
          const isComplete = cached?.ingredients?.some(
            (i) => i.amounts?.length > 0,
          );
          if (cached && cached.lastUpdated === r.lastUpdated && isComplete) {
            fetched++;
            return;
          }
          const full = detailToRecipe(await recipeApi.get(r.recipe_uuid));
          await writeRecipeDetail(full);
          fetched++;
        } catch {
          // Best-effort — skip on error
        }
      }),
    );
  }
  console.warn(
    `Prefetched ${fetched}/${recipes.length} recipe details for offline use`,
  );
}
