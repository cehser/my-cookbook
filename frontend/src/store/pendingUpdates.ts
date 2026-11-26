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
 * Übertragung (`transferUpdates`) in `store/updateTransfer.ts` (W.77); sie
 * schreibt nur über `changeEntry`.
 */

import { get, update } from "idb-keyval";
import type { RecipeDetail } from "@/api/recipes";
import { sameUser } from "@/auth/userId";
import { deepCopyJSON } from "@/js/deepCopy";
import {
  detailToRecipe,
  IncompleteRecipeError,
  withoutListOnly,
} from "@/js/recipeMapping";
import { normalizeRecipeTimes } from "@/js/recipeTime";
import { generateUUID } from "@/js/uuid";
import type { Recipe } from "@/types/recipe";

const KEY_PENDING_UPDATES = "pendingUpdates";

/** Höchstens so viele gesendete `changeId`s merkt sich ein Eintrag. */
export const MAX_SENT_CHANGE_IDS = 5;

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

export const uuidOf = (e: PendingUpdate) => e.recipe?.recipe_uuid;

const isEntry = (e: PendingUpdate, sub: string, uuid: string) =>
  uuidOf(e) === uuid && sameUser(e.sub, sub);

/** Rezept zum Ablegen: Kopie, ohne das Kennzeichen `listOnly`. */
export const storable = (recipe: Recipe): Recipe =>
  withoutListOnly(deepCopyJSON(recipe));

interface Change<T> {
  /** Neue Liste; fehlt: nichts schreiben */
  next?: PendingUpdate[];
  result: T;
}

/**
 * Lesen, ändern, schreiben in einer Transaktion. `fn` ist synchron (ein
 * `await` beendete die Transaktion). Fehler werden geworfen, dann wird
 * nichts geschrieben. Ohne `next` schreibt `update()` trotzdem, und zwar die
 * gelesene Liste: `fn` darf die übergebenen Einträge deshalb nur ändern,
 * wenn es `next` liefert (W.85; `changeEntry` reicht dafür eine Kopie).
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

/**
 * Schreib-API für die Übertragung (`store/updateTransfer.ts`): den Eintrag
 * des Nutzers `sub` zu `uuid` (bzw. `undefined`) in einer Transaktion
 * ändern. `fn` ist synchron und ändert eine Kopie des Eintrags an Ort und
 * Stelle; `write` `update` schreibt sie, `remove` entfernt den Eintrag, ohne
 * `write` (oder ohne Eintrag) bleibt der gespeicherte Stand unverändert (W.85).
 * Kopiert wird nur der eine Eintrag, nicht die Liste.
 */
export function changeEntry<T>(
  sub: string,
  uuid: string,
  fn: (entry: PendingUpdate | undefined) => {
    write?: "update" | "remove";
    result: T;
  },
): Promise<T> {
  return change((entries) => {
    const index = entries.findIndex((e) => isEntry(e, sub, uuid));
    const entry = index < 0 ? undefined : deepCopyJSON(entries[index]);
    const { write, result } = fn(entry);
    if (!entry || !write) return { result };
    const next =
      write === "remove"
        ? entries.filter((_, i) => i !== index)
        : entries.map((e, i) => (i === index ? entry : e));
    return { next, result };
  });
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
export function rememberSent(
  sent: readonly string[],
  changeId: string,
): string[] {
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
  /** Vorgemerkte Fassung danach (nicht bei `missing`) */
  recipe?: Recipe;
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
  return queueEntry(sub, copy.recipe_uuid, () => copy, base, now, sent);
}

/**
 * Tag-Änderung an der Karte vormerken (T-B, 12.9, O12): Die Karte kennt nur
 * die Listenzeile, gesetzt werden die Tags deshalb in der vollständigen
 * Fassung, in derselben Transaktion: mit Eintrag in dessen `recipe` (Basis
 * bleibt, wie `queueUpdate`), sonst in `base.recipe` (Detail-Cache samt
 * Revision), die zugleich Basis wird. Ohne beides `missing`. Die Listenzeile
 * selbst wird nie vorgemerkt. Wirft bei IndexedDB-Fehlern.
 */
export function queueTagsEntry(
  sub: string,
  uuid: string,
  tags: readonly string[],
  base: UpdateBase | null,
  now = Date.now(),
  sent?: SentRevisions,
): Promise<QueuedUpdate> {
  if (base?.recipe.listOnly) {
    return Promise.reject(new IncompleteRecipeError());
  }
  return queueEntry(
    sub,
    uuid,
    (current) => ({ ...current, tags: [...tags] }),
    base,
    now,
    sent,
  );
}

/**
 * Gemeinsamer Ablauf von `queueUpdateEntry` und `queueTagsEntry`: `make`
 * bildet aus der vorgemerkten Fassung (mit Eintrag) bzw. der Basis (ohne)
 * die neue; synchron, sie läuft in der Transaktion.
 */
function queueEntry(
  sub: string,
  uuid: string,
  make: (current: Recipe) => Recipe,
  base: UpdateBase | null,
  now: number,
  sent: SentRevisions | undefined,
): Promise<QueuedUpdate> {
  const baseCopy = base ? storable(base.recipe) : null;
  const changeId = generateUUID();
  return change<QueuedUpdate>((entries) => {
    const entry = entries.find((e) => isEntry(e, sub, uuid));
    if (entry) {
      entry.recipe = make(entry.recipe);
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
        result: {
          outcome: "edited",
          changeId,
          state: entry.state,
          recipe: entry.recipe,
        },
      };
    }
    if (!base || !baseCopy) return { result: { outcome: "missing" } };
    const added: PendingUpdate = {
      sub,
      recipe: make(storable(baseCopy)),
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
      result: {
        outcome: "added",
        changeId: added.changeId,
        recipe: added.recipe,
      },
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
