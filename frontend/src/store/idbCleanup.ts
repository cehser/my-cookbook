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
 *   geschrieben haben, den Entwurf aber noch nicht. Ebenso die **Basis** des
 *   Entwurfs (`draftBase:<sub>:<uuid>`, 12.4).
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
 * - **Favoriten-Vormerkungen** (`pendingFavorites`, W.54) des Nutzers nach
 *   denselben Regeln wie die Upload-Vormerkungen (nur nach einer Liste aus
 *   der API, gleiche Lesereihenfolge), aber nicht in der Reihe der Uploads.
 * - Eine **vorgemerkte Änderung** (`pendingUpdates`, 12.5, gleich welches
 *   Nutzers und Zustands, auch `gone`) hält Upload- und Favoriten-Vormerkung
 *   sowie das Detail. Verwaiste Änderungen des Nutzers selbst werden nach
 *   denselben Regeln `gone`, nie gelöscht.
 * - **Detail-Einträge** (`recipe:<uuid>`, 12.3) nach denselben Regeln; sie
 *   bleiben zusätzlich, solange irgendein Nutzer einen Entwurf,
 *   Entwurfsfotos oder eine Upload-Vormerkung zu dem Rezept hat.
 *
 * Einträge anderer Nutzer bleiben unberührt. Jeder Fehler (IndexedDB, Netz)
 * bleibt still: Was nicht sicher verwaist ist, bleibt liegen.
 */

import { del } from "idb-keyval";
import {
  deleteStoredImages,
  listStoredImages,
  storedImageRecipeIds,
} from "@/js/draftImages";
import {
  deleteRecipeDetail,
  listRecipeDetailIds,
  readPendingCreates,
} from "@/js/offlineCache";
import { sameUser } from "@/auth/userId";
import { deleteStoredBase, listDraftBases } from "@/js/draftBase";
import { DRAFT_PREFIX } from "@/composables/useDraft";
import { afterUploads } from "@/store/imageUploads";
import { isForeign } from "@/store/pendingCreates";
import { heldDeletions } from "@/store/pendingDeletes";
import {
  markOrphanedGone,
  readAllPendingUpdates,
  readPendingUpdates,
} from "@/store/pendingUpdates";
import {
  dropPendingFavorites,
  readPendingFavorites,
} from "@/store/pendingFavorites";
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
  draftBases: number;
  uploads: number;
  favorites: number;
  /** Vorgemerkte Änderungen (12.5) */
  updates: number;
  details: number;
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

/**
 * Einträge zu einem Entwurf (Fotos, Basis), deren Entwurf fehlt: gelöscht,
 * wenn älter als `DRAFT_IMAGE_MIN_AGE_MS` oder ohne Zeitpunkt.
 */
async function cleanupWithoutDraft<
  T extends { uuid: string; savedAt?: number },
>(
  stored: T[],
  sub: string,
  now: number,
  remove: (info: T) => Promise<void>,
): Promise<number> {
  const drafts = draftUuids(sub);
  let removed = 0;
  for (const info of stored) {
    if (drafts.has(info.uuid)) continue;
    const { savedAt } = info;
    if (savedAt !== undefined && now - savedAt < DRAFT_IMAGE_MIN_AGE_MS) {
      continue;
    }
    await remove(info);
    removed++;
  }
  return removed;
}

async function cleanupDraftImages(sub: string, now: number): Promise<number> {
  const stored = await listStoredImages("draft", sub);
  return cleanupWithoutDraft(stored, sub, now, deleteStoredImages);
}

/** Basen (12.4, `draftBase:`) nach denselben Regeln wie die Entwurfsfotos. */
async function cleanupDraftBases(sub: string, now: number): Promise<number> {
  const stored = await listDraftBases(sub);
  return cleanupWithoutDraft(stored, sub, now, deleteStoredBase);
}

/**
 * Bekannte Rezepte, gelesen in der Reihenfolge Vormerkung → vorgemerkte
 * Änderungen → Löschungen → Liste (nach den zu prüfenden Einträgen). Wirft,
 * wenn eine der Vormerkungen nicht lesbar ist; dann bleibt alles liegen.
 * `updates`: Rezepte mit vorgemerkter Änderung (12.5) gleich welches
 * Nutzers und Zustands (auch `conflict`, `gone`, `rejected`).
 */
async function knownRecipes(ctx: CleanupContext) {
  const pending = await readPendingCreates();
  const updates = new Set(
    (await readAllPendingUpdates()).map((e) => e.recipe?.recipe_uuid),
  );
  const held = await heldDeletions();
  const listed = new Set(ctx.recipeIds());
  return { pending, updates, held, listed };
}

type Known = Awaited<ReturnType<typeof knownRecipes>>;

/**
 * Gehört die Vormerkung zu einem Rezept, das es nicht (mehr) gibt? Nein,
 * wenn es in der Liste, zum Löschen vorgemerkt, (nicht tot) in der
 * Vormerkung oder mit vorgemerkter Änderung steht; sonst ja, wenn der Server
 * es nicht kennt (404). Ausfall: nicht entscheidbar, nein.
 */
async function isOrphan(
  uuid: string,
  sub: string,
  { pending, updates, held, listed }: Known,
): Promise<boolean> {
  if (listed.has(uuid) || held.has(uuid)) return false;
  const entries = pending.filter((e) => e.recipe?.recipe_uuid === uuid);
  if (entries.length > 0) {
    const own = entries.find((e) => sameUser(e.sub, sub));
    return !!own && (own.deleted === true || isForeign(own));
  }
  if (updates.has(uuid)) return false;
  try {
    return (await serverCreator(uuid)) === "missing";
  } catch {
    return false;
  }
}

