/**
 * Aufräumen der IndexedDB beim Start (W.53), einmal je Seitenaufruf im
 * Leerlauf, nach dem ersten Laden mit bekanntem `sub` (`recipeStore.loadAllOnce`).
 *
 * - Altbestand `recipe_pictures` (Bild-Altsystem vor 7.1, entfernt mit W.52)
 *   wird gelöscht.
 * - **Entwurfsfotos** (`draftImages:<sub>:<uuid>`) des Nutzers ohne Entwurf in
 *   localStorage (`draft:<sub>:<uuid>` bzw. Altschlüssel `draft:<uuid>`)
 *   entfallen, wenn sie älter als `DRAFT_IMAGE_MIN_AGE_MS` sind oder keinen
 *   Zeitpunkt tragen (vor W.53): Ein anderer Tab kann die Fotos schon
 *   geschrieben haben, den Entwurf aber noch nicht.
 * - **Upload-Vormerkungen** (`imageUploads:<sub>:<uuid>`) des Nutzers nur nach
 *   einer Rezeptliste aus der API, in der Reihe der Upload-Läufe
 *   (`afterUploads`). Bleiben: Rezept in der Liste, zum Löschen vorgemerkt
 *   (Rückgängig möglich) oder in der Vormerkung (auch die anderer Nutzer).
 *   Entfallen: Vormerkung als gelöscht oder fremd markiert (wird nie
 *   hochgeladen), sonst nur, wenn der Server das Rezept nicht kennt (404).
 *   Die Rückfrage beim Server schließt die Lücke zu einer Übertragung in
 *   einem anderen Tab, die die Liste dieses Tabs nicht kennt. Gelesen wird
 *   in der Reihenfolge Upload-Vormerkungen → Vormerkung → Liste (siehe
 *   `cleanupUploads`): Ein währenddessen lokal angelegtes Rezept samt Fotos
 *   bleibt so unberührt, ein inzwischen übertragenes hat der Server schon.
 *   Gelöscht wird der tatsächlich gefundene Schlüssel.
 *
 * Einträge anderer Nutzer bleiben unberührt. Jeder Fehler (IndexedDB, Netz)
 * bleibt still: Was nicht sicher verwaist ist, bleibt liegen.
 */

import { del } from "idb-keyval";
import { deleteStoredImages, listStoredImages } from "@/js/draftImages";
import { readPendingCreates } from "@/js/offlineCache";
import { sameUser } from "@/auth/userId";
import { DRAFT_PREFIX } from "@/composables/useDraft";
import { afterUploads } from "@/store/imageUploads";
import { isForeign } from "@/store/pendingCreates";
import { heldDeletions } from "@/store/pendingDeletes";
import { serverCreator } from "@/store/serverCreator";

/** Jüngere Entwurfsfotos bleiben, auch ohne Entwurf (anderer Tab schreibt). */
export const DRAFT_IMAGE_MIN_AGE_MS = 10 * 60 * 1000;

/** Altschlüssel des Bild-Altsystems (vor 7.1). */
export const LEGACY_PICTURES_KEY = "recipe_pictures";

export interface CleanupContext {
  /** `sub` des angemeldeten Nutzers */
  sub: string;
  /** Stammt die Rezeptliste aus der API? Sonst keine Upload-Vormerkungen. */
  listFromApi: boolean;
  /** IDs der Rezepte in der Liste, zum Zeitpunkt des Aufrufs gelesen */
  recipeIds: () => Iterable<string>;
}

export interface CleanupReport {
  draftImages: number;
  uploads: number;
}

/** UUIDs der Entwürfe des Nutzers samt Altschlüsseln (für alle sichtbar). */
function draftUuids(sub: string): Set<string> {
  const uuids = new Set<string>();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(DRAFT_PREFIX)) continue;
    const rest = key.slice(DRAFT_PREFIX.length);
    const sep = rest.lastIndexOf(":");
    if (sep < 0) uuids.add(rest);
    else if (sameUser(rest.slice(0, sep), sub)) uuids.add(rest.slice(sep + 1));
  }
  return uuids;
}

async function cleanupDraftImages(sub: string, now: number): Promise<number> {
  const stored = await listStoredImages("draft", sub);
  const drafts = draftUuids(sub);
  let removed = 0;
  for (const info of stored) {
    if (drafts.has(info.uuid)) continue;
    const { savedAt } = info;
    if (savedAt !== undefined && now - savedAt < DRAFT_IMAGE_MIN_AGE_MS) {
      continue;
    }
    await deleteStoredImages(info);
    removed++;
  }
  return removed;
}

