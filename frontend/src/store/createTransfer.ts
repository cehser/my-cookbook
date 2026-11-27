/**
 * Übertragung vorgemerkter Rezepte (aus `store/pendingCreates.ts` gelöst,
 * W.77): Single-Flight je Tab, über Tabs unter dem Übertragungs-Lock
 * (`store/transferLock.ts`, gesichert vom Store), aufgerufen aus
 * `runTransfer` (`store/transferRun.ts`). Erst vorgemerkte Löschungen
 * (`store/pendingCreateDeletes.ts`), dann Anlagen (`createWithClientId`).
 *
 * Dazu die **Übergabe** an `pendingUpdates` (12.5): Trifft der PUT nach dem
 * Anlegen auf einen fremden Stand, wird der vorgemerkte Stand erst ein
 * `conflict`-Eintrag, danach verlässt er `pendingCreates`
 * (`handOverConflict`, Fortsetzung eines abgebrochenen Laufs in
 * `resumeHandOver`).
 */

import { createFlight } from "@/js/singleFlight";
import { ApiError } from "@/api/client";
import type { RecipeDetail } from "@/api/recipes";
import { currentUserSub } from "@/auth/session";
import { readPendingCreates, type PendingCreate } from "@/js/offlineCache";
import { createWithClientId, pushUpdate } from "@/store/createWithClientId";
import {
  deleteAfterTransfer,
  finishDeletion,
} from "@/store/pendingCreateDeletes";
import {
  isRemoving,
  markRejected,
  ownEntries,
  setTransferring,
  settle,
  stillOpen,
} from "@/store/pendingCreates";
import {
  dropPendingUpdate,
  noteCreateConflict,
  queueUpdate,
  readPendingUpdates,
} from "@/store/pendingUpdates";
import type { Recipe } from "@/types/recipe";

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

/** Single-Flight je Tab (Modulebene, in Specs je Test zurückgesetzt, W.93) */
const flight = createFlight<TransferReport>();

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
  return flight.run(() => doTransfer(handlers));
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
        !isRemoving(e.recipe.recipe_uuid) &&
        !held?.has(e.recipe.recipe_uuid),
    );
    for (const { recipe: listed } of open) {
      // Vor der Prüfung setzen: Eine Löschung danach überlässt das `DELETE`
      // diesem Lauf (`deleteOnServer`)
      setTransferring(listed.recipe_uuid);
      const outcome = await stillOpen(listed.recipe_uuid)
        .then((entry): Promise<TransferOutcome> | "skipped" => {
          if (!entry) return "skipped";
          if (sub && handingOver.has(listed.recipe_uuid)) {
            return resumeHandOver(sub, entry.recipe);
          }
          return transferOne(entry.recipe, onCreated, entry.onlyNew === true);
        })
        .finally(() => {
          setTransferring(null);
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
