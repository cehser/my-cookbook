/**
 * Vormerkung lokal angelegter Rezepte (Einträge, Markierungen, Lesen).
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
 * nicht mehr nötig. Lese- und Schreibfehler der IndexedDB werden geworfen;
 * nach einem Lesefehler wird nie geschrieben. Der Store ist dünner Aufrufer.
 *
 * Seit W.77 getrennt: Anlegen mit Client-ID in `store/createWithClientId.ts`,
 * Löschpfad (`deleteOnServer`) in `store/pendingCreateDeletes.ts`,
 * Übertragung samt Übergabe an `pendingUpdates` in
 * `store/createTransfer.ts`. Sie teilen den Zustand dieses Moduls
 * (`removing`, `deleting`, `transferring`) nur über die schmale API unten.
 */

import { sameUser } from "@/auth/role";
import { currentUserSub } from "@/auth/session";
import { deepCopyJSON } from "@/js/deepCopy";
import { isEqualPlain } from "@/js/isEqualPlain";
import {
  readPendingCreates,
  updatePendingCreates,
  type PendingCreate,
} from "@/js/offlineCache";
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

/** Gelöscht, aber noch nicht geschrieben (`markDeleted`)? */
export const isRemoving = (uuid: string): boolean => removing.has(uuid);

/** `DELETE` läuft bzw. ist fertig (`store/pendingCreateDeletes.ts`). */
export function setDeleting(uuid: string, active: boolean): void {
  if (active) deleting.add(uuid);
  else deleting.delete(uuid);
}

/** Übertragung von `uuid` beginnt bzw. endet (`null`, `createTransfer`). */
export function setTransferring(uuid: string | null): void {
  transferring = uuid;
}

/** Läuft gerade die Übertragung dieses Rezepts? */
export const isTransferring = (uuid: string): boolean => transferring === uuid;

/** Einträge des angemeldeten Nutzers; wirft bei Lese- oder Sitzungsfehler. */
export async function ownEntries(): Promise<PendingCreate[]> {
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

/**
 * Übertragung abgelehnt: vorgemerkt lassen, nicht automatisch wiederholen.
 * 409 heißt hier immer „ID gehört einem anderen“ (`createWithClientId`).
 */
export function markRejected(uuid: string, status: number): Promise<void> {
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
export async function stillOpen(uuid: string): Promise<PendingCreate | null> {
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
export type Settled =
  | { status: "done" }
  | { status: "deleted" }
  | { status: "changed"; recipe: Recipe };

export function settle(sent: Recipe): Promise<Settled> {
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
