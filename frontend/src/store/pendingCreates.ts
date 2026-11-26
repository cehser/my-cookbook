/**
 * Vormerkung lokal angelegter Rezepte und ihre Übertragung zum Backend.
 *
 * Ein Rezept, das beim Anlegen nur auf dem Gerät landet (offline, Timeout,
 * 5xx), steht in `pendingCreates` (IndexedDB), getrennt von der Rezeptliste
 * aus der API, mit dem `sub` des angemeldeten Nutzers. Übertragen und
 * angezeigt werden nur Einträge des angemeldeten Nutzers, und nur ausdrücklich
 * vorgemerkte Rezepte, nie „Rezepte, die in der API-Liste fehlen“ (sonst kämen
 * auf einem anderen Gerät gelöschte Rezepte zurück). Die ID des Clients ist
 * zugleich die Backend-ID; eine Wiederholung legt nichts doppelt an (409,
 * Abgleich per GET über den Ersteller).
 *
 * Ein Eintrag verlässt die Vormerkung erst, wenn der Server seinen aktuellen
 * Stand hat (nach POST bzw. nachgeschobenem PUT). Gelöschte Einträge bleiben
 * als Löschung vorgemerkt (`deleted`), bis der Server das `DELETE`
 * bestätigt; bis dahin blenden Listenabrufe sie aus. Jede Änderung liest,
 * ändert und schreibt in einer IDB-readwrite-Transaktion
 * (`updatePendingCreates`, W.55): IndexedDB führt sie in Aufrufreihenfolge
 * und auch über Tabs hinweg nacheinander aus, Lesungen sehen alle vorher
 * begonnenen Änderungen. Eine Kette je Tab (früher `locked`) ist deshalb
 * nicht mehr nötig. Die Übertragung läuft als Single-Flight je Tab, über
 * Tabs unter dem Übertragungs-Lock (`store/transferLock.ts`). Lese- und
 * Schreibfehler der IndexedDB werden geworfen; nach einem Lesefehler wird
 * nie geschrieben. Der Store ist dünner Aufrufer.
 */

import { ApiError, ConflictError, isClientError } from "@/api/client";
import { recipeApi, type RecipeDetail } from "@/api/recipes";
import { sameUser } from "@/auth/role";
import { currentUserSub } from "@/auth/session";
import { deepCopyJSON } from "@/js/deepCopy";
import { isEqualPlain } from "@/js/isEqualPlain";
import {
  readPendingCreates,
  updatePendingCreates,
  type PendingCreate,
} from "@/js/offlineCache";
import { detailToRecipe, recipeToPayload } from "@/js/recipeMapping";
import { generateUUID } from "@/js/uuid";
import { noteDeleted } from "@/store/listSync";
import {
  dropPendingUpdate,
  noteCreateConflict,
  queueUpdate,
  readPendingUpdates,
} from "@/store/pendingUpdates";
import { isOwnRecipe, isOwnUpdate, serverCreator } from "@/store/serverCreator";
import type { Recipe } from "@/types/recipe";

/** Die Vormerkung konnte nicht gespeichert werden (IndexedDB). */
export class LocalSaveError extends Error {
  constructor(public readonly reason: unknown) {
    super("Vormerkung konnte nicht gespeichert werden");
    this.name = "LocalSaveError";
  }
}

/** Die Vormerkung war nicht lesbar (IndexedDB). */
export class LocalReadError extends Error {
  constructor(public readonly reason: unknown) {
    super("Vormerkung nicht lesbar");
    this.name = "LocalReadError";
  }
}

/**
 * Neues Rezept (`onlyNew`, 7.1): Die ID gehört einem eigenen Rezept, das seit
 * dem Anlegen bearbeitet wurde. Keine Wiederholung, nicht überschreiben;
 * anders als ein fremdes 409 aber nie als `foreign` markieren.
 */
export class ExistingRecipeError extends Error {
  constructor(public readonly conflict: unknown) {
    super("ID gehört einem vorhandenen, inzwischen bearbeiteten Rezept");
    this.name = "ExistingRecipeError";
  }
}

