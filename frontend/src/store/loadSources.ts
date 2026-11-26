/**
 * Ladepfad des Stores (aus `recipeStore.ts` gelöst, W.77): vorläufige
 * Cache-Daten (`showCachedData`), Settings, Rezeptliste aus API bzw. Cache,
 * localStorage oder Beispiel, und die **Ladekette** `withLocalState`, die
 * jede geladene Liste mit dem lokalen Stand zusammensetzt. Ablauf und
 * Single-Flight (`loadAll`, `loadAllOnce`) bleiben im Store.
 *
 * Host ist der Store selbst (`LoadHost`, strukturell): Der Ladepfad setzt
 * viele Zustandsfelder; Vormerk-IDs, Überlagerung und Detail-Prefetch laufen
 * über seine Aktionen.
 */

import { api, isClientError } from "@/api/client";
import { recipeApi } from "@/api/recipes";
import { deepCopyJSON } from "@/js/deepCopy";
import {
  readFavorites,
  readRecipes,
  readSettings,
  writeRecipes,
  writeSettings,
} from "@/js/offlineCache";
import { listItemToRecipe } from "@/js/recipeMapping";
import { loadSample, loadYamlCookbook } from "@/js/recipes";
import { keepListRevisions, type RevisionHost } from "@/store/listRevisions";
import { markListRows, mergeFetched, startListFetch } from "@/store/listSync";
import { listPending, readPending } from "@/store/pendingCreates";
import { heldDeletions } from "@/store/pendingDeletes";
import {
  withPendingFavorites,
  type PendingFavorite,
} from "@/store/pendingFavorites";
import type { PendingUpdate } from "@/store/pendingUpdates";
import type { DataSource } from "@/store/recipeStore";
import { withoutHeld } from "@/store/scheduledDeletes";
import type { Recipe } from "@/types/recipe";
import type { Settings } from "@/types/settings";

// Bis die Rolle feststeht: keine Bearbeiten-Elemente (sicherer Vorgabewert)
export const DEFAULT_SETTINGS: Settings = {
  role: "readonly",
};

type PendingRows = readonly { recipe: Recipe; rejected?: number }[];

/** Zustand und Aktionen des Stores, die der Ladepfad braucht. */
export interface LoadHost {
  settings: Settings;
  roleKnown: boolean;
  recipes: Recipe[];
  listRevisions: Record<string, string>;
  favorites: string[];
  dataSource: DataSource;
  withPendingIds(recipes: Recipe[], pending: PendingRows): Recipe[];
  withUpdates(
    recipes: Recipe[],
    entries: readonly PendingUpdate[],
    held?: ReadonlySet<string>,
  ): Recipe[];
  ownUpdates(): Promise<PendingUpdate[]>;
  ownPendingFavorites(): Promise<PendingFavorite[]>;
  loadRecipesFromApi(): Promise<void>;
  prefetchRecipeDetails(revisions: ReadonlyMap<string, string>): Promise<void>;
  revisionHost(): RevisionHost;
}

/** IDs der letzten Rezeptliste aus der API (Aufräumen, 12.6 Nacharbeit 1). */
let apiListIds: ReadonlySet<string> = new Set();

/** Stand `id` in der letzten Rezeptliste aus der API? */
export const inApiList = (id: string): boolean => apiListIds.has(id);

/**
 * Ladekette: geladene Liste mit dem lokalen Stand zusammensetzen, synchron
 * (der API-Pfad ruft sie nach dem letzten `await`). Reihenfolge: vorgemerkte
 * Anlagen samt Vormerk-IDs (nur mit `pending`; die Cache-Vorschau lässt sie
 * aus), offene Änderungen samt Markierungen, zuletzt ohne die zum Löschen
 * vorgemerkten (`held`).
 */
export function withLocalState(
  host: LoadHost,
  recipes: Recipe[],
  {
    pending,
    updates,
    held,
  }: {
    pending?: PendingRows;
    updates: readonly PendingUpdate[];
    held: ReadonlySet<string>;
  },
): Recipe[] {
  const listed = pending ? host.withPendingIds(recipes, pending) : recipes;
  return withoutHeld(host.withUpdates(listed, updates), held);
}

/** Zeigt vorhandene Cache-Daten als vorläufigen Stand. */
export async function showCachedData(host: LoadHost): Promise<void> {
  const [
    settings,
    recipes,
    favorites,
    pending,
    held,
    pendingFavorites,
    updates,
  ] = await Promise.all([
    readSettings(),
    readRecipes(),
    readFavorites(),
    listPending(),
    heldDeletions(),
    host.ownPendingFavorites(),
    host.ownUpdates(),
  ]);
  if (!settings && !recipes && !favorites) return;
  // Nur übernehmen, solange nichts Verbindliches geladen ist
  if (host.dataSource !== "none") return;
  if (settings) {
    host.settings = settings;
    host.roleKnown = true;
  }
  if (recipes) {
    host.listRevisions = {};
    host.recipes = withLocalState(host, markListRows(recipes, pending), {
      updates,
      held,
    });
  }
  if (favorites) {
    host.favorites = withPendingFavorites(favorites, pendingFavorites);
  }
  host.dataSource = "cache";
}

