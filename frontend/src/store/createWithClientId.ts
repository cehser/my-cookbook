/**
 * Anlegen mit Client-ID (aus `store/pendingCreates.ts` gelöst, W.77): POST
 * mit `recipe_uuid` als Backend-ID, bei 409 Abgleich per GET über den
 * Ersteller (`isOwnRecipe`, `isOwnUpdate` in `store/serverCreator.ts`) und
 * PUT des neueren Stands, bedingt auf die Revision der Antwort. Genutzt von
 * `recipeStore.appendRecipe` (über `store/appendRecipe.ts`) und der
 * Übertragung vorgemerkter Rezepte (`store/createTransfer.ts`).
 */

import { ApiError, ConflictError, isClientError } from "@/api/client";
import { recipeApi, type RecipeDetail } from "@/api/recipes";
import { deepCopyJSON } from "@/js/deepCopy";
import { isEqualPlain } from "@/js/isEqualPlain";
import { detailToRecipe, recipeToPayload } from "@/js/recipeMapping";
import { generateUUID } from "@/js/uuid";
import { ExistingRecipeError } from "@/store/pendingCreates";
import { isOwnRecipe, isOwnUpdate } from "@/store/serverCreator";
import type { Recipe } from "@/types/recipe";

/**
 * `created` mit `updateError`: Das Rezept existiert auf dem Server, aber der
 * nachgeschobene PUT des neueren Stands wurde abgelehnt (`detail` ist der
 * Serverstand ohne die letzte Änderung). Mit `conflictBase` (12.5) traf der
 * PUT auf einen fremden Stand (`updateError` ist die `ConflictError`,
 * `detail` deren aktuelle Fassung, `conflictBase` die Fassung, gegen die der
 * PUT ging): Der gesendete Stand gehört als `conflict` in `pendingUpdates`.
 */
export type CreateOutcome =
  | {
      status: "created";
      detail: RecipeDetail;
      updateError?: unknown;
      conflictBase?: RecipeDetail;
    }
  | { status: "rejected"; error: unknown };

/** 4xx (außer 401/408/429) als Ablehnung, alles andere als Ausfall werfen. */
function rejectedOrThrow(e: unknown): CreateOutcome {
  if (isClientError(e)) return { status: "rejected", error: e };
  throw e;
}

export type PushOutcome =
  CreateOutcome | { status: "conflict"; error: ConflictError };

/**
 * Vorgemerkten Stand per PUT auf den Server bringen, bedingt auf die
 * Revision von `base` (Antwort von POST, GET bzw. vorigem PUT, 12.5): Hat
 * inzwischen ein anderer geändert, `conflict` statt stillem Überschreiben.
 * Jede Antwort trägt eine Revision (Pflichtfeld seit 12.2).
 */
export async function pushUpdate(
  recipe: Recipe,
  base: RecipeDetail,
): Promise<PushOutcome> {
  const payload = recipeToPayload(recipe);
  try {
    const detail = await recipeApi.update(recipe.recipe_uuid, {
      ...payload,
      base_revision: base.revision,
      revision: generateUUID(),
    });
    return { status: "created", detail };
  } catch (e) {
    if (e instanceof ConflictError) return { status: "conflict", error: e };
    return rejectedOrThrow(e);
  }
}

/**
 * Legt das Rezept mit seiner `recipe_uuid` an. Bei 409 gleicht ein GET über
 * den Ersteller ab: Hat der angemeldete Nutzer es angelegt, ist es eine
 * Wiederholung derselben Anlage (Antwort ging verloren). Weicht der
 * Serverstand vom übergebenen ab (inzwischen bearbeitet), wird der
 * übergebene per PUT nachgeschoben. Ein fremdes Rezept wird weder
 * überschrieben noch übernommen (`rejected`). Weitere 4xx: `rejected`.
 * Lehnt das Backend den PUT ab, ist das Rezept trotzdem angelegt
 * (`created` mit `updateError`). Ausfälle (offline, Timeout, 5xx, 401) wirft
 * die Funktion weiter.
 *
 * `onlyNew` (neues Rezept aus dem Editor, 7.1): Ein eigenes Rezept gilt nur
 * als Wiederholung (verlorene Antwort), wenn es seit dem Anlegen nicht
 * bearbeitet wurde (`created_at === updated_at`; beide setzt das Backend in
 * derselben Transaktion, jeder PUT setzt `updated_at` neu). Dann wie sonst
 * PUT des gesendeten Stands. Ein Vergleich der Nutzdaten taugt dafür nicht,
 * weil das Backend sie normalisiert. Wurde es bearbeitet, `rejected` mit
 * `ExistingRecipeError` (nie `foreign`): Ein `?neu=1` mit der ID eines
 * bearbeiteten Rezepts überschreibt dieses nicht.
 */
export async function createWithClientId(
  recipe: Recipe,
  { onlyNew = false }: { onlyNew?: boolean } = {},
): Promise<CreateOutcome> {
  try {
    const detail = await recipeApi.create(
      recipe.recipe_uuid,
      recipeToPayload(recipe),
    );
    return { status: "created", detail };
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 409)) return rejectedOrThrow(e);
    const existing = await recipeApi.get(recipe.recipe_uuid);
    if (!(await isOwnRecipe(existing))) {
      return { status: "rejected", error: e };
    }
    // JSON-Kopien: `undefined`-Felder zählen nicht als Unterschied
    const unchanged = isEqualPlain(
      deepCopyJSON(recipeToPayload(detailToRecipe(existing))),
      deepCopyJSON(recipeToPayload(recipe)),
    );
    if (unchanged) return { status: "created", detail: existing };
    if (onlyNew && existing.created_at !== existing.updated_at) {
      return { status: "rejected", error: new ExistingRecipeError(e) };
    }
    // Zuletzt hat ein anderer gespeichert (12.6, offene Frage aus 12.5):
    // Der PUT gegen die GET-Revision überschriebe dessen Änderung still,
    // auch eine zwischen POST und GET. Stattdessen Konflikt (Basis = GET)
    if (!(await isOwnUpdate(existing))) {
      return {
        status: "created",
        detail: existing,
        updateError: new ConflictError(null, existing),
        conflictBase: existing,
      };
    }
    const updated = await pushUpdate(recipe, existing);
    if (updated.status === "rejected") {
      return {
        status: "created",
        detail: existing,
        updateError: updated.error,
      };
    }
    if (updated.status === "conflict") {
      return {
        status: "created",
        detail: updated.error.current,
        updateError: updated.error,
        conflictBase: existing,
      };
    }
    return updated;
  }
}
