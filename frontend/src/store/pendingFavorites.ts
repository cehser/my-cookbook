/**
 * Vormerkung von Favoriten (W.54).
 *
 * Der Stern wirkt sofort im Store. Damit ein offline (bzw. bei Ausfall)
 * gesetzter oder entfernter Stern nicht verloren geht, steht je Rezept der
 * zuletzt gewünschte Zustand (`add`/`remove`) mit dem `sub` des Nutzers in
 * `pendingFavorites` (IndexedDB), bis der Server ihn hat. „Letzter Zustand
 * gewinnt“: Ein neuer Stern ersetzt den Eintrag. Erfolg und Ablehnung (4xx,
 * 404 = Rezept weg) beenden den Eintrag, Ausfall (offline, Timeout, 5xx,
 * 401) lässt ihn stehen. Einträge anderer Nutzer bleiben unberührt; beim
 * Logout bleibt die Vormerkung beim `sub` (wie `pendingCreates`).
 *
 * Geschrieben wird nur über `update()` (Lesen und Schreiben in einer
 * IDB-readwrite-Transaktion, auch über Tabs hinweg nacheinander), mit
 * synchroner Änderungsfunktion. Lese- und Schreibfehler werden geworfen.
 * Gesendet wird je Tab nacheinander (`inOrder`), damit sich `POST` und
 * `DELETE` desselben Sterns nicht überholen; vor dem Senden wird der Eintrag
 * in der Reihe neu gelesen, gesendet wird sein aktueller Zustand (beim
 * sofortigen Senden wie im Übertragungslauf), ohne Eintrag nichts.
 */

import { get, update } from "idb-keyval";
import { isClientError } from "@/api/client";
import { favoritesApi } from "@/api/favorites";
import { sameUser } from "@/auth/userId";
import { onTestReset } from "@/js/testReset";

const KEY_PENDING_FAVORITES = "pendingFavorites";

export type FavoriteAction = "add" | "remove";

export interface PendingFavorite {
  uuid: string;
  sub: string;
  action: FavoriteAction;
}

function entriesOf(value: unknown): PendingFavorite[] {
  return Array.isArray(value) ? (value as PendingFavorite[]) : [];
}

const isEntry = (e: PendingFavorite, sub: string, uuid: string) =>
  e.uuid === uuid && sameUser(e.sub, sub);

/**
 * Lesen, ändern, schreiben in einer Transaktion. `change` ist synchron und
 * liefert die neue Liste oder `null` (nichts ändern).
 */
async function change(
  fn: (entries: PendingFavorite[]) => PendingFavorite[] | null,
): Promise<void> {
  await update(KEY_PENDING_FAVORITES, (old: unknown) => {
    const next = fn(entriesOf(old));
    return next ?? old;
  });
}

/** Vorgemerkte Favoriten des Nutzers `sub`; wirft bei Lesefehler. */
export async function readPendingFavorites(
  sub: string,
): Promise<PendingFavorite[]> {
  const entries = entriesOf(await get(KEY_PENDING_FAVORITES));
  return entries.filter((e) => sameUser(e.sub, sub));
}

/** Gewünschten Zustand vormerken (ersetzt einen früheren). */
export function noteFavorite(
  sub: string,
  uuid: string,
  action: FavoriteAction,
): Promise<void> {
  return change((entries) => [
    ...entries.filter((e) => !isEntry(e, sub, uuid)),
    { uuid, sub, action },
  ]);
}

/** Erledigt: nur entfernen, wenn der Eintrag noch `action` will. */
function settleFavorite(
  sub: string,
  uuid: string,
  action: FavoriteAction,
): Promise<void> {
  return change((entries) => {
    const rest = entries.filter(
      (e) => !(isEntry(e, sub, uuid) && e.action === action),
    );
    return rest.length === entries.length ? null : rest;
  });
}

/** Einträge des Nutzers zu diesen Rezepten entfernen (Aufräumen). */
export function dropPendingFavorites(
  sub: string,
  uuids: ReadonlySet<string>,
): Promise<void> {
  return change((entries) => {
    const rest = entries.filter(
      (e) => !(uuids.has(e.uuid) && sameUser(e.sub, sub)),
    );
    return rest.length === entries.length ? null : rest;
  });
}

