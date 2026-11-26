/**
 * Vorgemerkte Änderungen in der Anzeige und ihre Entscheidungen (12.6,
 * Konzept 12 3.2, 3.6). Die Vormerkung selbst liegt in
 * `store/pendingUpdates.ts`.
 *
 * **Überlagerung:** Hat ein Rezept einen offenen Eintrag, zeigt die Liste
 * dessen Fassung (`withLocalUpdates`, auf jedem Ladepfad, Muster
 * `pendingCreates`); fehlt die Zeile (auf dem Server gelöscht), kommt sie
 * dazu. Serverantworten gehen dann nur in den Detail-Cache
 * (`noteServerVersion`), der Prefetch schreibt ohnehin nur dorthin.
 *
 * **Kennzeichen:** `store.updateStates` (ID → `UpdateMark`), gesetzt beim
 * Lesen der Vormerkung, nach jedem Speichern und Lauf; keine IDB-Lesung je
 * Karte.
 *
 * **Entscheidungen** (Minimal-Sheet in `composables/useLocalChange.ts`):
 * „Meine übernehmen“, „Meine verwerfen“, „Meine als Kopie behalten“ bei
 * `conflict`, „Wieder anlegen“/„Verwerfen“ bei `gone`, „Meine verwerfen“
 * bei `rejected`. Sie laufen nicht unter dem Übertragungs-Lock; jede
 * Schreibung der Vormerkung ist eine eigene `update()`-Transaktion, doppeltes
 * Senden fängt die `changeId` ab. Der Store reicht Zustand und Rückrufe über
 * `LocalUpdateHost` herein (Muster W.62).
 */

import { readRecipeDetailEntry } from "@/js/offlineCache";
import { deepCopyJSON } from "@/js/deepCopy";
import { moveRecipeImages, forgetRecipeImages } from "@/js/draftImages";
import { deleteDraftBase } from "@/js/draftBase";
import { generateUUID } from "@/js/uuid";
import { removeDraft, storeDraft } from "@/composables/useDraft";
import { notifyDraftsChanged } from "@/composables/useDraftIndex";
import {
  acceptMine,
  dropPendingUpdate,
  readPendingUpdate,
  type PendingUpdate,
  type UpdateState,
} from "@/store/pendingUpdates";
import type { AppendResult } from "@/store/recipeStore";
import type { Recipe } from "@/types/recipe";

/** Markierung je Rezept: offen (`changed`) bzw. Zustand des Eintrags. */
export interface UpdateMark {
  state: "changed" | UpdateState;
  /** Bei `rejected`: Klartext des Servers */
  reason?: string;
}

/** Zusatz im Titel der Kopie („Meine als Kopie behalten“). */
export const COPY_SUFFIX = " (meine Fassung)";

export function markOf(entry: PendingUpdate): UpdateMark {
  const mark: UpdateMark = { state: entry.state ?? "changed" };
  if (entry.state === "rejected" && entry.reason) mark.reason = entry.reason;
  return mark;
}

/** Markierungen aller offenen Einträge (ID → `UpdateMark`). */
export function updateMarks(
  entries: readonly PendingUpdate[],
): Record<string, UpdateMark> {
  const marks: Record<string, UpdateMark> = {};
  for (const e of entries) marks[e.recipe.recipe_uuid] = markOf(e);
  return marks;
}

/**
 * Liste mit den offenen Einträgen überlagern: Zeile → Fassung des Eintrags
 * (vollständig); fehlt die Zeile (Server hat das Rezept nicht mehr), wird
 * sie angehängt, außer sie ist zum Löschen vorgemerkt (`held`; auf den
 * Ladepfaden blendet `withoutHeld` danach ohnehin aus).
 */
export function withLocalUpdates(
  recipes: readonly Recipe[],
  entries: readonly PendingUpdate[],
  held?: ReadonlySet<string>,
): Recipe[] {
  if (!entries.length) return [...recipes];
  const byId = new Map(entries.map((e) => [e.recipe.recipe_uuid, e]));
  const result = recipes.map((r) => {
    const entry = byId.get(r.recipe_uuid);
    if (!entry) return r;
    byId.delete(r.recipe_uuid);
    return deepCopyJSON(entry.recipe);
  });
  for (const [uuid, entry] of byId) {
    if (!held?.has(uuid)) result.push(deepCopyJSON(entry.recipe));
  }
  return result;
}

