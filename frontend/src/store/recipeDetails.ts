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
import { readRecipeDetailEntry, writeRecipeDetail } from "@/js/offlineCache";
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
  // Ohne Revision genügt eine vollständige Zeile (Duplizieren, Export)
  if (!recipe.listOnly && recipe.ingredients?.length) return recipe;
  const entry = await loadCompleteEntry(recipe);
  // Duplizieren und Export warten auf den Server, wie vor W.87
  if (entry?.refresh) return (await entry.refresh)?.recipe ?? entry.recipe;
  return entry?.recipe ?? null;
}

/** Vollständige Fassung samt Revision (12.4); `null` wie `loadCompleteRecipe`. */
export interface CompleteEntry {
  recipe: Recipe;
  /** Revision genau dieser Fassung; `null`: unbekannt (O17) */
  revision: string | null;
  /**
   * Nur bei einer Fassung aus dem Detail-Cache, deren Aktualität offen ist
   * (W.87): Abruf von der API im Hintergrund. Liefert die Serverfassung, wenn
   * sie eine andere Revision trägt, sonst (gleich, Fehler) `null`.
   */
  refresh?: Promise<CompleteEntry | null>;
}

/**
 * Wie `loadCompleteRecipe`, dazu die Revision der gelieferten Fassung (Basis
 * des Editors, 12.4): von der API aus der Antwort, aus dem Detail-Cache aus
 * der Hülle (Altformat: `null`). Direkt zurück kommt eine vollständige
 * Zeile nur, wenn sie vorgemerkt ist (`pending`, keine Serverfassung) oder
 * ihre Revision kennt (`listRevision`, nach dem Speichern in der Liste).
 * Eine vollständige Zeile ohne Revision (aus dem Cache, nach einem 409 der
 * Bildübernahme) lädt wie eine Listenzeile über API bzw. Detail-Cache;
 * sonst hätte der Editor keine Basis und fragte ohne fremde Änderung
 * (Nacharbeit 1).
 *
 * Detail-Cache zuerst (W.87), sofern er vollständig ist und eine Revision
 * trägt (Altformat nie):
 * - gleiche Revision wie die Listenzeile → Cache ohne Netzabruf. Eine
 *   `listRevision` gibt es nur aus Serverantworten dieser Sitzung (die
 *   Cache-Pfade der Liste leeren `listRevisions`).
 * - Zeile ohne Revision (Liste aus dem Cache, Start offline) und online →
 *   Cache sofort, dazu `refresh` (API im Hintergrund).
 * - abweichende Revision → API wie bisher, Cache nur als Rückfall.
 */
export async function loadCompleteEntry(
  recipe: Recipe,
  {
    listRevision,
    pending = false,
  }: { listRevision?: string; pending?: boolean } = {},
): Promise<CompleteEntry | null> {
  const complete = !recipe.listOnly && !!recipe.ingredients?.length;
  if (complete && (pending || listRevision)) {
    return { recipe, revision: listRevision ?? null };
  }
  const cached = await readCachedEntry(recipe);
  if (cached?.revision && cached.revision === listRevision) return cached;
  if (navigator.onLine && (await isAuthenticated())) {
    if (cached?.revision && !listRevision) {
      return { ...cached, refresh: refreshEntry(recipe, cached.revision) };
    }
    try {
      return await loadDetailEntryFromApi(recipe.recipe_uuid);
    } catch {
      // API nicht erreichbar: Detail-Cache
    }
  }
  if (cached) return cached;
  // Vorgemerkt bzw. neu ohne Zutaten: ist bereits vollständig
  return recipe.listOnly ? null : { recipe, revision: listRevision ?? null };
}

/** Detail-Cache als vollständige Fassung, sonst `null`. */
async function readCachedEntry(recipe: Recipe): Promise<CompleteEntry | null> {
  const cached = await readRecipeDetailEntry(recipe.recipe_uuid);
  // Ein leerer Cache-Eintrag kann eine früher gespeicherte Listenzeile
  // sein (Tag-Fehler vor W.37): nicht als vollständig nehmen
  if (!cached || (recipe.listOnly && looksLikeListRow(cached.recipe))) {
    return null;
  }
  return {
    recipe: withoutListOnly(cached.recipe),
    revision: cached.revision ?? null,
  };
}

/** Serverfassung, wenn sie von `revision` abweicht; sonst und bei Fehlern `null`. */
async function refreshEntry(
  recipe: Recipe,
  revision: string,
): Promise<CompleteEntry | null> {
  try {
    const fresh = await loadDetailEntryFromApi(recipe.recipe_uuid);
    return fresh.revision === revision ? null : fresh;
  } catch {
    return null;
  }
}

async function loadDetailEntryFromApi(id: string): Promise<CompleteEntry> {
  const detail = await recipeApi.get(id);
  const recipe = detailToRecipe(detail);
  void writeRecipeDetail(recipe, detail.revision);
  return { recipe, revision: detail.revision };
}

/** Detail von der API holen und samt Revision in den Detail-Cache schreiben. */
export async function loadRecipeDetailFromApi(id: string): Promise<Recipe> {
  return (await loadDetailEntryFromApi(id)).recipe;
}

/**
 * Details der Liste für offline holen (best effort, 5 parallel).
 * `revisions`: Rezept-ID → Revision der Listenzeile aus der API (nie über
 * das `Recipe`, O16). Übersprungen, wenn der Detail-Eintrag dieselbe
 * Revision trägt; fehlt sie (Eintrag vor 12.3 oder lokal geschrieben) oder
 * weicht sie ab, wird geholt.
 */
export async function prefetchRecipeDetails(
  revisions: ReadonlyMap<string, string>,
): Promise<void> {
  const ids = [...revisions.keys()];
  let current = 0;
  let fetched = 0;
  const batchSize = 5;
  for (let i = 0; i < ids.length; i += batchSize) {
    const batch = ids.slice(i, i + batchSize);
    await Promise.allSettled(
      batch.map(async (uuid) => {
        try {
          const cached = await readRecipeDetailEntry(uuid);
          const revision = revisions.get(uuid);
          if (revision && cached?.revision === revision) {
            current++;
            return;
          }
          const detail = await recipeApi.get(uuid);
          await writeRecipeDetail(detailToRecipe(detail), detail.revision);
          fetched++;
        } catch {
          // Best effort: beim nächsten Listenabruf erneut
        }
      }),
    );
  }
  console.warn(
    `Prefetch: ${fetched} recipe details fetched, ${current} current, ${ids.length} total`,
  );
}
