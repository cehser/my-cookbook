/**
 * Vormerkung verzögerter Löschungen (Löschen mit Rückgängig, U.18).
 *
 * Ein gelöschtes Rezept verschwindet sofort aus der Liste; das eigentliche
 * Löschen (`recipeStore.deleteRecipe`) folgt erst nach `UNDO_MS`. Bis dahin
 * steht die Löschung in `pendingDeletes` (IndexedDB) mit dem `sub` des
 * angemeldeten Nutzers und ihrer Frist (`dueAt`), damit sie das Schließen der
 * App übersteht: Eine abgelaufene Löschung sendet die nächste Übertragung
 * nach dem Laden. Nur der auslösende Tab sendet vor der Frist (Timer im
 * Store), andere Tabs blenden das Rezept nur aus. Einträge anderer Nutzer
 * bleiben unberührt.
 *
 * Zusätzlich merkt sich der Tab seine Löschungen im Speicher (`held`): Sie
 * gelten auch ohne IndexedDB (privater Modus) bzw. ohne `sub`, dann nur bis
 * zum Schließen. Lese- und Schreibfehler beim Vormerken werden geschluckt
 * (die Löschung gilt im Tab); `cancelDeletion` wirft dagegen, denn ein
 * stehengebliebener Eintrag löschte beim nächsten Start trotz Rückgängig.
 */

import { get, set } from "idb-keyval";
import { sameUser } from "@/auth/role";
import { currentUserSub } from "@/auth/session";

/** Frist für Rückgängig, zugleich Anzeigedauer des Toasts */
export const UNDO_MS = 5000;

const KEY_PENDING_DELETES = "pendingDeletes";

export interface PendingDelete {
  uuid: string;
  sub: string;
  /** Zeitpunkt (ms seit Epoche), ab dem gesendet wird */
  dueAt: number;
}

// Eigene Kette statt der aus `pendingCreates`: anderer Schlüssel, und die
// beiden Vormerkungen sollen sich nicht gegenseitig aufhalten.
let chain: Promise<unknown> = Promise.resolve();

/** Lesen-Ändern-Schreiben ohne verlorene Änderung: ein Zugriff zur Zeit. */
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

/** Löschungen dieses Tabs (auch ohne IndexedDB bzw. `sub`) */
const held = new Set<string>();

async function readAll(): Promise<PendingDelete[]> {
  const value = (await get(KEY_PENDING_DELETES)) as unknown;
  return Array.isArray(value) ? (value as PendingDelete[]) : [];
}

/** Eintrag `uuid` des Nutzers `sub` entfernen (unter `locked`). */
function removeEntry(uuid: string, sub: string): Promise<void> {
  return locked(async () => {
    const entries = await readAll();
    const rest = entries.filter(
      (e) => !(e.uuid === uuid && sameUser(e.sub, sub)),
    );
    if (rest.length !== entries.length) await set(KEY_PENDING_DELETES, rest);
  });
}

/** Einträge des angemeldeten Nutzers; wirft bei Lese- oder Sitzungsfehler. */
async function ownEntries(): Promise<PendingDelete[]> {
  const sub = await currentUserSub();
  if (!sub) return [];
  const entries = await locked(readAll);
  return entries.filter((e) => sameUser(e.sub, sub));
}

/**
 * Löschung vormerken, fällig nach `UNDO_MS`. Wirkt sofort im Tab
 * (`heldDeletions`); dauerhaft nur mit `sub` und lesbarer IndexedDB.
 */
export async function scheduleDeletion(
  uuid: string,
  now = Date.now(),
): Promise<void> {
  held.add(uuid);
  try {
    const sub = await currentUserSub();
    if (!sub) return;
    await locked(async () => {
      const entries = await readAll();
      const rest = entries.filter(
        (e) => !(e.uuid === uuid && sameUser(e.sub, sub)),
      );
      await set(KEY_PENDING_DELETES, [
        ...rest,
        { uuid, sub, dueAt: now + UNDO_MS },
      ]);
    });
  } catch (e) {
    console.warn("Deletion not persisted, applies in this tab only", e);
  }
}

/**
 * Löschung zurücknehmen (Rückgängig). Wirft, wenn der Eintrag nicht
 * entfernt werden konnte; die Löschung gilt dann weiter.
 */
export async function cancelDeletion(uuid: string): Promise<void> {
  const sub = await currentUserSub();
  if (sub) await removeEntry(uuid, sub);
  held.delete(uuid);
}

/**
 * Löschung erledigt (gesendet bzw. aufgegeben). Ein Fehler beim Entfernen
 * lässt den Eintrag stehen; der nächste Start sendet erneut (404 = Erfolg).
 */
export async function clearDeletion(uuid: string): Promise<void> {
  held.delete(uuid);
  try {
    const sub = await currentUserSub();
    if (sub) await removeEntry(uuid, sub);
  } catch (e) {
    console.warn("Pending deletion not cleared", e);
  }
}

/**
 * IDs der vorgemerkten Löschungen des angemeldeten Nutzers, fällig oder
 * nicht, samt denen dieses Tabs: in Listen ausblenden, nicht übertragen.
 * Ein Lesefehler liefert nur die des Tabs.
 */
export async function heldDeletions(): Promise<Set<string>> {
  let entries: PendingDelete[] = [];
  try {
    entries = await ownEntries();
  } catch (e) {
    console.warn("Pending deletions not readable", e);
  }
  // Nach dem Lesen auswerten: Eine Löschung kann währenddessen begonnen haben
  return new Set([...entries.map((e) => e.uuid), ...held]);
}

/** Fällige Löschungen des angemeldeten Nutzers (Frist abgelaufen). */
export async function dueDeletions(now = Date.now()): Promise<string[]> {
  try {
    return (await ownEntries())
      .filter((e) => e.dueAt <= now)
      .map((e) => e.uuid);
  } catch (e) {
    console.warn("Pending deletions not readable", e);
    return [];
  }
}

/** Nur Tests: Zustand des Tabs verwerfen. */
export function resetPendingDeletes(): void {
  held.clear();
  chain = Promise.resolve();
}