/** Ohne angemeldeten Nutzer (`sub`) wird nichts vorgemerkt. */
export class NotSignedInError extends Error {
  constructor() {
    super("Kein angemeldeter Nutzer");
    this.name = "NotSignedInError";
  }
}

// --- Vormerkung ---

// Gelöscht, aber noch nicht geschrieben: Eine vorher begonnene Lesung darf
// das Rezept nicht zurück in die Liste bringen.
const removing = new Set<string>();
// `DELETE` eines vorgemerkten Rezepts läuft: Listenabrufe blenden es aus.
const deleting = new Set<string>();
// Rezept, dessen Übertragung gerade läuft: Seine Löschmarkierung entfernt
// erst die Übertragung (sie kann es nach einem 404 noch anlegen).
let transferring: string | null = null;

/** Einträge des angemeldeten Nutzers; wirft bei Lese- oder Sitzungsfehler. */
async function ownEntries(): Promise<PendingCreate[]> {
  const sub = await currentUserSub();
  const entries = await readPendingCreates();
  return entries.filter((e) => sameUser(e.sub, sub));
}

export interface PendingState {
  /** Vorgemerkte Rezepte (auch abgelehnte, sie bleiben sichtbar) */
  pending: PendingCreate[];
  /** Gelöschte, deren `DELETE` aussteht: im Listenabruf ausblenden */
  deleted: Set<string>;
}

/**
 * Stand der Vormerkung des angemeldeten Nutzers. Ein Lese- oder
 * Sitzungsfehler ergibt eine leere Vormerkung, ohne zu schreiben.
 */
export async function readPending(): Promise<PendingState> {
  let entries: PendingCreate[] = [];
  try {
    entries = await ownEntries();
  } catch {
    // leer lassen
  }
  // Nach dem Lesen auswerten: Eine Löschung kann währenddessen begonnen haben
  const deleted = new Set([...removing, ...deleting]);
  for (const e of entries) {
    if (e.deleted) deleted.add(e.recipe.recipe_uuid);
  }
  return {
    pending: entries.filter((e) => !deleted.has(e.recipe.recipe_uuid)),
    deleted,
  };
}

/** Vorgemerkte Rezepte des angemeldeten Nutzers (siehe `readPending`). */
export async function listPending(): Promise<PendingCreate[]> {
  return (await readPending()).pending;
}

/**
 * Rezept für den angemeldeten Nutzer vormerken (ersetzt einen Eintrag mit
 * derselben ID). Wirft `NotSignedInError` ohne `sub` und `LocalSaveError`,
 * wenn die Sitzung nicht lesbar ist oder die IndexedDB scheitert.
 */
export async function addPending(
  recipe: Recipe,
  { onlyNew = false }: { onlyNew?: boolean } = {},
): Promise<void> {
  const copy = deepCopyJSON(recipe);
  let sub: string | null;
  try {
    sub = await currentUserSub();
  } catch (e) {
    throw new LocalSaveError(e);
  }
  if (!sub) throw new NotSignedInError();
  const entry: PendingCreate = { recipe: copy, sub };
  if (onlyNew) entry.onlyNew = true;
  try {
    await updatePendingCreates((entries) => ({
      next: [
        ...entries.filter((e) => e.recipe.recipe_uuid !== copy.recipe_uuid),
        entry,
      ],
      result: undefined,
    }));
  } catch (e) {
    throw new LocalSaveError(e);
  }
}

/** Die ID gehört einem anderen Nutzer (fremdes 409; Altbestand ohne Feld). */
export function isForeign(entry: PendingCreate): boolean {
  return entry.foreign === true || entry.rejected === 409;
}

/**
 * Vorgemerktes Rezept ändern. Eine frühere Ablehnung entfällt: Der Nutzer
 * hat das Rezept bearbeitet, die nächste Übertragung versucht es erneut.
 * Ausnahme fremdes 409: Die ID bleibt fremd, die Ablehnung bleibt
 * (`stillRejected`). Liefert `false`, wenn das Rezept nicht vorgemerkt
 * ist; wirft bei IndexedDB-Fehlern.
 */