/** Serverliste bzw. Cache mit den offenen Vormerkungen überlagern. */
export function withPendingFavorites(
  favorites: readonly string[],
  pending: readonly PendingFavorite[],
): string[] {
  const wanted = new Map(pending.map((p) => [p.uuid, p.action]));
  const result = favorites.filter((id) => wanted.get(id) !== "remove");
  for (const [uuid, action] of wanted) {
    if (action === "add" && !result.includes(uuid)) result.push(uuid);
  }
  return result;
}

let sending: Promise<unknown> = Promise.resolve();

/** Anfragen dieses Tabs nacheinander: Antworten überholen sich nicht. */
function inOrder<T>(fn: () => Promise<T>): Promise<T> {
  const run = sending.then(fn, fn);
  sending = run.catch(() => undefined);
  return run;
}

/** `done`: erledigt bzw. abgelehnt, `outage`: bleibt vorgemerkt. */
export type SendResult = "done" | "outage";

async function send(
  sub: string | null,
  uuid: string,
  action: FavoriteAction,
): Promise<SendResult> {
  try {
    if (action === "add") await favoritesApi.add(uuid);
    else await favoritesApi.remove(uuid);
  } catch (e) {
    if (!isClientError(e)) {
      console.warn("Favorite not transferred, will retry", e);
      return "outage";
    }
    // 404: Rezept weg; übrige 4xx: eine Wiederholung hülfe nicht
    console.warn("Favorite rejected, dropped", e);
  }
  if (sub) await settleFavorite(sub, uuid, action);
  return "done";
}

/** Aktuell vorgemerkter Zustand von `uuid`, `null` ohne Eintrag. */
async function currentAction(
  sub: string,
  uuid: string,
): Promise<FavoriteAction | null> {
  const entry = (await readPendingFavorites(sub)).find((e) => e.uuid === uuid);
  return entry?.action ?? null;
}

/**
 * Stern sofort senden (nur mit gültiger Sitzung aufrufen). Mit `sub` muss
 * die Vormerkung vorher geschrieben sein: Gesendet wird in der Reihe
 * (`inOrder`) ihr **aktueller** Zustand, nicht `action` (ein späterer Stern
 * kann seinen Aufruf überholt haben); ohne Eintrag nichts (`null`, schon
 * erledigt). Der Eintrag entfällt nach Erfolg bzw. Ablehnung. Ohne `sub`
 * bzw. bei nicht lesbarer Vormerkung wird `action` nur gesendet. Wirft nur,
 * wenn der erledigte Eintrag nicht entfernt werden kann.
 */
export function sendFavorite(
  sub: string | null,
  uuid: string,
  action: FavoriteAction,
): Promise<SendResult | null> {
  return inOrder(async () => {
    if (!sub) return send(null, uuid, action);
    let current: FavoriteAction | null;
    try {
      current = await currentAction(sub, uuid);
    } catch (e) {
      console.warn("Pending favorites not readable, sending as tapped", e);
      return send(null, uuid, action);
    }
    return current ? send(sub, uuid, current) : null;
  });
}

/**
 * Vorgemerkte Favoriten des Nutzers übertragen (nur mit gültiger Sitzung,
 * im Übertragungslauf). Rezepte in `wait` (vorgemerkt, noch nicht angelegt
 * bzw. gelöscht) warten. Je Eintrag wird der aktuelle Stand neu gelesen.
 * Ausfall beendet den Lauf. Liefert die Zahl erledigter Einträge; wirft
 * bei IndexedDB-Fehlern.
 */
export async function transferFavorites(
  sub: string,
  wait: ReadonlySet<string>,
): Promise<number> {
  const listed = await readPendingFavorites(sub);
  let done = 0;
  for (const { uuid } of listed) {
    if (wait.has(uuid)) continue;
    const result = await inOrder(async (): Promise<SendResult | null> => {
      const current = await currentAction(sub, uuid);
      return current ? send(sub, uuid, current) : null;
    });
    if (result === "outage") break;
    if (result === "done") done++;
  }
  return done;
}

/** Nur Tests: Zustand des Tabs verwerfen. */
export function resetPendingFavorites(): void {
  sending = Promise.resolve();
}
onTestReset(resetPendingFavorites);
