/**
 * Gespeicherte Änderungen in Liste und Detail-Cache übernehmen, samt
 * Revision der Listenzeile (12.4, W.73 aus dem Store herausgelöst).
 *
 * `listRevisions` (Pinia-Zustand, nur im Speicher, neben dem `Recipe`, O16)
 * hält je Listenzeile die Revision des Servers. Gesetzt wird sie nur
 * zusammen mit dem Inhalt der Zeile (API-Liste, PUT-Antwort, Serverfassung
 * aus 409, Bild übernommen, Nährwerte); sonst überschriebe ein Tag-PUT mit zu
 * neuer Basis fremde Tags still. Der Store reicht Liste, Revisionen und
 * Rückrufe über `RevisionHost` herein und hat nur dünne Aktionen.
 */

import { ApiError, ConflictError } from "@/api/client";
import { recipeApi, type RecipeDetail } from "@/api/recipes";
import { deepCopyJSON } from "@/js/deepCopy";
import { writeRecipeDetail } from "@/js/offlineCache";
import {
  detailToRecipe,
  IncompleteRecipeError,
  listItemToRecipe,
  recipeToPayload,
  withoutListOnly,
} from "@/js/recipeMapping";
import { generateUUID } from "@/js/uuid";
import type { PendingUpdate } from "@/store/pendingUpdates";
import {
  loadCompleteEntry as loadEntry,
  type CompleteEntry,
} from "@/store/recipeDetails";
import {
  saveChange,
  type KnownState,
  type LocalUpdate,
  type SaveCondition,
  type SaveResult,
} from "@/store/saveRecipe";
import type { Recipe } from "@/types/recipe";

export interface RevisionHost {
  /** Rezeptliste des Stores (reaktiv, wird an Ort und Stelle geändert) */
  recipes: () => Recipe[];
  /** `listRevisions` des Stores (reaktiv, wird an Ort und Stelle geändert) */
  revisions: () => Record<string, string>;
  setRevisions: (revisions: Record<string, string>) => void;
  /** Rezept vorgemerkt (`pendingIds`)? */
  isPending: (uuid: string) => boolean;
  /**
   * Offene vorgemerkte Änderung (`updateStates`, 12.6)? Dann zeigt die Liste
   * deren Fassung; Serverantworten gehen nur in den Detail-Cache.
   */
  hasOpenUpdate: (uuid: string) => boolean;
  /** Offener Eintrag in `pendingUpdates` (IDB, Editor und Ansicht) oder `null` */
  readOpenUpdate: (uuid: string) => Promise<PendingUpdate | null>;
  /**
   * Änderung vorgemerkt (`local` mit `update`): Kennzeichen setzen usw.;
   * `true`, wenn sie jetzt übertragen wird (Sitzung, Eintrag war offen)
   */
  onLocalUpdate: (uuid: string, update: LocalUpdate) => Promise<boolean>;
  /** Ablehnung aufheben (`rejectedIds`) */
  clearRejected: (uuid: string) => void;
  /** `recipeStore.saveRecipes` */
  saveRecipes: () => void;
  /** `recipeStore.loadRecipeDetailFromApi` */
  loadRecipeDetailFromApi: (id: string) => Promise<Recipe>;
}

/**
 * Revisionen nach einem Listenabruf: aus der API-Liste (`revisions`: ID →
 * Revision, nie über das `Recipe`), für während des Abrufs angelegte Zeilen
 * die bisherige (`insertCreated`). Zeilen ohne beides haben keine.
 */
export function keepListRevisions(
  host: RevisionHost,
  revisions: ReadonlyMap<string, string>,
): void {
  const previous = host.revisions();
  const kept: Record<string, string> = {};
  for (const r of host.recipes()) {
    // Überlagert (12.6): Die Zeile zeigt die lokale Fassung, nicht den Server
    if (host.hasOpenUpdate(r.recipe_uuid)) continue;
    const revision = revisions.get(r.recipe_uuid) ?? previous[r.recipe_uuid];
    if (revision) kept[r.recipe_uuid] = revision;
  }
  host.setRevisions(kept);
}

/**
 * Vollständige Fassung samt Revision (Editor, 12.4), siehe
 * `loadCompleteEntry`. Eine offene vorgemerkte Änderung (12.6) geht vor:
 * ihre Fassung, als Revision ihre `changeId` (die Revision, die der Server
 * nach der Übertragung trägt; speichert der Editor, ändert er ohnehin nur
 * den Eintrag).
 */