export function updatePending(
  recipe: Recipe,
): Promise<false | { stillRejected: boolean }> {
  const copy = deepCopyJSON(recipe);
  return updatePendingCreates<false | { stillRejected: boolean }>((entries) => {
    const entry = entries.find(
      (e) => e.recipe.recipe_uuid === copy.recipe_uuid,
    );
    if (!entry || entry.deleted) return { result: false };
    entry.recipe = copy;
    const stillRejected = isForeign(entry);
    if (!stillRejected) delete entry.rejected;
    return { next: entries, result: { stillRejected } };
  });
}

/**
 * Vorgemerktes Rezept löschen. Der Server kann es schon haben (verlorene
 * Antwort, laufende Übertragung), deshalb bleibt die Löschung vorgemerkt
 * (`marked`), bis `deleteOnServer` sie bestätigt; Listenabrufe blenden das
 * Rezept so lange aus. Ein abgelehntes Rezept hat der Server nicht (bzw. bei
 * fremdem 409 gehört es einem anderen, auch nach einer Bearbeitung): sofort
 * entfernen (`removed`), nie ein `DELETE`.
 * `none`: nicht vorgemerkt. Wirft bei IndexedDB-Fehlern.
 */
export function markDeleted(
  uuid: string,
): Promise<"none" | "removed" | "marked"> {
  removing.add(uuid);
  return updatePendingCreates<"none" | "removed" | "marked">((entries) => {
    const entry = entries.find((e) => e.recipe.recipe_uuid === uuid);
    if (!entry) return { result: "none" };
    if (entry.deleted) return { result: "marked" };
    if (entry.rejected !== undefined || isForeign(entry)) {
      return { next: entries.filter((e) => e !== entry), result: "removed" };
    }
    entry.deleted = true;
    return { next: entries, result: "marked" };
  }).finally(() => removing.delete(uuid));
}

/** Eintrag endgültig entfernen. */
function dropEntry(uuid: string): Promise<void> {
  return updatePendingCreates((entries) => {
    const rest = entries.filter((e) => e.recipe.recipe_uuid !== uuid);
    return {
      next: rest.length !== entries.length ? rest : undefined,
      result: undefined,
    };
  });
}

/**
 * Vorgemerkte Löschung an den Server senden (nur mit gültiger Sitzung).
 * Bestätigt (204, 404) oder endgültig abgelehnt (übrige 4xx): Markierung
 * entfernen, `true`. Ausfall (offline, Timeout, 5xx, 401): bleibt
 * vorgemerkt, die nächste Übertragung sendet erneut, `false`. Läuft gerade
 * die Übertragung dieses Rezepts, sendet erst sie das `DELETE` (`false`):
 * Nur sie weiß, ob ihr POST das Rezept angelegt hat oder die ID fremd ist.
 *
 * Ohne bestätigte Anlage (`knownOwn`) prüft vorher ein GET den Ersteller
 * (`serverCreator`): Die ID kann einem fremden Rezept gehören, das ein
 * Admin sonst löschte. Fehlt es (404) oder ist es fremd, entfällt der
 * Eintrag ohne `DELETE`.
 */
export async function deleteOnServer(
  uuid: string,
  { fromTransfer = false, knownOwn = false } = {},
): Promise<boolean> {
  if (!fromTransfer && transferring === uuid) return false;
  deleting.add(uuid);
  try {
    if (!knownOwn) {
      const creator = await creatorBeforeDelete(uuid);
      if (creator === "outage") return false;
      if (creator !== "own") {
        // Fremd: kein `noteDeleted` hier, das Serverrezept bleibt bestehen.
        // Aus `deleteRecipe` kommend hat `forgetRecipe` es schon aus der
        // Liste genommen (samt `noteDeleted`): Es fehlt bis zum nächsten
        // Listenabruf, danach erscheint es wieder.
        if (creator === "missing") noteDeleted(uuid);
        await dropAfterDeletion(uuid);
        return true;
      }
    }
    try {
      await recipeApi.delete(uuid);
    } catch (e) {
      if (!isClientError(e)) {
        console.warn("Delete of pending recipe failed, will retry", e);
        return false;
      }
      if (!(e instanceof ApiError && e.status === 404)) {
        console.warn("Delete of pending recipe rejected", e);
      }
    }
    // Abrufe, die vor der Bestätigung begannen, zeigen es nicht wieder
    noteDeleted(uuid);
    await dropAfterDeletion(uuid);
    return true;
  } finally {
    deleting.delete(uuid);
  }
}