async function cleanupUploads(ctx: CleanupContext): Promise<number> {
  // Reihenfolge: Upload-Vormerkungen, dann Vormerkung der Rezepte, dann
  // Liste. Ein lokal angelegtes Rezept steht vor seinen Fotos in der
  // Vormerkung (`addPending` vor `queueImageUploads`); jede hier gelesene
  // Upload-Vormerkung findet ihr Rezept also in der danach gelesenen
  // Vormerkung, sonst ist es übertragen (Liste bzw. Server). Später
  // geschriebene Upload-Vormerkungen sieht dieser Lauf nicht.
  const queued = await listStoredImages("upload", ctx.sub);
  // wirft bei Lesefehler, dann bleibt alles liegen
  const pending = await readPendingCreates();
  const held = await heldDeletions();
  const listed = new Set(ctx.recipeIds());
  let removed = 0;
  for (const info of queued) {
    const { uuid } = info;
    if (listed.has(uuid) || held.has(uuid)) continue;
    const entries = pending.filter((e) => e.recipe?.recipe_uuid === uuid);
    if (entries.length > 0) {
      const own = entries.find((e) => sameUser(e.sub, ctx.sub));
      const dead = own && (own.deleted === true || isForeign(own));
      if (!dead) continue;
    } else {
      try {
        if ((await serverCreator(uuid)) !== "missing") continue;
      } catch {
        continue; // Ausfall: nicht entscheidbar
      }
    }
    await deleteStoredImages(info);
    removed++;
  }
  return removed;
}

/**
 * Einmal aufräumen; Fehler bleiben still (Bericht zählt nur Gelöschtes).
 * `base: false` lässt Altbestand und Entwurfsfotos aus (schon erledigt).
 */
export async function cleanupIdb(
  ctx: CleanupContext,
  { base = true, now = Date.now() }: { base?: boolean; now?: number } = {},
): Promise<CleanupReport> {
  const report: CleanupReport = { draftImages: 0, uploads: 0 };
  if (base) {
    try {
      await del(LEGACY_PICTURES_KEY);
    } catch (e) {
      console.warn("[IdbCleanup] recipe_pictures nicht löschbar", e);
    }
    try {
      report.draftImages = await cleanupDraftImages(ctx.sub, now);
    } catch (e) {
      console.warn("[IdbCleanup] Entwurfsfotos nicht aufgeräumt", e);
    }
  }
  if (ctx.listFromApi) {
    try {
      report.uploads = await afterUploads(() => cleanupUploads(ctx));
    } catch (e) {
      console.warn("[IdbCleanup] Upload-Vormerkung nicht aufgeräumt", e);
    }
  }
  return report;
}

let baseDone = false;
let uploadsDone = false;

/** Im Leerlauf ausführen; ohne `requestIdleCallback` (Safari) per Timeout. */
function whenIdle(fn: () => void): void {
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(fn, { timeout: 5000 });
  } else {
    setTimeout(fn, 1000);
  }
}

/**
 * Aufräumen für diesen Seitenaufruf vormerken, jeden Teil höchstens einmal:
 * Altbestand und Entwurfsfotos beim ersten Aufruf, die Upload-Vormerkung beim
 * ersten Aufruf mit Liste aus der API (Start offline: später). Liefert das
 * Ergebnis (für Tests) oder `null`, wenn nichts mehr zu tun ist; die
 * Oberfläche wartet nicht darauf.
 */
export function scheduleIdbCleanup(
  ctx: CleanupContext,
): Promise<CleanupReport> | null {
  const base = !baseDone;
  const uploads = ctx.listFromApi && !uploadsDone;
  if (!base && !uploads) return null;
  baseDone = true;
  if (uploads) uploadsDone = true;
  return new Promise((resolve) => {
    whenIdle(
      () =>
        void cleanupIdb({ ...ctx, listFromApi: uploads }, { base }).then(
          resolve,
        ),
    );
  });
}

/** Nur Tests: nächster Aufruf von `scheduleIdbCleanup` plant erneut. */
export function resetIdbCleanup(): void {
  baseDone = false;
  uploadsDone = false;
}
