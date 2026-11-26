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
 * Änderungen laufen je als eine IDB-readwrite-Transaktion (`update()`,
 * W.55), damit zwei Tabs sich keinen Eintrag überschreiben; eine Kette je
 * Tab ist dafür nicht nötig (IndexedDB hält die Aufrufreihenfolge ein).
 *
 * Zusätzlich merkt sich der Tab seine Löschungen im Speicher (`held`): Sie
 * gelten auch ohne IndexedDB (privater Modus) bzw. ohne `sub`, dann nur bis
 * zum Schließen. Lese- und Schreibfehler beim Vormerken werden geschluckt
 * (die Löschung gilt im Tab); `cancelDeletion` wirft dagegen, denn ein
 * stehengebliebener Eintrag löschte beim nächsten Start trotz Rückgängig.
 */

import { get, update } from "idb-keyval";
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

/** Löschungen dieses Tabs (auch ohne IndexedDB bzw. `sub`) */
const held = new Set<string>();

function entriesOf(value: unknown): PendingDelete[] {
  return Array.isArray(value) ? (value as PendingDelete[]) : [];
}

async function readAll(): Promise<PendingDelete[]> {
  return entriesOf(await get(KEY_PENDING_DELETES));
}

/**
 * Lesen, ändern, schreiben in einer IDB-readwrite-Transaktion (`update()`,
 * W.55): auch über Tabs hinweg nacheinander, keine Änderung geht verloren.
 * `fn` ist synchron und liefert die neue Liste oder `null` (nichts ändern).
 */
async function change(
  fn: (entries: PendingDelete[]) => PendingDelete[] | null,
): Promise<void> {
  await update(
    KEY_PENDING_DELETES,
    (old: unknown) => fn(entriesOf(old)) ?? old,
  );
}

const isEntry = (e: PendingDelete, uuid: string, sub: string) =>
  e.uuid === uuid && sameUser(e.sub, sub);

/** Eintrag `uuid` des Nutzers `sub` entfernen. */
function removeEntry(uuid: string, sub: string): Promise<void> {
  return change((entries) => {
    const rest = entries.filter((e) => !isEntry(e, uuid, sub));
    return rest.length !== entries.length ? rest : null;
  });
}

/** Einträge des angemeldeten Nutzers; wirft bei Lese- oder Sitzungsfehler. */
async function ownEntries(): Promise<PendingDelete[]> {
  const sub = await currentUserSub();
  if (!sub) return [];
  const entries = await readAll();
  return entries.filter((e) => sameUser(e.sub, sub));
}

/**
 * Löschung vormerken, fällig ab `dueAt`. Wirkt sofort im Tab
 * (`heldDeletions`); dauerhaft nur mit `sub` und lesbarer IndexedDB.
 */
export async function scheduleDeletion(
  uuid: string,
  dueAt: number,
): Promise<void> {
  held.add(uuid);
  try {
    const sub = await currentUserSub();
    if (!sub) return;
    await change((entries) => [
      ...entries.filter((e) => !isEntry(e, uuid, sub)),
      { uuid, sub, dueAt },
    ]);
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

/**
 * Vorgemerkte Löschungen des Nutzers `sub`, fällig oder nicht (Abmelde-
 * Rückfrage, 12.9); wirft bei Lesefehler.
 */
export async function readPendingDeletions(
  sub: string,
): Promise<PendingDelete[]> {
  return (await readAll()).filter((e) => sameUser(e.sub, sub));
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
}
