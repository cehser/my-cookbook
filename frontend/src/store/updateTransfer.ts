/**
 * Übertragung vorgemerkter Änderungen (12.5, Konzept 12 3.1/3.2), aus
 * `store/pendingUpdates.ts` gelöst (W.77).
 *
 * Läuft im Übertragungslauf (`store/transferRun.ts`, unter dem Lock) nach
 * den Anlagen: nach `queuedAt` nacheinander, Eintrag vor jedem PUT neu lesen
 * (`prepareSend`, Muster `stillOpen`), `changeId` vor dem PUT persistieren.
 * Geschrieben wird nur über die Schreib-API der Vormerkung
 * (`changeEntry`, eine IDB-Transaktion je Schritt, synchrone
 * Änderungsfunktion).
 */

import {
  ApiError,
  ConflictError,
  isClientError,
  serverDetail,
} from "@/api/client";
import { recipeApi, type RecipeDetail } from "@/api/recipes";
import { deepCopyJSON } from "@/js/deepCopy";
import { detailToRecipe, recipeToPayload } from "@/js/recipeMapping";
import { generateUUID } from "@/js/uuid";
import {
  changeEntry,
  readPendingUpdates,
  rememberSent,
  storable,
  uuidOf,
  type PendingUpdate,
} from "@/store/pendingUpdates";

/** Höchstens so viele PUTs je Rezept und Lauf (wie bei den Anlagen). */
const MAX_UPDATES = 3;

/**
 * Stand direkt vor dem PUT (Muster `stillOpen`): `null`, wenn der Eintrag
 * fehlt oder markiert ist. Die `changeId` steht danach in `sentChangeIds`
 * (persistiert vor dem Senden).
 */
function prepareSend(sub: string, uuid: string): Promise<PendingUpdate | null> {
  return changeEntry(sub, uuid, (entry) => {
    if (!entry || entry.state) return { result: null };
    const before = entry.sentChangeIds ?? [];
    // Nicht an der Länge erkennen: Bei voller Liste fällt die älteste raus
    const changed = !before.includes(entry.changeId);
    entry.sentChangeIds = rememberSent(before, entry.changeId);
    return {
      write: changed ? "update" : undefined,
      result: deepCopyJSON(entry),
    };
  });
}

/**
 * Der Server hat `sent` (bzw. dessen `changeId`) als `detail`. Unverändert
 * (gleiche `changeId`): Eintrag weg (`done`). Inzwischen bearbeitet: neue
 * Basis aus der Antwort, `sentChangeIds` leer, Eintrag bleibt (`changed`).
 * Eintrag inzwischen entfernt: `done`.
 */
function settleSent(
  sub: string,
  sent: PendingUpdate,
  detail: RecipeDetail,
): Promise<"done" | "changed"> {
  const base = storable(detailToRecipe(detail));
  return changeEntry(sub, uuidOf(sent), (entry) => {
    if (!entry) return { result: "done" as const };
    if (entry.changeId === sent.changeId) {
      return { write: "remove", result: "done" as const };
    }
    entry.base = base;
    entry.baseRevision = detail.revision;
    entry.sentChangeIds = [];
    delete entry.baseUnknown;
    return { write: "update", result: "changed" as const };
  });
}

/**
 * 409 mit eigener früherer Revision: `current` wird Basis, `sentChangeIds`
 * leer. Die `changeId` bleibt (noch nicht geschrieben). Schutz: Gliche sie
 * der neuen Basis (409 auf genau diesen Stand; der Server antwortet dann
 * eigentlich 200, `routes/recipes.py`), bekäme der nächste PUT 422; deshalb
 * dann eine neue.
 */
function rebase(
  sub: string,
  uuid: string,
  current: RecipeDetail,
): Promise<void> {
  const base = storable(detailToRecipe(current));
  const fresh = generateUUID();
  return changeEntry(sub, uuid, (entry) => {
    if (!entry) return { result: undefined };
    entry.base = base;
    entry.baseRevision = current.revision;
    entry.sentChangeIds = [];
    delete entry.baseUnknown;
    if (entry.changeId === current.revision) entry.changeId = fresh;
    return { write: "update", result: undefined };
  });
}

/** Eintrag markieren (falls noch vorhanden). */
function mark(
  sub: string,
  uuid: string,
  patch: Pick<PendingUpdate, "state"> & Partial<PendingUpdate>,
): Promise<void> {
  return changeEntry(sub, uuid, (entry) => {
    if (!entry) return { result: undefined };
    Object.assign(entry, patch);
    return { write: "update", result: undefined };
  });
}