export async function loadCompleteEntry(
  host: RevisionHost,
  recipe: Recipe,
): Promise<CompleteEntry | null> {
  const local = await host.readOpenUpdate(recipe.recipe_uuid);
  if (local) {
    return {
      recipe: withoutListOnly(deepCopyJSON(local.recipe)),
      revision: local.changeId,
    };
  }
  return loadEntry(recipe, {
    listRevision: host.revisions()[recipe.recipe_uuid],
    pending: host.isPending(recipe.recipe_uuid),
  });
}

/** Gespeicherte Änderung in die Liste übernehmen (nicht gelöschte). */
export function applySaved(
  host: RevisionHost,
  uuid: string,
  update: (current: Recipe) => Recipe,
  result: SaveResult,
): void {
  // Eine Bearbeitung hebt die Ablehnung auf (`updatePending`), außer bei
  // fremdem 409
  if (result.status === "local" && !result.stillRejected) {
    host.clearRejected(uuid);
  }
  const recipes = host.recipes();
  const index = recipes.findIndex((r) => r.recipe_uuid === uuid);
  if (index < 0) return;
  recipes.splice(index, 1, update(recipes[index]));
  host.saveRecipes();
}

/**
 * Fassung aus einer Serverantwort (409 beim bedingten Speichern, Bild
 * übernommen, Nährwerte; 12.4) samt Revision in Detail-Cache und Liste
 * übernehmen. `listRow`: Die Liste hält eine Listenzeile (Karte), sie bleibt
 * eine; sonst die vollständige Fassung wie nach `setRecipe`. Mit offener
 * vorgemerkter Änderung (12.6) nur in den Detail-Cache: Die Liste zeigt die
 * lokale Fassung, bis der Eintrag erledigt ist.
 */
export function noteServerVersion(
  host: RevisionHost,
  detail: RecipeDetail,
  { listRow = false } = {},
): void {
  const recipe = detailToRecipe(detail);
  void writeRecipeDetail(recipe, detail.revision);
  if (host.hasOpenUpdate(recipe.recipe_uuid)) return;
  const recipes = host.recipes();
  const index = recipes.findIndex((r) => r.recipe_uuid === recipe.recipe_uuid);
  if (index < 0) return;
  const row = recipes[index];
  const next =
    listRow || row.listOnly
      ? listItemToRecipe({
          id: detail.id,
          recipe_name: detail.recipe_name,
          author: recipe.author ?? null,
          subtitle: recipe.subtitle ?? null,
          tags: detail.tags,
          imageurl: recipe.imageurl ?? null,
          first_image_id: detail.first_image_id,
          updated_at: detail.updated_at,
          created_by: detail.created_by,
          revision: detail.revision,
        })
      : recipe;
  host.revisions()[recipe.recipe_uuid] = detail.revision;
  recipes.splice(index, 1, next);
  host.saveRecipes();
}

/** Was der Store über das Rezept weiß (für `saveChange`). */
function known(host: RevisionHost, uuid: string): KnownState {
  return { pending: host.isPending(uuid), update: host.hasOpenUpdate(uuid) };
}

/** Ablauf von `recipeStore.setRecipe`. */
export async function saveRecipe(
  host: RevisionHost,
  recipe: Recipe,
  condition?: SaveCondition,
): Promise<SaveResult> {
  if (recipe.listOnly) {
    return { status: "failed", error: new IncompleteRecipeError() };
  }
  const copy = deepCopyJSON(recipe);
  const result = await saveChange(
    copy,
    recipeToPayload(copy),
    known(host, copy.recipe_uuid),
    condition,
  );
  if (result.status === "failed") {
    if (result.error instanceof ConflictError) {
      noteServerVersion(host, result.error.current);
    }
    return result;
  }
  if (result.status === "local" && result.update) {
    result.update.sending = await host.onLocalUpdate(
      copy.recipe_uuid,
      result.update,
    );
  }
  // Detail-Cache aus der Antwort: Inhalt und Revision gehören zusammen
  if (result.status === "saved") {
    void writeRecipeDetail(
      detailToRecipe(result.detail),
      result.detail.revision,
    );
    host.revisions()[copy.recipe_uuid] = result.detail.revision;
  }
  applySaved(host, copy.recipe_uuid, () => copy, result);
  return result;
}

/**
 * Ablauf von `recipeStore.setRecipeTags` (Tag-PUT, mit Revision bedingt).
 * Ohne gültige Sitzung bzw. bei Ausfall vorgemerkt wie eine Bearbeitung
 * (12.9, T-B, siehe `TagChange`), mit offenem Eintrag nur dort (12.6).
 */