export interface LocalUpdateHost {
  /** `sub` des Nutzers (Store, sonst Sitzung) */
  sub: () => Promise<string | null>;
  /** Rezeptliste des Stores (reaktiv, wird an Ort und Stelle geändert) */
  recipes: () => Recipe[];
  /** `listRevisions` des Stores */
  revisions: () => Record<string, string>;
  /** `updateStates` des Stores */
  marks: () => Record<string, UpdateMark>;
  saveRecipes: () => void;
  /** Rezept aus der Liste nehmen (Verwerfen bei `gone`), ohne `DELETE` */
  dropRow: (uuid: string) => void;
  /** `recipeStore.appendRecipe` */
  appendRecipe: (
    recipe: Recipe,
    options?: { onlyNew?: boolean },
  ) => Promise<AppendResult>;
  /** Übertragung anstoßen, nur mit gültiger Sitzung (`transferPending`) */
  transfer: () => Promise<void>;
}

/** Ergebnis einer Entscheidung; `missing`: kein passender Eintrag (mehr). */
export type DecisionResult =
  | { status: "missing" }
  | { status: "failed"; error: unknown }
  | { status: "queued" | "transferred" | "discarded" }
  | { status: "copied" | "recreated"; result: AppendResult; recipe: Recipe };

async function entryOf(
  host: LocalUpdateHost,
  uuid: string,
): Promise<{ sub: string; entry: PendingUpdate } | null> {
  const sub = await host.sub();
  if (!sub) return null;
  const entry = await readPendingUpdate(sub, uuid);
  return entry ? { sub, entry } : null;
}

/** Zeile durch eine Fassung ersetzen (nicht gelöschte), samt Revision. */
function showVersion(
  host: LocalUpdateHost,
  recipe: Recipe,
  revision: string | null,
): void {
  const uuid = recipe.recipe_uuid;
  const recipes = host.recipes();
  const index = recipes.findIndex((r) => r.recipe_uuid === uuid);
  if (revision) host.revisions()[uuid] = revision;
  else delete host.revisions()[uuid];
  if (index >= 0) recipes.splice(index, 1, deepCopyJSON(recipe));
  host.saveRecipes();
}

/** Entwurf, Basis des Entwurfs und Fotos des Bearbeitungsstands verwerfen. */
async function forgetEditing(sub: string, uuid: string): Promise<void> {
  if (removeDraft(uuid, sub)) notifyDraftsChanged();
  await Promise.all([
    deleteDraftBase(sub, uuid),
    forgetRecipeImages(sub, uuid),
  ]);
}

/**
 * „Meine übernehmen“ (`conflict`): Serverfassung wird Basis, Übertragung
 * anstoßen (PUT gegen `serverRevision`). `transferred`, wenn der Eintrag
 * danach erledigt ist, sonst `queued` (offline, Ausfall, erneut Konflikt).
 */
export async function keepMine(
  host: LocalUpdateHost,
  uuid: string,
): Promise<DecisionResult> {
  try {
    const found = await entryOf(host, uuid);
    if (!found || !(await acceptMine(found.sub, uuid))) {
      return { status: "missing" };
    }
    host.marks()[uuid] = { state: "changed" };
    await host.transfer();
    const open = await readPendingUpdate(found.sub, uuid);
    return { status: open ? "queued" : "transferred" };
  } catch (e) {
    return { status: "failed", error: e };
  }
}

/**
 * „Meine verwerfen“ (`conflict`, `rejected`, `changed`) bzw. „Verwerfen“
 * (`gone`): Eintrag weg samt Entwurf und vorgemerkten Fotos dieses Stands;
 * die Liste zeigt den Serverstand (bei `conflict` die Fassung des Servers
 * aus dem Eintrag, sonst Detail-Cache bzw. Basis), bei `gone` verschwindet
 * das Rezept von diesem Gerät.
 */
export async function discardMine(
  host: LocalUpdateHost,
  uuid: string,
): Promise<DecisionResult> {
  try {
    const found = await entryOf(host, uuid);
    if (!found) return { status: "missing" };
    const { sub, entry } = found;
    await dropPendingUpdate(sub, uuid);
    delete host.marks()[uuid];
    await forgetEditing(sub, uuid);
    if (entry.state === "gone") {
      host.dropRow(uuid);
      return { status: "discarded" };
    }
    if (entry.state === "conflict" && entry.server && entry.serverRevision) {
      showVersion(host, entry.server, entry.serverRevision);
      return { status: "discarded" };
    }
    const cached = await readRecipeDetailEntry(uuid).catch(() => undefined);
    if (cached) showVersion(host, cached.recipe, cached.revision ?? null);
    else showVersion(host, entry.base, entry.baseRevision);
    return { status: "discarded" };
  } catch (e) {
    return { status: "failed", error: e };
  }
}