/**
 * Ersteller vor dem `DELETE`; `outage` bei Ausfall (Markierung bleibt). Ein
 * abgelehntes GET (übrige 4xx) gibt die Löschung auf: ohne Bestätigung nie
 * `DELETE`.
 */
async function creatorBeforeDelete(
  uuid: string,
): Promise<"missing" | "own" | "foreign" | "outage"> {
  try {
    const creator = await serverCreator(uuid);
    if (creator === "foreign") {
      console.warn("Pending recipe id belongs to another user, no DELETE");
    }
    return creator;
  } catch (e) {
    if (!isClientError(e)) {
      console.warn("Creator check before delete failed, will retry", e);
      return "outage";
    }
    console.warn("Creator check before delete rejected, giving up", e);
    return "missing";
  }
}

/** Eintrag nach erledigter Löschung entfernen. */
async function dropAfterDeletion(uuid: string): Promise<void> {
  // Eine danach gestartete Übertragung prüft den Eintrag vor dem POST
  try {
    await dropEntry(uuid);
  } catch (e) {
    // Markierung bleibt: nächste Übertragung prüft erneut und entfernt
    console.warn("Pending deletion not cleared", e);
  }
}

/**
 * Übertragung abgelehnt: vorgemerkt lassen, nicht automatisch wiederholen.
 * 409 heißt hier immer „ID gehört einem anderen“ (`createWithClientId`).
 */
function markRejected(uuid: string, status: number): Promise<void> {
  return updatePendingCreates((entries) => {
    const entry = entries.find((e) => e.recipe.recipe_uuid === uuid);
    if (!entry) return { result: undefined };
    entry.rejected = status;
    if (status === 409) entry.foreign = true;
    return { next: entries, result: undefined };
  });
}

/**
 * Aktueller Stand eines Eintrags direkt vor dem POST, `null`, wenn er
 * inzwischen gelöscht, entfernt oder abgelehnt ist. Die Liste des Laufs ist
 * ein älterer Schnappschuss: Ein dazwischen gelöschtes Rezept (`DELETE` →
 * 404, Eintrag entfernt) darf nicht doch noch angelegt werden. Eine einzelne
 * Lesung: Sie sieht jede vorher begonnene Änderung (IDB-Reihenfolge); eine
 * Löschung danach überlässt das `DELETE` dem Lauf (`transferring`).
 */
async function stillOpen(uuid: string): Promise<PendingCreate | null> {
  const entry = (await readPendingCreates()).find(
    (e) => e.recipe.recipe_uuid === uuid,
  );
  if (!entry || entry.deleted || entry.rejected !== undefined) return null;
  return entry;
}

/**
 * `sent` ist erledigt: Der Server hat ihn, oder sein PUT wurde abgelehnt
 * (eine Wiederholung desselben Stands hülfe nicht). Ist der vorgemerkte
 * Stand unverändert, Eintrag entfernen (`done`); wurde er inzwischen
 * bearbeitet, den neueren Stand liefern (bleibt vorgemerkt); `deleted`, wenn
 * er inzwischen gelöscht wurde.
 */
type Settled =
  | { status: "done" }
  | { status: "deleted" }
  | { status: "changed"; recipe: Recipe };

function settle(sent: Recipe): Promise<Settled> {
  return updatePendingCreates<Settled>((entries) => {
    const entry = entries.find(
      (e) => e.recipe.recipe_uuid === sent.recipe_uuid,
    );
    if (!entry || entry.deleted) return { result: { status: "deleted" } };
    if (!isEqualPlain(entry.recipe, sent)) {
      return { result: { status: "changed", recipe: entry.recipe } };
    }
    return {
      next: entries.filter((e) => e !== entry),
      result: { status: "done" },
    };
  });
}

// --- Anlegen mit Client-ID ---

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