export async function saveTags(
  host: RevisionHost,
  uuid: string,
  tags: string[],
): Promise<SaveResult> {
  const current = host.recipes().find((r) => r.recipe_uuid === uuid);
  if (!current) {
    return { status: "failed", error: new Error("Rezept nicht gefunden") };
  }
  // Vorgemerkte Anlage: Die Listenzeile ist das vollständige Rezept. Eine
  // vorgemerkte Änderung (offline, Ausfall, offener Eintrag) nimmt die
  // vollständige Fassung aus Eintrag bzw. Detail-Cache (12.9, T-B)
  const changed = { ...deepCopyJSON(current), tags: [...tags] };
  const baseRevision = host.revisions()[uuid];
  const result = await saveChange(
    changed,
    { tags: [...tags] },
    known(host, uuid),
    baseRevision ? { baseRevision, revision: generateUUID() } : undefined,
    { tags },
  );
  if (result.status === "failed") {
    if (result.error instanceof ConflictError) {
      noteServerVersion(host, result.error.current, { listRow: true });
    }
    return result;
  }
  if (result.status === "local" && result.update) {
    result.update.sending = await host.onLocalUpdate(uuid, result.update);
  }
  if (result.status === "saved") {
    void writeRecipeDetail(
      detailToRecipe(result.detail),
      result.detail.revision,
    );
  }
  // Vorgemerkt: Die Zeile zeigt die vorgemerkte Fassung (Überlagerung 12.6)
  const queued = result.status === "local" ? result.update?.recipe : undefined;
  applySaved(
    host,
    uuid,
    (r) =>
      queued
        ? withoutListOnly(deepCopyJSON(queued))
        : { ...r, tags: [...tags] },
    result,
  );
  // Die Zeile gleicht dem Server nur, wenn sie ihn vorher kannte (Basis)
  if (result.status === "saved" && baseRevision) {
    host.revisions()[uuid] = result.detail.revision;
  }
  return result;
}

/**
 * Ergebnis von `recipeStore.adoptLinkedImage`. `conflict`: 409 (U.25: Rezept
 * hat schon ein Foto oder der Link wurde inzwischen geändert, etwa aus einem
 * anderen Tab), gilt als Erfolg ohne neues Foto. `recipe` ist dann die neu
 * geladene Fassung, `null`, wenn das Neuladen scheiterte. `revision` (12.4)
 * nur nach Erfolg: Revision des Servers nach der Übernahme (der Editor nimmt
 * sie als Basis, das Speichern danach ist kein Konflikt mit sich selbst).
 */
export interface AdoptResult {
  recipe: Recipe | null;
  conflict: ApiError | null;
  revision?: string;
}

/**
 * Verlinktes Bild übernehmen (`POST /recipes/{id}/image-from-url`). Nach
 * Erfolg tragen Liste und Detail-Cache das neue Foto (`first_image_id`, neue
 * ID, nichts überschrieben) und kein `imageurl` mehr. Bei 409 wird das
 * Rezept neu geladen, damit der Stand des Servers erscheint. Andere Fehler
 * werden geworfen (`ApiError` mit Klartext, `OfflineError`, Timeout); dann
 * bleibt alles unverändert.
 */
export async function adoptLinkedImage(
  host: RevisionHost,
  uuid: string,
): Promise<AdoptResult> {
  let recipe: Recipe | null;
  let conflict: ApiError | null = null;
  try {
    const detail = await recipeApi.adoptImage(uuid);
    // Liste und Detail-Cache auf den Stand der Antwort, samt Revision
    noteServerVersion(host, detail);
    return {
      recipe: detailToRecipe(detail),
      conflict,
      revision: detail.revision,
    };
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 409)) throw e;
    conflict = e;
    recipe = await host.loadRecipeDetailFromApi(uuid).catch(() => null);
    if (!recipe) return { recipe, conflict };
  }
  // Ohne Revision der Antwort gleicht die Zeile nicht mehr sicher dem
  // Server: Tag-PUT wieder ohne Basis
  delete host.revisions()[uuid];
  // Listenzeile bleibt Listenzeile: nur Bildfelder und Zeitstempel
  applySaved(
    host,
    uuid,
    (r) => ({
      ...r,
      imageurl: recipe.imageurl ?? undefined,
      first_image_id: recipe.first_image_id,
      lastUpdated: recipe.lastUpdated,
    }),
    { status: "saved" },
  );
  return { recipe, conflict };
}
