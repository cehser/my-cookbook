/**
 * Rezept anlegen (`recipeStore.appendRecipe`, aus dem Store gelöst, W.77):
 * mit gültiger Sitzung per `createWithClientId`, bei Ausfall vorgemerkt
 * (`addPending`), danach direkt in die Liste (kein Neuladen). Dazu
 * `insertCreated` (vom Backend angelegtes Rezept übernehmen, auch aus der
 * Übertragung) und `keepCreateConflict` (12.5).
 *
 * Host ist der Store selbst (`AppendHost`, strukturell); `insertCreated`,
 * `keepCreateConflict` und `refreshUpdates` laufen über seine Aktionen.
 */

import { ApiError } from "@/api/client";
import type { RecipeDetail } from "@/api/recipes";
import { ensureAuth, loginFollows } from "@/auth/session";
import { deepCopyJSON } from "@/js/deepCopy";
import { writeRecipeDetail } from "@/js/offlineCache";
import { detailToRecipe, IncompleteRecipeError } from "@/js/recipeMapping";
import { createWithClientId } from "@/store/createWithClientId";
import { noteCreated } from "@/store/listSync";
import { addPending } from "@/store/pendingCreates";
import { noteCreateConflict } from "@/store/pendingUpdates";
import type { Recipe } from "@/types/recipe";

/**
 * Ergebnis von `appendRecipe`:
 * - `created`: vom Backend angelegt (`detail.id` ist die Backend-ID); mit
 *   `updateError`: angelegt, aber die letzte Änderung abgelehnt
 * - `local`: auf diesem Gerät vorgemerkt (offline, Timeout, 5xx); wird beim
 *   nächsten Laden mit gültiger Sitzung übertragen (`store/createTransfer.ts`)
 * - `failed`: vom Backend abgelehnt (4xx, z. B. fehlende Rolle, 422),
 *   Sitzung abgelaufen (401, Login folgt), ohne angemeldeten Nutzer
 *   (`NotSignedInError`), Vormerkung nicht speicherbar
 *   (`LocalSaveError`) oder nur eine Listenzeile (`IncompleteRecipeError`);
 *   nicht gespeichert
 */
export type AppendResult =
  | { status: "created"; detail: RecipeDetail; updateError?: unknown }
  | { status: "local" }
  | { status: "failed"; error: unknown };

/** Zustand und Aktionen des Stores, die das Anlegen braucht. */
export interface AppendHost {
  recipes: Recipe[];
  listRevisions: Record<string, string>;
  pendingIds: string[];
  rejectedIds: string[];
  saveRecipes(): void;
  knownSub(): Promise<string | null>;
  insertCreated(detail: RecipeDetail): void;
  keepCreateConflict(
    recipe: Recipe,
    base: RecipeDetail,
    current: RecipeDetail,
  ): Promise<void>;
  refreshUpdates(): Promise<unknown>;
}

/** Login folgt: nichts speichern, der Aufrufer meldet „Bitte neu anmelden“. */
function sessionExpired(): AppendResult {
  return { status: "failed", error: new ApiError(401, "Sitzung abgelaufen") };
}

/** Ablauf von `recipeStore.appendRecipe`, Ergebnis siehe `AppendResult`. */
export async function appendRecipe(
  host: AppendHost,
  recipe: Recipe,
  { onlyNew = false }: { onlyNew?: boolean } = {},
): Promise<AppendResult> {
  // Kopie einer Listenzeile (Duplizieren, Export) wäre ein leeres Rezept
  if (recipe.listOnly) {
    return { status: "failed", error: new IncompleteRecipeError() };
  }
  const recipeCopy = deepCopyJSON(recipe);
  // Ersteller setzt das Backend (Duplikat, Import: nicht übernehmen)
  delete recipeCopy.created_by;
  const auth = await ensureAuth();
  if (loginFollows(auth)) return sessionExpired();
  if (auth === "valid") {
    try {
      const outcome = await createWithClientId(recipeCopy, { onlyNew });
      if (outcome.status === "rejected") {
        console.warn("Recipe rejected by API, not saved", outcome.error);
        return { status: "failed", error: outcome.error };
      }
      host.insertCreated(outcome.detail);
      const { conflictBase, ...result } = outcome;
      if (conflictBase) {
        await host.keepCreateConflict(recipeCopy, conflictBase, result.detail);
      }
      return result;
    } catch (e) {
      // 401 nach gescheiterter Erneuerung: neu anmelden statt vormerken
      if (
        e instanceof ApiError &&
        e.status === 401 &&
        loginFollows(await ensureAuth())
      ) {
        return sessionExpired();
      }
      console.warn("Failed to create recipe via API, saving locally", e);
    }
  }
  try {
    await addPending(recipeCopy, { onlyNew });
  } catch (e) {
    // Ohne Nutzer oder IndexedDB gescheitert: nicht als „gespeichert“
    return { status: "failed", error: e };
  }
  if (!host.pendingIds.includes(recipeCopy.recipe_uuid)) {
    host.pendingIds.push(recipeCopy.recipe_uuid);
  }
  if (!host.recipes.some((r) => r.recipe_uuid === recipeCopy.recipe_uuid)) {
    host.recipes.push(recipeCopy);
  }
  host.saveRecipes();
  return { status: "local" };
}

/**
 * PUT nach eigenem 409 beim Anlegen traf auf einen fremden Stand (12.5):
 * den gesendeten Stand als `conflict` vormerken. Scheitert das, bleibt es
 * bei der Meldung „letzte Änderung nicht übertragen“ (`updateError`).
 */
export async function keepCreateConflict(
  host: AppendHost,
  recipe: Recipe,
  base: RecipeDetail,
  current: RecipeDetail,
): Promise<void> {
  const sub = await host.knownSub();
  try {
    if (sub) await noteCreateConflict(sub, recipe, base, current);
  } catch (e) {
    console.warn("Conflicting change not kept on this device", e);
  }
  // Liste zeigt die lokale Fassung mit Kennzeichen „Konflikt“ (12.6)
  await host.refreshUpdates();
}

/** Vom Backend angelegtes Rezept in Liste und Cache übernehmen. */
export function insertCreated(host: AppendHost, detail: RecipeDetail): void {
  const recipe = detailToRecipe(detail);
  const uuid = recipe.recipe_uuid;
  host.pendingIds = host.pendingIds.filter((id) => id !== uuid);
  host.rejectedIds = host.rejectedIds.filter((id) => id !== uuid);
  void writeRecipeDetail(recipe, detail.revision);
  host.listRevisions[uuid] = detail.revision;
  noteCreated(recipe);
  const index = host.recipes.findIndex((r) => r.recipe_uuid === uuid);
  // Ein übertragenes Rezept ersetzt seine lokale Fassung (gleiche ID)
  if (index < 0) host.recipes.push(recipe);
  else host.recipes.splice(index, 1, recipe);
  host.saveRecipes();
}