/** Eigene Fassung als neues Rezept: neue ID, Titelzusatz, ohne Serverfotos. */
export function copyOfMine(recipe: Recipe): Recipe {
  const copy = deepCopyJSON(recipe);
  copy.recipe_uuid = generateUUID();
  copy.recipe_name = `${recipe.recipe_name}${COPY_SUFFIX}`;
  copy.lastUpdated = new Date().toISOString();
  delete copy.created_by;
  delete copy.first_image_id;
  delete copy.listOnly;
  return copy;
}

/**
 * „Meine als Kopie behalten“ (`conflict`, Ersatz für 12.7): Der Serverstand
 * bleibt, die eigene Fassung wird ein neues Rezept „<Titel> (meine
 * Fassung)“ über `appendRecipe` (online angelegt, offline vorgemerkt).
 * Vorgemerkte Fotos und Entwurfsfotos gehen an die Kopie, ein Entwurf
 * ebenso (mit der Revision der Kopie als Basis); Entwurf und `draftBase:`
 * des alten Rezepts entfallen. Scheitert das Anlegen, bleibt alles, wie es
 * ist.
 */
export async function keepAsCopy(
  host: LocalUpdateHost,
  uuid: string,
): Promise<DecisionResult> {
  let found: Awaited<ReturnType<typeof entryOf>>;
  try {
    found = await entryOf(host, uuid);
  } catch (e) {
    return { status: "failed", error: e };
  }
  if (!found || found.entry.state !== "conflict") return { status: "missing" };
  const { sub, entry } = found;
  const copy = copyOfMine(entry.recipe);
  const result = await host.appendRecipe(copy, { onlyNew: true });
  if (result.status === "failed")
    return { status: "failed", error: result.error };
  try {
    await moveRecipeImages(sub, uuid, copy.recipe_uuid);
    moveDraftToCopy(sub, uuid, copy, result);
    await dropPendingUpdate(sub, uuid);
    delete host.marks()[uuid];
    await deleteDraftBase(sub, uuid);
    if (entry.server && entry.serverRevision) {
      showVersion(host, entry.server, entry.serverRevision);
    }
  } catch (e) {
    // Kopie ist angelegt; der Eintrag bleibt dann als Konflikt stehen
    console.warn("Conflict not fully resolved after copy", e);
  }
  return { status: "copied", result, recipe: copy };
}

/** Entwurf des alten Rezepts an die Kopie (eigene ID, Titelzusatz). */
function moveDraftToCopy(
  sub: string,
  uuid: string,
  copy: Recipe,
  result: AppendResult,
): void {
  const draft = removeDraft(uuid, sub);
  if (!draft) return;
  try {
    storeDraft(copy.recipe_uuid, sub, {
      savedAt: draft.savedAt,
      recipe: {
        ...draft.recipe,
        recipe_uuid: copy.recipe_uuid,
        recipe_name: `${draft.recipe.recipe_name}${COPY_SUFFIX}`,
      },
      baseRevision:
        result.status === "created" ? result.detail.revision : undefined,
    });
  } catch (e) {
    console.warn("Draft not moved to copy", e);
  }
  notifyDraftsChanged();
}

/**
 * „Wieder anlegen“ (`gone`, O8): `appendRecipe` mit **derselben** ID, ohne
 * `onlyNew` (der Server hat keinen Grabstein; Ersteller ist dann der
 * Nutzer). Ein 409 eines fremden Rezepts scheitert wie beim Anlegen
 * (`foreign`). Danach ist der Eintrag erledigt; offline übernimmt die
 * Vormerkung der Anlage (`pendingCreates`).
 */
export async function recreate(
  host: LocalUpdateHost,
  uuid: string,
): Promise<DecisionResult> {
  let found: Awaited<ReturnType<typeof entryOf>>;
  try {
    found = await entryOf(host, uuid);
  } catch (e) {
    return { status: "failed", error: e };
  }
  if (!found || found.entry.state !== "gone") return { status: "missing" };
  const { sub, entry } = found;
  const result = await host.appendRecipe(entry.recipe);
  if (result.status === "failed")
    return { status: "failed", error: result.error };
  try {
    await dropPendingUpdate(sub, uuid);
  } catch (e) {
    console.warn("Recreated recipe still marked as gone", e);
  }
  delete host.marks()[uuid];
  // Fotos, die auf den Eintrag warteten
  if (result.status === "created") await host.transfer();
  return { status: "recreated", result, recipe: entry.recipe };
}
