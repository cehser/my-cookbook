/**
 * Vormerkung von Änderungen an Serverrezepten (12.5, Konzept 12 3.1).
 *
 * Je Rezept und Nutzer (`sub`) ein Eintrag mit der vollständigen Fassung
 * (`recipe`, letzter Stand) und ihrer **Basis** (`base`, `baseRevision`): die
 * Serverfassung, auf der die erste noch nicht übertragene Bearbeitung beruht.
 * Eine neue Bearbeitung ersetzt nur `recipe` und bekommt eine neue
 * `changeId` (die Revision, die der nächste PUT setzt); die Basis bleibt.
 * `sentChangeIds` hält die seit der Basis gesendeten `changeId`s (höchstens
 * `MAX_SENT_CHANGE_IDS`): Steht der Server bei einem 409 auf einer davon,
 * ging nur eine Antwort verloren, kein Konflikt (3.2).
 *
 * Aktiv seit 12.6: `saveChange` schreibt offline bzw. bei Ausfall hinein,
 * eine Bearbeitung mit offenem Eintrag ändert nur den Eintrag. Daneben
 * entstehen Einträge, wenn der PUT nach dem Anlegen eines vorgemerkten
 * Rezepts auf einen fremden Stand trifft (`noteCreateConflict`). Anzeige
 * (Überlagerung, Kennzeichen) und Entscheidungen in `store/localUpdates.ts`.
 *
 * IDB-Schlüssel `pendingUpdates`. Geschrieben wird nur über `update()`
 * (Lesen, Ändern, Schreiben in einer IDB-readwrite-Transaktion, auch über
 * Tabs hinweg nacheinander, W.55) mit synchroner Änderungsfunktion; `sub`
 * und Sitzung löst der Aufrufer vorher auf. Lese- und Schreibfehler werden
 * geworfen. Einträge anderer Nutzer sind unsichtbar und bleiben unberührt.
 *
 * Übertragung (`transferUpdates`) im Übertragungslauf (`store/transferRun.ts`,
 * unter dem Lock) nach den Anlagen: nach `queuedAt` nacheinander, Eintrag
 * vor jedem PUT neu lesen, `changeId` vor dem PUT persistieren.
 */

import { get, update } from "idb-keyval";
import {
  ApiError,
  ConflictError,
  isClientError,
  serverDetail,
} from "@/api/client";
import { recipeApi, type RecipeDetail } from "@/api/recipes";
import { sameUser } from "@/auth/userId";
import { deepCopyJSON } from "@/js/deepCopy";
import {
  detailToRecipe,
  IncompleteRecipeError,
  recipeToPayload,
  withoutListOnly,
} from "@/js/recipeMapping";
import { normalizeRecipeTimes } from "@/js/recipeTime";
import { generateUUID } from "@/js/uuid";
import type { Recipe } from "@/types/recipe";

const KEY_PENDING_UPDATES = "pendingUpdates";

/** Höchstens so viele gesendete `changeId`s merkt sich ein Eintrag. */
export const MAX_SENT_CHANGE_IDS = 5;

/** Höchstens so viele PUTs je Rezept und Lauf (wie bei den Anlagen). */
const MAX_UPDATES = 3;

/**
 * - `conflict`: Der Server hat eine fremde Fassung (`server`,
 *   `serverRevision`); eine Bearbeitung hebt das nicht auf
 * - `rejected`: 403 bzw. 4xx (`status`, `reason`); eine Bearbeitung hebt es auf
 * - `gone`: auf dem Server gelöscht (404)
 */
export type UpdateState = "conflict" | "rejected" | "gone";

export interface PendingUpdate {
  sub: string;
  /** Vollständige Fassung, letzter Stand */
  recipe: Recipe;
  /** Serverfassung beim Beginn der Bearbeitung */
  base: Recipe;
  /**
   * `base` ist nur Platzhalter, die Serverfassung war beim Vormerken
   * unbekannt; „Meine verwerfen“ holt sie vom Server (Nacharbeit 1)
   */
  baseUnknown?: true;
  /** Revision dieser Fassung */
  baseRevision: string;
  /** Revision, die der nächste PUT setzen soll */
  changeId: string;
  /** Seit `base` gesendete `changeId`s (höchstens `MAX_SENT_CHANGE_IDS`) */
  sentChangeIds: string[];
  /** Reihenfolge der Übertragung (ms seit Epoche) */
  queuedAt: number;
  state?: UpdateState;
  /** Bei `conflict`: aktuelle Serverfassung samt Revision */
  server?: Recipe;
  serverRevision?: string;
  /** Bei `rejected`: HTTP-Status und Klartext des Servers */
  status?: number;
  reason?: string;
}