type PushOutcome = CreateOutcome | { status: "conflict"; error: ConflictError };

/**
 * Vorgemerkten Stand per PUT auf den Server bringen, bedingt auf die
 * Revision von `base` (Antwort von POST, GET bzw. vorigem PUT, 12.5): Hat
 * inzwischen ein anderer geändert, `conflict` statt stillem Überschreiben.
 * Jede Antwort trägt eine Revision (Pflichtfeld seit 12.2).
 */
async function pushUpdate(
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

// --- Übertragung ---

export interface TransferReport {
  /** Übertragene Rezepte */
  transferred: number;
  /** In diesem Lauf abgelehnt (vorgemerkt, nicht automatisch wiederholt) */
  rejected: { recipe_name: string; error: unknown }[];
  /**
   * Angelegt (in `transferred` mitgezählt), aber der PUT der letzten
   * Änderung wurde abgelehnt; die Änderung ist verworfen.
   */
  updateRejected: { recipe_name: string; error: unknown }[];
  /**
   * Halbe Übergaben eines früheren Laufs abgeschlossen (12.5): Der Stand
   * liegt jetzt nur noch als `conflict` in `pendingUpdates`.
   */
  handedOver?: number;
}

export interface TransferHandlers {
  /** Rezept ist angelegt: in Liste und Cache übernehmen. */
  onCreated: (detail: RecipeDetail) => void;
  /**
   * Zum Löschen vorgemerkt (Rückgängig noch möglich bzw. `DELETE`
   * ausstehend, `store/pendingDeletes.ts`): nicht anlegen.
   */
  held?: ReadonlySet<string>;
}

let transferInFlight: Promise<TransferReport> | null = null;

/**
 * Überträgt die vorgemerkten Rezepte des angemeldeten Nutzers nacheinander.
 * Nur mit gültiger Sitzung aufrufen. Single-Flight: Ein zweiter Aufruf
 * während eines Laufs bekommt dessen Ergebnis, seine Handler werden nicht
 * genutzt.
 * - angelegt (201 oder eigenes 409): erst entfernen, wenn der Server den
 *   vorgemerkten Stand hat (sonst PUT des neueren Stands)
 * - während der Anfrage gelöscht: auf dem Server wieder löschen
 * - Ausfall (auch IndexedDB): vorgemerkt lassen, Lauf beenden, später erneut
 * - abgelehnt (4xx, fremdes 409): vorgemerkt lassen und markieren
 */
export function transferPending(
  handlers: TransferHandlers,
): Promise<TransferReport> {
  transferInFlight ??= doTransfer(handlers).finally(() => {
    transferInFlight = null;
  });
  return transferInFlight;
}

/** Höchstens so viele PUTs je Rezept und Lauf, falls weiter bearbeitet wird. */
const MAX_UPDATES = 3;

async function doTransfer({
  onCreated,
  held,
}: TransferHandlers): Promise<TransferReport> {
  const report: TransferReport = {
    transferred: 0,
    rejected: [],
    updateRejected: [],
  };
  let entries: PendingCreate[];
  try {
    entries = await ownEntries();
  } catch (e) {
    console.warn("Pending recipes not readable", e);
    return report;
  }
  try {
    // Halbe Übergaben (12.5): Rezepte mit vorgemerkter Änderung hat der
    // Server schon, mit fremdem Stand; sie werden nicht erneut gesendet
    const sub = await currentUserSub();
    const handingOver = new Set(
      sub
        ? (await readPendingUpdates(sub)).map((u) => u.recipe.recipe_uuid)
        : [],
    );
    // Erst vorgemerkte Löschungen, dann Anlagen
    for (const entry of entries.filter((e) => e.deleted)) {
      if (!(await finishDeletion(entry))) {
        throw new Error("Löschen nicht bestätigt");
      }
    }
    const open = entries.filter(
      (e) =>
        !e.deleted &&
        e.rejected === undefined &&
        !removing.has(e.recipe.recipe_uuid) &&
        !held?.has(e.recipe.recipe_uuid),
    );
    for (const { recipe: listed } of open) {
      // Vor der Prüfung setzen: Eine Löschung danach überlässt das `DELETE`
      // diesem Lauf (`deleteOnServer`)
      transferring = listed.recipe_uuid;
      const outcome = await stillOpen(listed.recipe_uuid)
        .then((entry): Promise<TransferOutcome> | "skipped" => {
          if (!entry) return "skipped";
          if (sub && handingOver.has(listed.recipe_uuid)) {
            return resumeHandOver(sub, entry.recipe);
          }
          return transferOne(entry.recipe, onCreated, entry.onlyNew === true);
        })
        .finally(() => {
          transferring = null;
        });
      if (outcome === "skipped") continue;
      if (outcome === "handedOver") {
        report.handedOver = (report.handedOver ?? 0) + 1;
        continue;
      }
      if (outcome === "transferred") {
        report.transferred++;
      } else if (outcome.kind === "updateRejected") {
        report.transferred++;
        report.updateRejected.push(outcome.item);
      } else {
        report.rejected.push(outcome.item);
      }
    }
  } catch (e) {
    console.warn("Transfer of pending recipes interrupted", e);
  }
  return report;
}

type TransferItem = TransferReport["rejected"][number];

/** Ergebnis je Rezept im Lauf (`transferOne` bzw. `resumeHandOver`). */
type TransferOutcome =
  | "transferred"
  | "skipped"
  | "handedOver"
  | { kind: "rejected" | "updateRejected"; item: TransferItem };

/** Vorgemerkte Löschung abschließen; `false` bei Ausfall. */
async function finishDeletion(entry: PendingCreate): Promise<boolean> {
  const uuid = entry.recipe.recipe_uuid;
  // Abgelehnt (auch während der Löschung): Der Server hat es nicht bzw.
  // es gehört einem anderen (fremdes 409): nie `DELETE`
  if (entry.rejected !== undefined || isForeign(entry)) {
    await dropEntry(uuid);
    return true;
  }
  return deleteOnServer(uuid, { fromTransfer: true });
}

/** Ein Rezept übertragen; wirft bei Ausfall (Netz, Server, IndexedDB). */
async function transferOne(
  recipe: Recipe,
  onCreated: (detail: RecipeDetail) => void,
  onlyNew: boolean,
): Promise<
  | "transferred"
  | "skipped"
  | { kind: "rejected" | "updateRejected"; item: TransferItem }
> {
  let sent = recipe;
  const created = await createWithClientId(sent, { onlyNew });
  if (created.status === "rejected") {
    const status =
      created.error instanceof ApiError ? created.error.status : 400;
    await markRejected(recipe.recipe_uuid, status);
    return {
      kind: "rejected",
      item: { recipe_name: sent.recipe_name, error: created.error },
    };
  }
  // Ab hier existiert das Rezept auf dem Server
  let { detail, updateError, conflictBase } = created;
  for (let updates = 0; ; updates++) {
    if (conflictBase) {
      // PUT traf auf einen fremden Stand (12.5): `detail` ist der des Servers
      return handOverConflict(
        recipe.recipe_uuid,
        conflictBase,
        detail,
        updateError,
        onCreated,
      );
    }
    // Nach abgelehntem PUT ohne neuere Bearbeitung: nicht vorgemerkt lassen
    const settled = await settle(sent);
    if (settled.status === "done") {
      onCreated(detail);
      if (updateError === undefined) return "transferred";
      return {
        kind: "updateRejected",
        item: { recipe_name: sent.recipe_name, error: updateError },
      };
    }
    if (settled.status === "deleted") {
      // Während der Anfrage gelöscht: Der Server hat es trotzdem angelegt.
      // Ausfall: Die Löschung bleibt vorgemerkt, der Lauf endet.
      return deleteAfterTransfer(recipe.recipe_uuid);
    }
    // Während der Anfrage bearbeitet: neueren Stand nachschieben; bleibt
    // vorgemerkt, bis der PUT gelingt oder abgelehnt ist
    if (updates >= MAX_UPDATES) return "skipped";
    sent = settled.recipe;
    const updated = await pushUpdate(sent, detail);
    if (updated.status === "rejected") {
      updateError = updated.error;
    } else if (updated.status === "conflict") {
      conflictBase = detail;
      detail = updated.error.current;
      updateError = updated.error;
    } else {
      ({ detail, updateError } = updated);
    }
  }
}

/** Während der Anfrage gelöscht: auf dem Server löschen; wirft bei Ausfall. */
async function deleteAfterTransfer(uuid: string): Promise<"skipped"> {
  const confirmed = await deleteOnServer(uuid, {
    fromTransfer: true,
    knownOwn: true,
  });
  if (!confirmed) throw new Error("Löschen nach Übertragung nicht bestätigt");
  return "skipped";
}

/**
 * Der PUT nach dem Anlegen traf auf einen fremden Stand (409, 12.5): Der
 * aktuell vorgemerkte Stand wird ein `conflict`-Eintrag in `pendingUpdates`
 * (Basis `base`, gegen die der PUT ging), erst danach verlässt er
 * `pendingCreates`. Liste und Cache bekommen die Serverfassung `current`.
 * Wurde das Rezept inzwischen gelöscht, wird es auf dem Server gelöscht.
 * Wirft bei Ausfall (IndexedDB, Netz); der Eintrag bleibt dann vorgemerkt.
 */
async function handOverConflict(
  uuid: string,
  base: RecipeDetail,
  current: RecipeDetail,
  error: unknown,
  onCreated: (detail: RecipeDetail) => void,
): Promise<{ kind: "updateRejected"; item: TransferItem } | "skipped"> {
  const sub = await currentUserSub();
  if (!sub) throw new Error("Konflikt ohne angemeldeten Nutzer");
  const entry = (await readPendingCreates()).find(
    (e) => e.recipe.recipe_uuid === uuid,
  );
  if (!entry) return "skipped";
  if (entry.deleted) return deleteAfterTransfer(uuid);
  await noteCreateConflict(sub, entry.recipe, base, current);
  const finished = await finishHandOver(sub, uuid, entry.recipe);
  if (finished === "skipped") return "skipped";
  onCreated(current);
  return {
    kind: "updateRejected",
    item: { recipe_name: finished.recipe_name, error },
  };
}

/**
 * Zweiter Teil der Übergabe (der `conflict`-Eintrag steht schon): Stand
 * `local` aus `pendingCreates` entfernen. Inzwischen bearbeitet → neuen
 * Stand in den Eintrag (`queueUpdate`, `conflict` bleibt) und erneut;
 * inzwischen gelöscht → auf dem Server löschen und den Eintrag verwerfen.
 * Liefert den zuletzt übergebenen Stand; `skipped`, wenn die Übergabe
 * offen bleibt (gelöscht oder weiter bearbeitet, nächster Lauf setzt fort).
 */
async function finishHandOver(
  sub: string,
  uuid: string,
  local: Recipe,
): Promise<Recipe | "skipped"> {
  for (let edits = 0; ; edits++) {
    const settled = await settle(local);
    if (settled.status === "done") return local;
    if (settled.status === "deleted") {
      await deleteAfterTransfer(uuid);
      await dropPendingUpdate(sub, uuid);
      return "skipped";
    }
    // Inzwischen bearbeitet: neuer Stand in den Konflikt-Eintrag
    if (edits >= MAX_UPDATES) return "skipped";
    local = settled.recipe;
    await queueUpdate(sub, local, null);
  }
}

/**
 * Halbe Übergabe aus einem früheren Lauf fortsetzen (Abbruch nach
 * `noteCreateConflict`, etwa IndexedDB-Fehler oder weiter bearbeitet): Der
 * Server hat das Rezept mit einer fremden Änderung. Nicht erneut senden (die
 * Anlage gälte als eigene Wiederholung und der PUT gegen die GET-Revision
 * überschriebe die fremde Änderung still), sondern den Stand in den Eintrag
 * übernehmen und aus `pendingCreates` entfernen.
 */
async function resumeHandOver(
  sub: string,
  local: Recipe,
): Promise<"handedOver" | "skipped"> {
  await queueUpdate(sub, local, null);
  const finished = await finishHandOver(sub, local.recipe_uuid, local);
  return finished === "skipped" ? "skipped" : "handedOver";
}