async function cleanupUploads(ctx: CleanupContext): Promise<number> {
  // Reihenfolge: Upload-Vormerkungen, dann Vormerkung der Rezepte, dann
  // Liste. Ein lokal angelegtes Rezept steht vor seinen Fotos in der
  // Vormerkung (`addPending` vor `queueImageUploads`); jede hier gelesene
  // Upload-Vormerkung findet ihr Rezept also in der danach gelesenen
  // Vormerkung, sonst ist es übertragen (Liste bzw. Server). Später
  // geschriebene Upload-Vormerkungen sieht dieser Lauf nicht.
  const queued = await listStoredImages("upload", ctx.sub);
  const known = await knownRecipes(ctx);
  let removed = 0;
  for (const info of queued) {
    if (!(await isOrphan(info.uuid, ctx.sub, known))) continue;
    await deleteStoredImages(info);
    removed++;
  }
  return removed;
}

/**
 * Favoriten-Vormerkungen (W.54) zu Rezepten, die es nicht gibt. Gleiche
 * Reihenfolge wie bei den Uploads: Einen Stern gibt es nur an einem Rezept,
 * das schon in Liste oder Vormerkung steht.
 */
async function cleanupFavorites(ctx: CleanupContext): Promise<number> {
  const queued = await readPendingFavorites(ctx.sub);
  if (queued.length === 0) return 0;
  const known = await knownRecipes(ctx);
  const orphans = new Set<string>();
  for (const { uuid } of queued) {
    if (await isOrphan(uuid, ctx.sub, known)) orphans.add(uuid);
  }
  if (orphans.size > 0) await dropPendingFavorites(ctx.sub, orphans);
  return orphans.size;
}

/**
 * Vorgemerkte Änderungen (12.5) des Nutzers zu Rezepten, die es nicht gibt
 * (`isOrphan` ohne die Änderungen selbst), werden `gone`, nie gelöscht (PO
 * 2026-11-24): Aufräumen verwirft keine lokalen Inhalte, der Nutzer
 * entscheidet (12.6). Schon `gone` bleibt unberührt.
 */
async function cleanupUpdates(ctx: CleanupContext): Promise<number> {
  const queued = (await readPendingUpdates(ctx.sub)).filter(
    (e) => e.state !== "gone",
  );
  if (queued.length === 0) return 0;
  const known: Known = { ...(await knownRecipes(ctx)), updates: new Set() };
  const orphans = new Set<string>();
  for (const { recipe } of queued) {
    if (await isOrphan(recipe.recipe_uuid, ctx.sub, known)) {
      orphans.add(recipe.recipe_uuid);
    }
  }
  return orphans.size > 0 ? markOrphanedGone(ctx.sub, orphans) : 0;
}

/** UUIDs aller Entwürfe in localStorage, gleich welches Nutzers. */
function allDraftUuids(): Set<string> {
  const uuids = new Set<string>();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(DRAFT_PREFIX)) {
      uuids.add(key.slice(key.lastIndexOf(":") + 1));
    }
  }
  return uuids;
}

/**
 * Detail-Einträge (`recipe:<uuid>`, 12.3) zu Rezepten, die es nicht mehr
 * gibt. Bleiben: Entwurf, Entwurfsfotos oder Upload-Vormerkung (alle
 * Nutzer; das Detail ist die mögliche Basis, O17), sonst wie `isOrphan`.
 * Reihenfolge: Detail-Einträge → Entwürfe und Fotos → Vormerkung →
 * Löschungen → Liste.
 */
async function cleanupDetails(ctx: CleanupContext): Promise<number> {
  const cached = await listRecipeDetailIds();
  if (cached.length === 0) return 0;
  const drafts = allDraftUuids();
  const images = await storedImageRecipeIds();
  const known = await knownRecipes(ctx);
  let removed = 0;
  for (const uuid of cached) {
    if (drafts.has(uuid) || images.has(uuid)) continue;
    if (!(await isOrphan(uuid, ctx.sub, known))) continue;
    await deleteRecipeDetail(uuid);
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
  const report: CleanupReport = {
    draftImages: 0,
    draftBases: 0,
    uploads: 0,
    favorites: 0,
    updates: 0,
    details: 0,
  };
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
    try {
      report.draftBases = await cleanupDraftBases(ctx.sub, now);
    } catch (e) {
      console.warn("[IdbCleanup] Entwurfsbasen nicht aufgeräumt", e);
    }
  }
  if (ctx.listFromApi) {
    try {
      report.uploads = await afterUploads(() => cleanupUploads(ctx));
    } catch (e) {
      console.warn("[IdbCleanup] Upload-Vormerkung nicht aufgeräumt", e);
    }
    try {
      report.favorites = await cleanupFavorites(ctx);
    } catch (e) {
      console.warn("[IdbCleanup] Favoriten-Vormerkung nicht aufgeräumt", e);
    }
    try {
      report.updates = await cleanupUpdates(ctx);
    } catch (e) {
      console.warn("[IdbCleanup] Änderungs-Vormerkung nicht aufgeräumt", e);
    }
    try {
      report.details = await cleanupDetails(ctx);
    } catch (e) {
      console.warn("[IdbCleanup] Detail-Cache nicht aufgeräumt", e);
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