/** Settings aus API bzw. Cache. */
export async function loadSettings(
  host: LoadHost,
  useApi: boolean,
): Promise<DataSource> {
  if (useApi) {
    try {
      // Nur die Rolle übernehmen; Altfelder der Antwort nicht cachen
      const { role } = await api.get<Settings>("/me/settings");
      const settings: Settings = { role };
      host.settings = settings;
      host.roleKnown = true;
      void writeSettings(settings);
      return "api";
    } catch (e) {
      if (isClientError(e)) {
        // verbindliche Ablehnung: Standardwerte statt Cache
        // (Vorgabewert, die Rolle selbst ist damit nicht bekannt)
        host.settings = { ...DEFAULT_SETTINGS };
        host.roleKnown = false;
        return "api";
      }
      console.warn("Failed to load settings from API, falling back to IDB", e);
    }
  }
  const val = await readSettings();
  if (!val) return "none";
  host.settings = val;
  host.roleKnown = true;
  return "cache";
}

/** Rezeptliste aus API, sonst Cache, localStorage oder Beispiel. */
export async function loadRecipes(
  host: LoadHost,
  useApi: boolean,
): Promise<DataSource> {
  if (useApi) {
    try {
      await host.loadRecipesFromApi();
      return "api";
    } catch (e) {
      if (isClientError(e)) {
        // z. B. 403 für `pending`: verbindlich keine Rezepte, kein Cache
        host.recipes = [];
        host.listRevisions = {};
        return "api";
      }
      console.warn("API load failed, falling back to IDB", e);
    }
  }

  console.warn("Read recipes from idb");
  // Zeilen ohne Serverantwort: keine Revision (Tag-PUT ohne Basis)
  host.listRevisions = {};
  const val = await readRecipes();
  if (val) {
    const pending = await listPending();
    const updates = await host.ownUpdates();
    const held = await heldDeletions();
    host.recipes = withLocalState(host, markListRows(val, pending), {
      pending,
      updates,
      held,
    });
    return "cache";
  }
  console.warn("Fallback to localstorage");
  let recipes: Recipe[];
  let source: DataSource;
  const recipesStr = localStorage.getItem("recipes");

  if (recipesStr) {
    recipes = loadYamlCookbook(recipesStr);
    localStorage.removeItem("recipes");
    source = "cache";
  } else {
    // Das Beispielrezept sind keine gelesenen Daten
    console.warn("Fallback to sample");
    recipes = [loadSample()];
    source = "none";
  }

  recipes = host.withPendingIds(recipes, await listPending());
  recipes = withoutHeld(recipes, await heldDeletions());
  void writeRecipes(recipes);
  host.recipes = recipes;
  return source;
}

/** Rezeptliste aus der API samt lokalem Stand; veraltete Antworten verfallen. */
export async function loadRecipesFromApi(host: LoadHost): Promise<void> {
  const seq = startListFetch();
  const items = await recipeApi.listAll();
  const { pending, deleted } = await readPending();
  // Offene Änderungen (12.6) überlagern die Zeilen des Servers
  const updates = await host.ownUpdates();
  // Zum Löschen vorgemerkte (Rückgängig, ausstehend) nicht wieder zeigen;
  // zuletzt gelesen, danach läuft alles ohne `await` bis zur Zuweisung
  const held = await heldDeletions();
  // Gelöschte Vorgemerkte, deren `DELETE` aussteht, nicht wieder zeigen
  const listed = items.filter((item) => !deleted.has(item.id));
  const fromApi = listed.map(listItemToRecipe);
  const merged = mergeFetched(seq, fromApi);
  if (!merged) return;
  apiListIds = new Set(listed.map((item) => item.id));
  // Vorgemerkte (noch nicht übertragene) Rezepte bleiben sichtbar.
  host.recipes = withLocalState(host, merged, { pending, updates, held });
  void writeRecipes(deepCopyJSON(host.recipes));
  // Revision direkt aus der API-Liste, nie über das `Recipe` (O16)
  const revisions = new Map(listed.map((item) => [item.id, item.revision]));
  // Während des Abrufs angelegte Zeilen behalten ihre (`insertCreated`)
  keepListRevisions(host.revisionHost(), revisions);
  void host.prefetchRecipeDetails(revisions);
}
