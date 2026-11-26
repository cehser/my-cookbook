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
import type { AppendResult, TransferKick } from "@/store/recipeStore";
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
  /**
   * Fassung vom Server samt Revision (in den Detail-Cache); wirft ohne
   * Verbindung (`OfflineError`) bzw. bei Fehlern der API
   */
  loadServer: (uuid: string) => Promise<{ recipe: Recipe; revision: string }>;
  /** Übertragung anstoßen, nur mit gültiger Sitzung (`kickTransfer`) */
  transfer: () => Promise<TransferKick>;
}

/** Ergebnis einer Entscheidung; `missing`: kein passender Eintrag (mehr). */
export type DecisionResult =
  | { status: "missing" }
  | { status: "failed"; error: unknown }
  | {
      status: "queued" | "deferred" | "conflict" | "transferred" | "discarded";
    }
  | {
      status: "copied" | "recreated";
      result: AppendResult;
      recipe: Recipe;
      /** Kopie angelegt, Fotos nicht umgeschlüsselt: Konflikt bleibt offen */
      incomplete?: boolean;
    };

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
 * anstoßen (PUT gegen `serverRevision`). Ausgang (Nacharbeit 1):
 * `transferred` (Eintrag erledigt), `conflict` (erneut fremder Stand, der
 * Toast der Übertragung meldet es), `deferred` (ein anderer Tab überträgt
 * gerade; er bzw. der nächste Auslöser sendet), `queued` (ohne Sitzung bzw.
 * Ausfall des Servers).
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
    const kick = await host.transfer();
    const open = await readPendingUpdate(found.sub, uuid);
    if (!open) return { status: "transferred" };
    if (open.state === "conflict") return { status: "conflict" };
    return { status: kick === "skipped" ? "deferred" : "queued" };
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
    // Serverstand vorher bestimmen: Ist er unbekannt (Basis unbekannt, kein
    // Detail-Cache) und nicht ladbar, bleibt der Eintrag (Nacharbeit 1)
    const server =
      entry.state === "gone" ? null : await serverVersion(host, entry);
    await dropPendingUpdate(sub, uuid);
    delete host.marks()[uuid];
    await forgetEditing(sub, uuid);
    if (!server) host.dropRow(uuid);
    else showVersion(host, server.recipe, server.revision);
    return { status: "discarded" };
  } catch (e) {
    return { status: "failed", error: e };
  }
}

/**
 * Serverstand für „Meine verwerfen“: bei `conflict` die Fassung des Servers
 * aus dem Eintrag, sonst Detail-Cache (neuester bekannter Stand), sonst die
 * Basis; ist die Basis unbekannt (`baseUnknown`), vom Server (wirft ohne
 * Verbindung, dann bleibt der Eintrag).
 */
async function serverVersion(
  host: LocalUpdateHost,
  entry: PendingUpdate,
): Promise<{ recipe: Recipe; revision: string | null }> {
  if (entry.state === "conflict" && entry.server && entry.serverRevision) {
    return { recipe: entry.server, revision: entry.serverRevision };
  }
  const uuid = entry.recipe.recipe_uuid;
  const cached = await readRecipeDetailEntry(uuid).catch(() => undefined);
  if (cached)
    return { recipe: cached.recipe, revision: cached.revision ?? null };
  if (!entry.baseUnknown) {
    return { recipe: entry.base, revision: entry.baseRevision };
  }
  return host.loadServer(uuid);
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
  } catch (e) {
    // Fotos nicht umschlüsselbar (Lese- bzw. Schreibfehler): Eintrag und
    // Kennzeichen bleiben, sonst lüden die Fotos aufs Original hoch
    console.warn("Images not moved to copy, conflict kept", e);
    return { status: "copied", result, recipe: copy, incomplete: true };
  }
  try {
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
 * Vormerkung der Anlage (`pendingCreates`). Ein eigenes 409 mit fremdem
 * letzten Stand legt beim Anlegen einen `conflict`-Eintrag an
 * (`keepCreateConflict`); der bleibt stehen, entfernt wird nur ein noch
 * als `gone` markierter Eintrag (Nacharbeit 1).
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
    if (await dropPendingUpdate(sub, uuid, "gone")) delete host.marks()[uuid];
  } catch (e) {
    console.warn("Recreated recipe still marked as gone", e);
  }
  // Fotos, die auf den Eintrag warteten
  if (result.status === "created") await host.transfer();
  return { status: "recreated", result, recipe: entry.recipe };
}
