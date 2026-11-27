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
   * Nur bei einer Fassung aus dem Detail-Cache bzw. einer vollständigen
   * Zeile, online (W.87, Nacharbeit 1): Abruf von der API im Hintergrund,
   * erst nach geklärter Sitzung (ohne Sitzung kein Abruf). Liefert die
   * Serverfassung, wenn sie eine andere Revision trägt, sonst (gleich,
   * Fehler, ohne Sitzung) `null`.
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
 * trägt (Altformat nie): Bei gleicher Revision wie die Listenzeile oder
 * ohne Listen-Revision (Liste aus dem Cache) kommt er sofort, ohne auf Netz
 * oder Sitzung zu warten; online frischt `refresh` im Hintergrund auf
 * (PO 2026-11-27: Die Listen-Revision ist nur so frisch wie der letzte
 * Listenabruf, eine wochenlang fortgesetzte PWA ruft die Liste nicht neu
 * ab). `listRevisions` gehört immer zum Inhalt der Zeile (Serverantworten,
 * nach „Meine verwerfen“ auch Detail-Cache bzw. Basis des Eintrags), kann
 * also veraltet sein, nie aber zu einem anderen Inhalt gehören. Weicht sie
 * ab, ist der Cache sicher veraltet: API wie bisher, Cache nur als Rückfall.
 * Vollständige Zeilen mit Revision bekommen online ebenso `refresh`.
 */
export async function loadCompleteEntry(
  recipe: Recipe,
  {
    listRevision,
    pending = false,
  }: { listRevision?: string; pending?: boolean } = {},
): Promise<CompleteEntry | null> {
  const complete = !recipe.listOnly && !!recipe.ingredients?.length;
  if (complete && pending) return { recipe, revision: listRevision ?? null };
  if (complete && listRevision) {
    return withRefresh({ recipe, revision: listRevision }, recipe);
  }
  const cached = await readCachedEntry(recipe);
  if (cached?.revision && (!listRevision || cached.revision === listRevision)) {
    return withRefresh(cached, recipe);
  }
  if (navigator.onLine && (await isAuthenticated())) {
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

/** Online: `refresh` im Hintergrund anhängen (siehe `CompleteEntry`). */
function withRefresh(entry: CompleteEntry, recipe: Recipe): CompleteEntry {
  if (!navigator.onLine || !entry.revision) return entry;
  return { ...entry, refresh: refreshEntry(recipe, entry.revision) };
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

/**
 * Serverfassung, wenn sie von `revision` abweicht; ohne Sitzung, bei
 * gleicher Revision und bei Fehlern `null`.
 */
async function refreshEntry(
  recipe: Recipe,
  revision: string,
): Promise<CompleteEntry | null> {
  try {
    if (!(await isAuthenticated())) return null;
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