/**
 * Basis einer neuen Vormerkung: Serverfassung samt Revision. `unknown`: Die
 * Fassung ist nicht bekannt (offline ohne Editor-Basis und Detail-Cache),
 * `recipe` ist dann nur Platzhalter (Nacharbeit 1).
 */
export interface UpdateBase {
  recipe: Recipe;
  revision: string;
  unknown?: boolean;
}

function entriesOf(value: unknown): PendingUpdate[] {
  if (!Array.isArray(value)) return [];
  const entries = value as PendingUpdate[];
  for (const e of entries) {
    if (e?.recipe) normalizeRecipeTimes(e.recipe);
    if (e?.base) normalizeRecipeTimes(e.base);
    if (e?.server) normalizeRecipeTimes(e.server);
  }
  return entries;
}

const uuidOf = (e: PendingUpdate) => e.recipe?.recipe_uuid;

const isEntry = (e: PendingUpdate, sub: string, uuid: string) =>
  uuidOf(e) === uuid && sameUser(e.sub, sub);

/** Rezept zum Ablegen: Kopie, ohne das Kennzeichen `listOnly`. */
const storable = (recipe: Recipe): Recipe =>
  withoutListOnly(deepCopyJSON(recipe));

interface Change<T> {
  /** Neue Liste; fehlt: nichts schreiben */
  next?: PendingUpdate[];
  result: T;
}

/**
 * Lesen, ändern, schreiben in einer Transaktion. `fn` ist synchron (ein
 * `await` beendete die Transaktion). Fehler werden geworfen, dann wird
 * nichts geschrieben.
 */
async function change<T>(
  fn: (entries: PendingUpdate[]) => Change<T>,
): Promise<T> {
  let outcome: Change<T> | undefined;
  await update(KEY_PENDING_UPDATES, (old: unknown) => {
    outcome = fn(entriesOf(old));
    return outcome.next ?? old;
  });
  return outcome!.result;
}

/** Alle Einträge, gleich welches Nutzers (Aufräumen); wirft bei Lesefehler. */
export async function readAllPendingUpdates(): Promise<PendingUpdate[]> {
  return entriesOf(await get(KEY_PENDING_UPDATES));
}

/** Einträge des Nutzers `sub`; wirft bei Lesefehler. */
export async function readPendingUpdates(
  sub: string,
): Promise<PendingUpdate[]> {
  return (await readAllPendingUpdates()).filter((e) => sameUser(e.sub, sub));
}

/** `changeId` merken, höchstens `MAX_SENT_CHANGE_IDS`, älteste fallen raus. */
function rememberSent(sent: readonly string[], changeId: string): string[] {
  if (sent.includes(changeId)) return [...sent];
  return [...sent, changeId].slice(-MAX_SENT_CHANGE_IDS);
}

/**
 * Schon gesendete Revisionen einer Bearbeitung (12.6): Ging der PUT im Editor
 * raus und kam keine Antwort (Timeout, Netzabbruch), übernimmt der Eintrag
 * dieselbe Revision als `changeId` und alle gesendeten in `sentChangeIds`.
 * Kam der PUT an, erkennt die Übertragung das (200 bzw. 409 mit eigener
 * Revision, 3.2).
 */
export interface SentRevisions {
  /** Zuletzt gesendete Revision (wird `changeId` eines neuen Eintrags) */
  changeId: string;
  /** Alle seit der Basis gesendeten, einschließlich `changeId` */
  sent: readonly string[];
}

/** Ergebnis von `queueUpdate` samt Stand des Eintrags danach. */
export interface QueuedUpdate {
  outcome: "added" | "edited" | "missing";
  /** `changeId` des Eintrags danach (nicht bei `missing`) */
  changeId?: string;
  /** Markierung danach (`conflict`, `gone` bleiben; `rejected` entfällt) */
  state?: UpdateState;
}