export interface UpdateHandlers {
  /** Zum Löschen vorgemerkt (`pendingDeletes`): nicht senden */
  held?: ReadonlySet<string>;
  /**
   * Antwort des Servers (Erfolg, 409): in Detail-Cache und, solange kein
   * Eintrag mehr offen ist, in die Liste. `settled`: Der Eintrag ist danach
   * erledigt (weg); sonst bleibt er offen und die Liste zeigt weiter ihn.
   */
  onServerVersion: (detail: RecipeDetail, settled: boolean) => void;
  /** 403: Rolle neu laden (einmal je Lauf) */
  onForbidden: () => void;
}

export interface UpdateReport {
  transferred: number;
  rejected: number;
  conflicts: number;
  gone: number;
}

/** `forbidden`: 403, zählt als `rejected` und lädt die Rolle neu */
type Outcome = keyof UpdateReport | "forbidden" | "skipped" | "outage";

/**
 * Vorgemerkte Änderungen des Nutzers `sub` übertragen (nur mit gültiger
 * Sitzung, im Übertragungslauf). Ausfall beendet den Lauf; IndexedDB-Fehler
 * werden geworfen.
 */
export async function transferUpdates(
  sub: string,
  handlers: UpdateHandlers,
): Promise<UpdateReport> {
  const report: UpdateReport = {
    transferred: 0,
    rejected: 0,
    conflicts: 0,
    gone: 0,
  };
  const listed = (await readPendingUpdates(sub))
    .filter((e) => !e.state)
    .sort((a, b) => a.queuedAt - b.queuedAt);
  let forbidden = false;
  try {
    for (const listedEntry of listed) {
      const uuid = uuidOf(listedEntry);
      if (handlers.held?.has(uuid)) continue;
      const outcome = await transferOne(sub, uuid, handlers);
      if (outcome === "outage") break;
      if (outcome === "skipped") continue;
      if (outcome === "forbidden") {
        forbidden = true;
        report.rejected++;
      } else {
        report[outcome]++;
      }
    }
  } finally {
    if (forbidden) handlers.onForbidden();
  }
  return report;
}

/** Ein Rezept übertragen (höchstens `MAX_UPDATES` PUTs). */
async function transferOne(
  sub: string,
  uuid: string,
  { onServerVersion }: UpdateHandlers,
): Promise<Outcome> {
  for (let puts = 0; puts < MAX_UPDATES; puts++) {
    const entry = await prepareSend(sub, uuid);
    if (!entry) return "skipped";
    let detail: RecipeDetail;
    try {
      detail = await recipeApi.update(uuid, {
        ...recipeToPayload(entry.recipe),
        base_revision: entry.baseRevision,
        revision: entry.changeId,
      });
    } catch (e) {
      const failed = await onFailure(sub, entry, e, onServerVersion);
      if (failed === "resend") continue;
      return failed;
    }
    const settled = await settleSent(sub, entry, detail);
    onServerVersion(detail, settled === "done");
    if (settled === "done") return "transferred";
  }
  return "skipped";
}

/**
 * Fehler eines PUT auswerten. `resend`: eigene frühere Revision auf dem
 * Server, neue Basis gesetzt.
 */
async function onFailure(
  sub: string,
  entry: PendingUpdate,
  e: unknown,
  onServerVersion: UpdateHandlers["onServerVersion"],
): Promise<Outcome | "resend"> {
  const uuid = uuidOf(entry);
  if (e instanceof ConflictError) {
    const revision = e.current.revision;
    // `revision === changeId` gibt es hier nicht: Dann antwortet der Server
    // 200 (Wiederholung, `routes/recipes.py`). Käme es doch, greift der
    // Schutz in `rebase` (die `changeId` steht schon in `sentChangeIds`).
    // Der Eintrag bleibt offen (neue Basis bzw. `conflict`)
    onServerVersion(e.current, false);
    if (entry.sentChangeIds.includes(revision)) {
      await rebase(sub, uuid, e.current);
      return "resend";
    }
    await mark(sub, uuid, {
      state: "conflict",
      server: storable(detailToRecipe(e.current)),
      serverRevision: revision,
    });
    return "conflicts";
  }
  if (!isClientError(e)) {
    console.warn("Pending update not transferred, will retry", e);
    return "outage";
  }
  const status = (e as ApiError).status;
  if (status === 404) {
    await mark(sub, uuid, { state: "gone" });
    return "gone";
  }
  const reason = serverDetail((e as ApiError).detail);
  await mark(sub, uuid, {
    state: "rejected",
    status,
    ...(typeof reason === "string" ? { reason } : {}),
  });
  return status === 403 ? "forbidden" : "rejected";
}
