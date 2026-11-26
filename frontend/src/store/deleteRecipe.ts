/**
 * Rezept löschen (`recipeStore.deleteRecipe`, aus dem Store gelöst, W.77)
 * und danach **vergessen**: Liste, Vormerk-IDs und Listen-Abgleich
 * (`forgetRecipe`), vorgemerkte Änderung (`forgetUpdate`), Entwurfsfotos
 * und Upload-Vormerkung (`forgetImages`, erst nach erledigter Löschung).
 * Verzögertes Löschen mit Rückgängig liegt in `store/scheduledDeletes.ts`
 * und ruft am Ende `recipeStore.deleteRecipe`.
 *
 * Host ist der Store selbst (`RecipeDeleteHost`, strukturell); die
 * Vergessen-Schritte laufen über seine Aktionen.
 */

import { ApiError } from "@/api/client";
import { recipeApi } from "@/api/recipes";
import { ensureAuth, isAuthenticated } from "@/auth/session";
import { forgetRecipeImages } from "@/js/draftImages";
import { noteDeleted } from "@/store/listSync";
import type { UpdateMark } from "@/store/localUpdates";
import { deleteOnServer } from "@/store/pendingCreateDeletes";
import { LocalReadError, markDeleted } from "@/store/pendingCreates";
import { dropPendingUpdate } from "@/store/pendingUpdates";
import { sessionError } from "@/store/saveRecipe";
import type { Recipe } from "@/types/recipe";

/**
 * Ergebnis von `deleteRecipe`. `failed`: Das Rezept bleibt in der Liste
 * (`ApiError`, `OfflineError`, Netzfehler, `LocalReadError`).
 */
export type DeleteResult =
  { status: "deleted" } | { status: "failed"; error: unknown };

/** Zustand und Aktionen des Stores, die Löschen und Vergessen brauchen. */
export interface RecipeDeleteHost {
  recipes: Recipe[];
  pendingIds: string[];
  rejectedIds: string[];
  updateStates: Record<string, UpdateMark>;
  knownSub(): Promise<string | null>;
  saveRecipes(): void;
  forgetRecipe(uuid: string): void;
  forgetUpdate(uuid: string): Promise<void>;
  forgetImages(uuid: string): Promise<void>;
}

/**
 * Löscht ein Rezept, Ergebnis siehe `DeleteResult`. Aus der Liste
 * verschwindet es erst nach Erfolg; scheitert das Löschen, bleibt es und
 * der Aufrufer meldet den Fehler. Unbekannter Index bzw. ID: `failed`.
 * - vorgemerkt: Löschung vormerken (`markDeleted`), mit gültiger Sitzung
 *   sofort `DELETE` (eine Übertragung kann es schon angelegt haben);
 *   scheitert es, wiederholt die nächste Übertragung
 * - Vormerkung nicht lesbar: bei einem bekannt vorgemerkten Rezept
 *   Fehler, sonst wie nicht vorgemerkt
 * - sonst `DELETE` nur mit gültiger Sitzung (offline nicht möglich,
 *   12.1); 404 gilt als gelöscht
 */
export async function deleteRecipe(
  host: RecipeDeleteHost,
  idOrIndex: string | number,
): Promise<DeleteResult> {
  const uuid =
    typeof idOrIndex === "string"
      ? idOrIndex
      : host.recipes[idOrIndex]?.recipe_uuid;
  if (!uuid) {
    return { status: "failed", error: new Error("Rezept nicht gefunden") };
  }

  let wasPending: "none" | "removed" | "marked";
  try {
    wasPending = await markDeleted(uuid);
  } catch (e) {
    // Ohne lesbare Vormerkung wüsste die API nichts von dem Rezept
    if (host.pendingIds.includes(uuid)) {
      return { status: "failed", error: new LocalReadError(e) };
    }
    wasPending = "none";
  }
  if (wasPending !== "none") {
    host.forgetRecipe(uuid);
    // Fotos erst, wenn die Löschung erledigt ist (Ausfall: bleibt
    // vorgemerkt; die Upload-Vormerkung verwirft sich später per 404)
    const done =
      wasPending === "removed" ||
      ((await isAuthenticated()) && (await deleteOnServer(uuid)));
    if (done) await host.forgetImages(uuid);
    return { status: "deleted" };
  }

  const auth = await ensureAuth();
  if (auth !== "valid") return { status: "failed", error: sessionError(auth) };
  try {
    await recipeApi.delete(uuid);
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) {
      console.warn("Failed to delete recipe via API", e);
      return { status: "failed", error: e };
    }
  }
  host.forgetRecipe(uuid);
  await host.forgetImages(uuid);
  return { status: "deleted" };
}

/**
 * Fotos im Entwurf und vorgemerkte Uploads eines gelöschten Rezepts (7.1).
 * Vor `loadAllOnce` ist `userSub` noch `null`: dann die Sitzung lesen.
 */
export async function forgetImages(
  host: RecipeDeleteHost,
  uuid: string,
): Promise<void> {
  const sub = await host.knownSub();
  if (sub) await forgetRecipeImages(sub, uuid);
}

/** Vorgemerkte Änderung eines gelöschten Rezepts verwerfen (still). */
export async function forgetUpdate(
  host: RecipeDeleteHost,
  uuid: string,
): Promise<void> {
  const sub = await host.knownSub();
  if (!sub) return;
  try {
    await dropPendingUpdate(sub, uuid);
  } catch (e) {
    console.warn("Pending update of deleted recipe not dropped", e);
  }
}

/**
 * Gelöschtes Rezept aus Liste, Vormerk-IDs und Listen-Abgleich tilgen,
 * samt vorgemerkter Änderung (12.5, ohne Warten).
 */
export function forgetRecipe(host: RecipeDeleteHost, uuid: string): void {
  noteDeleted(uuid);
  void host.forgetUpdate(uuid);
  delete host.updateStates[uuid];
  host.pendingIds = host.pendingIds.filter((id) => id !== uuid);
  host.rejectedIds = host.rejectedIds.filter((id) => id !== uuid);
  const index = host.recipes.findIndex((r) => r.recipe_uuid === uuid);
  if (index >= 0) host.recipes.splice(index, 1);
  host.saveRecipes();
}