/**
 * Bearbeitung vormerken. Mit Eintrag: `recipe` ersetzen, neue `changeId`,
 * Basis und `sentChangeIds` bleiben (`sent` kommt hinzu); `rejected`
 * entfällt, `conflict` und `gone` bleiben (`edited`). Ohne Eintrag: neu mit
 * `base` (`added`), mit `sent` auf dessen Revisionen; ohne `base` nichts
 * (`missing`). Eine Listenzeile (`listOnly`) wird nie vorgemerkt
 * (`IncompleteRecipeError`). Wirft bei IndexedDB-Fehlern.
 */
export async function queueUpdate(
  sub: string,
  recipe: Recipe,
  base: UpdateBase | null,
  now = Date.now(),
  sent?: SentRevisions,
): Promise<"added" | "edited" | "missing"> {
  return (await queueUpdateEntry(sub, recipe, base, now, sent)).outcome;
}

/** Wie `queueUpdate`, mit `changeId` und Markierung danach (`QueuedUpdate`). */
export function queueUpdateEntry(
  sub: string,
  recipe: Recipe,
  base: UpdateBase | null,
  now = Date.now(),
  sent?: SentRevisions,
): Promise<QueuedUpdate> {
  if (recipe.listOnly || base?.recipe.listOnly) {
    return Promise.reject(new IncompleteRecipeError());
  }
  const copy = storable(recipe);
  const baseCopy = base ? storable(base.recipe) : null;
  const changeId = generateUUID();
  return change<QueuedUpdate>((entries) => {
    const entry = entries.find((e) => isEntry(e, sub, copy.recipe_uuid));
    if (entry) {
      entry.recipe = copy;
      entry.changeId = changeId;
      for (const id of sent?.sent ?? []) {
        entry.sentChangeIds = rememberSent(entry.sentChangeIds ?? [], id);
      }
      if (entry.state === "rejected") {
        delete entry.state;
        delete entry.status;
        delete entry.reason;
      }
      return {
        next: entries,
        result: { outcome: "edited", changeId, state: entry.state },
      };
    }
    if (!base || !baseCopy) return { result: { outcome: "missing" } };
    const added: PendingUpdate = {
      sub,
      recipe: copy,
      base: baseCopy,
      baseRevision: base.revision,
      changeId: sent?.changeId ?? changeId,
      ...(base.unknown ? { baseUnknown: true as const } : {}),
      sentChangeIds: sent
        ? [...sent.sent, sent.changeId]
            .filter((id, i, all) => all.indexOf(id) === i)
            .slice(-MAX_SENT_CHANGE_IDS)
        : [],
      queuedAt: now,
    };
    return {
      next: [...entries, added],
      result: { outcome: "added", changeId: added.changeId },
    };
  });
}

/** Eintrag des Nutzers zu `uuid` (Kopie) oder `null`; wirft bei Lesefehler. */
export async function readPendingUpdate(
  sub: string,
  uuid: string,
): Promise<PendingUpdate | null> {
  return (
    (await readPendingUpdates(sub)).find((e) => isEntry(e, sub, uuid)) ?? null
  );
}

/**
 * „Meine übernehmen“ bei `conflict` (12.6): Die Serverfassung wird Basis
 * (`base`, `baseRevision` = `serverRevision`), die Markierung entfällt, neue
 * `changeId`; die nächste Übertragung sendet den eigenen Stand gegen sie.
 * `false`, wenn kein `conflict`-Eintrag (mehr) besteht.
 */
export function acceptMine(sub: string, uuid: string): Promise<boolean> {
  const changeId = generateUUID();
  return change((entries) => {
    const entry = entries.find((e) => isEntry(e, sub, uuid));
    if (entry?.state !== "conflict" || !entry.server || !entry.serverRevision) {
      return { result: false };
    }
    entry.base = entry.server;
    entry.baseRevision = entry.serverRevision;
    delete entry.baseUnknown;
    entry.changeId = changeId;
    entry.sentChangeIds = [];
    delete entry.state;
    delete entry.server;
    delete entry.serverRevision;
    return { next: entries, result: true };
  });
}

/**
 * PUT nach dem Anlegen traf auf einen fremden Stand (409, `pendingCreates`):
 * Der lokale Stand `recipe` wird ein `conflict`-Eintrag. Basis ist die
 * Fassung, gegen die der PUT ging (`base`, Antwort von POST bzw. GET, deren
 * Inhalt der zuvor gesendete Stand ist), `current` die aktuelle des Servers.
 * Ersetzt einen vorhandenen Eintrag. Wirft bei IndexedDB-Fehlern.
 */
