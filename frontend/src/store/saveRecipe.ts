/**
 * Änderung an einem bestehenden Rezept speichern, ohne die Liste anzufassen.
 *
 * Der Store übernimmt die Änderung erst nach `saved` bzw. `local` in Liste
 * und Cache; bei `failed` bleibt alles beim alten Stand und der Aufrufer
 * meldet den Grund (`saveFailedMessage`).
 */

import { ApiError, ConflictError, OfflineError } from "@/api/client";
import { detailToRecipe } from "@/js/recipeMapping";
import { sameRecipeContent } from "@/js/recipeCompare";
import {
  recipeApi,
  type RecipeDetail,
  type RecipeUpdatePayload,
} from "@/api/recipes";
import { ensureAuth, loginFollows, type AuthState } from "@/auth/session";
import { LocalReadError, updatePending } from "@/store/pendingCreates";
import type { Recipe } from "@/types/recipe";

/**
 * Ergebnis von `setRecipe` bzw. `setRecipeTags`:
 * - `saved`: Der Server hat die Änderung (`detail` ist seine Antwort)
 * - `local`: vorgemerktes Rezept, nur in der Vormerkung geändert; wird mit
 *   der Vormerkung übertragen. `stillRejected`: fremdes 409, die Ablehnung
 *   bleibt trotz Bearbeitung
 * - `failed`: nicht gespeichert (`ApiError` 4xx/5xx, `OfflineError` ohne
 *   Verbindung, `ApiTimeoutError`, `TypeError`, 401 bei abgelehnter Sitzung,
 *   `LocalReadError`; beim bedingten Speichern `ConflictError` mit der
 *   aktuellen Fassung, 12.4)
 */
export type SaveResult =
  | { status: "saved"; detail?: RecipeDetail }
  | { status: "local"; stillRejected?: boolean }
  | { status: "failed"; error: unknown };

/**
 * Ergebnis von `saveChange`: `saved` trägt immer die Antwort des `PUT`
 * (der Detail-Cache braucht deren Revision, 12.3).
 */
export type SaveChangeResult =
  | { status: "saved"; detail: RecipeDetail }
  | Exclude<SaveResult, { status: "saved" }>;

/**
 * Bedingtes Speichern (12.4): `baseRevision` ist die Revision, auf der die
 * Änderung beruht, `revision` die neue (frisch je Versuch). `baseRevision`
 * `null`: Basis ohne Revision (Altentwurf, Detail-Cache vor 12.3, O17).
 */
export interface SaveCondition {
  baseRevision: string | null;
  revision: string;
}

/**
 * Speichern abgebrochen: Auch der letzte von drei PUTs traf auf
 * die eigene, früher gesendete Revision (Antworten gingen wiederholt
 * verloren). Kein Konflikt; die Basis ist danach der Stand des Servers.
 */
export class LostAnswerError extends Error {
  constructor() {
    super("Antwort des Servers wiederholt verloren");
    this.name = "LostAnswerError";
  }
}
/** Fehler ohne gültige Sitzung: Login folgt → 401, sonst offline. */
export function sessionError(auth: AuthState): Error {
  return loginFollows(auth)
    ? new ApiError(401, "Sitzung abgelaufen")
    : new OfflineError();
}

/**
 * Vorgemerkt: nur die Vormerkung ändern (das Backend kennt das Rezept noch
 * nicht). Ist die Vormerkung nicht lesbar, scheitert das nur für ein bekannt
 * vorgemerktes Rezept (`knownPending`), sonst geht es zur API. Sonst `PUT`
 * mit `payload`, nur mit gültiger Sitzung (offline kein stilles lokales
 * Speichern, 12.1).
 *
 * Mit `condition` bedingt (12.4): Der PUT trägt `base_revision` und
 * `revision`; hat der Server inzwischen eine andere Revision, `failed` mit
 * `ConflictError` (aktuelle Fassung in `current`). Ohne Basis-Revision holt
 * er zuerst die Serverfassung: Weicht ihr Inhalt von `recipe` ab, gilt das
 * bis 12.7 als Konflikt (`ConflictError` ohne PUT); sonst wird gegen ihre
 * Revision gespeichert. `nutrition` bleibt in jedem Fall beim Server (13.2).
 */
export async function saveChange(
  recipe: Recipe,
  payload: RecipeUpdatePayload,
  knownPending: boolean,
  condition?: SaveCondition,
): Promise<SaveChangeResult> {
  const uuid = recipe.recipe_uuid;
  if (!uuid) return { status: "failed", error: new Error("Rezept ohne ID") };
  try {
    const updated = await updatePending(recipe);
    if (updated) {
      return updated.stillRejected
        ? { status: "local", stillRejected: true }
        : { status: "local" };
    }
  } catch (e) {
    if (knownPending) {
      return { status: "failed", error: new LocalReadError(e) };
    }
  }
  const auth = await ensureAuth();
  if (auth !== "valid") return { status: "failed", error: sessionError(auth) };
  try {
    let body = payload;
    if (condition) {
      let base = condition.baseRevision;
      if (base === null) {
        const server = await recipeApi.get(uuid);
        if (!sameRecipeContent(detailToRecipe(server), recipe)) {
          return {
            status: "failed",
            error: new ConflictError(null, server, true),
          };
        }
        base = server.revision;
      }
      body = { ...payload, base_revision: base, revision: condition.revision };
    }
    return { status: "saved", detail: await recipeApi.update(uuid, body) };
  } catch (e) {
    console.warn("Failed to update recipe via API", e);
    return { status: "failed", error: e };
  }
}
