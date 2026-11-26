/**
 * Lauf der Übertragung vorgemerkter Daten (`recipeStore.transferPending`).
 *
 * Reihenfolge: fällige Löschungen, Anlagen (ohne die zum Löschen
 * vorgemerkten), Änderungen (12.5, ebenso ohne die zum Löschen
 * vorgemerkten), Favoriten, Fotos. Der Lauf steht unter dem
 * Übertragungs-Lock (`store/transferLock.ts`); das sichert der Store
 * (`transferPending` → `withTransferLock` → `transferPendingLocked`), nicht
 * dieses Modul. Neue Übertragungsschritte gehören in `runTransfer`.
 *
 * Der Store reicht Zustand und Rückrufe über `TransferHost` herein (wie
 * `DeleteHost` in `store/scheduledDeletes.ts`); Änderungen, Favoriten und
 * Fotos laufen über seine Aktionen, damit sie auch einzeln aufrufbar bleiben.
 */

import type { RecipeDetail } from "@/api/recipes";
import { transferPending, type TransferReport } from "@/store/createTransfer";
import { listPending, readPending } from "@/store/pendingCreates";
import { heldDeletions } from "@/store/pendingDeletes";
import { transferFavorites } from "@/store/pendingFavorites";
import { readPendingUpdates } from "@/store/pendingUpdates";
import {
  transferUpdates,
  type UpdateHandlers,
  type UpdateReport,
} from "@/store/updateTransfer";
import {
  uploadQueuedImages,
  type ImageUploadHandlers,
  type ImageUploadReport,
} from "@/store/imageUploads";
import type { Recipe } from "@/types/recipe";

export interface TransferHost {
  /** Abgelaufene Löschungen senden (`recipeStore.flushDueDeletes`) */
  flushDueDeletes: () => Promise<void>;
  /** Vom Backend angelegtes Rezept übernehmen */
  onCreated: (detail: RecipeDetail) => void;
  /** Etwas übertragen oder abgelehnt: Bericht für den Toast */
  onTransferReport: (report: TransferReport) => void;
  /** Vormerk-IDs neu setzen (nach Ablehnungen) */
  notePending: (
    pending: readonly { recipe: Recipe; rejected?: number }[],
  ) => void;
  /** `recipeStore.transferUpdates` (12.5) */
  transferUpdates: () => Promise<void>;
  /** `recipeStore.transferFavorites` */
  transferFavorites: () => Promise<void>;
  /** `recipeStore.uploadQueuedImages` */
  uploadQueuedImages: () => Promise<ImageUploadReport>;
  /** Fotos verworfen: Bericht für den Toast */
  onImageUploadReport: (report: ImageUploadReport) => void;
}

/** Ein Lauf der Übertragung; nur unter dem Übertragungs-Lock aufrufen. */
export async function runTransfer(host: TransferHost): Promise<void> {
  await host.flushDueDeletes();
  const report = await transferPending({
    onCreated: host.onCreated,
    held: await heldDeletions(),
  });
  // Mit `navigator.locks` kehrt ein paralleler Aufruf ohne Lauf zurück
  // (`withTransferLock`). Ohne Locks teilen parallele Aufrufer den Lauf
  // der Anlagen (Single-Flight) und damit dasselbe Objekt: Die zweite
  // Zuweisung ändert nichts, der Toast erscheint einmal.
  if (report.transferred > 0 || report.rejected.length > 0) {
    host.onTransferReport(report);
  }
  // Ablehnungen kennzeichnen bzw. übergebene Rezepte (12.5) nicht mehr als
  // vorgemerkt führen (die Vormerkung kennt die IDs)
  if (report.rejected.length > 0 || report.handedOver) {
    host.notePending(await listPending());
  }
  await host.transferUpdates();
  await host.transferFavorites();
  // Danach Fotos der inzwischen angelegten Rezepte (7.1); verworfene melden
  const uploads = await host.uploadQueuedImages();
  if (uploads.dropped > 0) host.onImageUploadReport({ ...uploads });
}

/**
 * Rezepte, deren Favoriten bzw. Fotos warten: vorgemerkte (noch nicht
 * angelegte) und gelöschte, dazu `extra` (erst nach dem Lesen der
 * Vormerkung abgefragt, die IDs können sich währenddessen ändern).
 */
export async function waitingRecipes(
  extra: () => readonly string[] = () => [],
): Promise<Set<string>> {
  const { pending, deleted } = await readPending();
  return new Set([
    ...deleted,
    ...pending.map((p) => p.recipe.recipe_uuid),
    ...extra(),
  ]);
}

/**
 * Vorgemerkte Favoriten von `sub` übertragen (`store/pendingFavorites.ts`).
 * Favoriten noch vorgemerkter bzw. gelöschter Rezepte warten, dazu die der
 * Vormerk-IDs des Stores (`pendingIds`). Fehler der Übertragung bleiben
 * still (Vormerkung bleibt).
 */
export async function transferOwnFavorites(
  sub: string | null,
  pendingIds: () => readonly string[],
): Promise<void> {
  if (!sub) return;
  const wait = await waitingRecipes(pendingIds);
  try {
    await transferFavorites(sub, wait);
  } catch (e) {
    console.warn("Transfer of pending favorites failed", e);
  }
}

/**
 * Vorgemerkte Änderungen von `sub` übertragen (`store/updateTransfer.ts`),
 * ohne die zum Löschen vorgemerkten Rezepte. Ohne `sub` geschieht nichts;
 * Fehler der Vormerkung bleiben still (Einträge bleiben, nächster Lauf).
 */
export async function transferOwnUpdates(
  sub: string | null,
  handlers: Omit<UpdateHandlers, "held">,
): Promise<UpdateReport | null> {
  if (!sub) return null;
  try {
    return await transferUpdates(sub, {
      ...handlers,
      held: await heldDeletions(),
    });
  } catch (e) {
    console.warn("Transfer of pending updates failed", e);
    return null;
  }
}

/**
 * Vorgemerkte Bildänderungen von `sub` hochladen (`store/imageUploads.ts`),
 * nur für Rezepte, die der Server hat. Fotos eines Rezepts mit offener
 * vorgemerkter Änderung (auch `conflict`, `gone`, `rejected`) warten, bis
 * deren PUT durch bzw. entschieden ist (12.6, O7: Upload nach dem PUT); ist
 * die Vormerkung nicht lesbar, wird nichts hochgeladen. Ohne `sub` geschieht
 * nichts; Fehler des Uploads bleiben still.
 */
export async function uploadOwnImages(
  sub: string | null,
  onPhoto: ImageUploadHandlers["onPhoto"],
): Promise<ImageUploadReport> {
  const none: ImageUploadReport = { uploaded: 0, dropped: 0, remaining: 0 };
  if (!sub) return none;
  let changed: string[];
  try {
    changed = (await readPendingUpdates(sub)).map((e) => e.recipe.recipe_uuid);
  } catch (e) {
    console.warn("Pending updates not readable, uploads wait", e);
    return none;
  }
  const skip = await waitingRecipes(() => changed);
  try {
    return await uploadQueuedImages({ sub, skip, onPhoto });
  } catch (e) {
    console.warn("Upload of queued images failed", e);
    return none;
  }
}