export function noteCreateConflict(
  sub: string,
  recipe: Recipe,
  base: RecipeDetail,
  current: RecipeDetail,
  now = Date.now(),
): Promise<void> {
  const entry: PendingUpdate = {
    sub,
    recipe: storable(recipe),
    base: storable(detailToRecipe(base)),
    baseRevision: base.revision,
    changeId: generateUUID(),
    sentChangeIds: [],
    queuedAt: now,
    state: "conflict",
    server: storable(detailToRecipe(current)),
    serverRevision: current.revision,
  };
  return change((entries) => ({
    next: [
      ...entries.filter((e) => !isEntry(e, sub, recipe.recipe_uuid)),
      entry,
    ],
    result: undefined,
  }));
}

/**
 * Eintrag des Nutzers zu `uuid` entfernen (gelöscht, verworfen). Mit
 * `onlyState` nur, wenn er (noch) diese Markierung trägt (Nacharbeit 1:
 * „Wieder anlegen“ darf einen inzwischen entstandenen Konflikt nicht
 * verwerfen). Liefert, ob entfernt wurde.
 */
export function dropPendingUpdate(
  sub: string,
  uuid: string,
  onlyState?: UpdateState,
): Promise<boolean> {
  return change((entries) => {
    const rest = entries.filter(
      (e) =>
        !isEntry(e, sub, uuid) ||
        (onlyState !== undefined && e.state !== onlyState),
    );
    const dropped = rest.length !== entries.length;
    return { next: dropped ? rest : undefined, result: dropped };
  });
}

/**
 * Verwaiste Einträge des Nutzers (Rezept auf dem Server unbekannt, beim
 * Aufräumen) als `gone` markieren statt löschen (PO 2026-11-24): Der Inhalt
 * bleibt, der Nutzer entscheidet (12.6: Wieder anlegen / Verwerfen). Liefert
 * die Zahl neu markierter Einträge.
 */
export function markOrphanedGone(
  sub: string,
  uuids: ReadonlySet<string>,
): Promise<number> {
  return change((entries) => {
    let marked = 0;
    for (const e of entries) {
      if (!uuids.has(uuidOf(e)) || !sameUser(e.sub, sub)) continue;
      if (e.state === "gone") continue;
      e.state = "gone";
      delete e.server;
      delete e.serverRevision;
      delete e.status;
      delete e.reason;
      marked++;
    }
    return { next: marked > 0 ? entries : undefined, result: marked };
  });
}

// --- Übertragung ---

/**
 * Stand direkt vor dem PUT (Muster `stillOpen`): `null`, wenn der Eintrag
 * fehlt oder markiert ist. Die `changeId` steht danach in `sentChangeIds`
 * (persistiert vor dem Senden).
 */
function prepareSend(sub: string, uuid: string): Promise<PendingUpdate | null> {
  return change((entries) => {
    const entry = entries.find((e) => isEntry(e, sub, uuid));
    if (!entry || entry.state) return { result: null };
    const sent = rememberSent(entry.sentChangeIds ?? [], entry.changeId);
    const changed = sent.length !== (entry.sentChangeIds ?? []).length;
    entry.sentChangeIds = sent;
    return {
      next: changed ? entries : undefined,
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
  return change((entries) => {
    const entry = entries.find((e) => isEntry(e, sub, uuidOf(sent)));
    if (!entry) return { result: "done" as const };
    if (entry.changeId === sent.changeId) {
      return {
        next: entries.filter((e) => e !== entry),
        result: "done" as const,
      };
    }
    entry.base = base;
    entry.baseRevision = detail.revision;
    entry.sentChangeIds = [];
    delete entry.baseUnknown;
    return { next: entries, result: "changed" as const };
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
  return change((entries) => {
    const entry = entries.find((e) => isEntry(e, sub, uuid));
    if (!entry) return { result: undefined };
    entry.base = base;
    entry.baseRevision = current.revision;
    entry.sentChangeIds = [];
    delete entry.baseUnknown;
    if (entry.changeId === current.revision) entry.changeId = fresh;
    return { next: entries, result: undefined };
  });
}

/** Eintrag markieren (falls noch vorhanden). */
function mark(
  sub: string,
  uuid: string,
  patch: Pick<PendingUpdate, "state"> & Partial<PendingUpdate>,
): Promise<void> {
  return change((entries) => {
    const entry = entries.find((e) => isEntry(e, sub, uuid));
    if (!entry) return { result: undefined };
    Object.assign(entry, patch);
    return { next: entries, result: undefined };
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
