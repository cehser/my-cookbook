/**
 * Noch nicht übertragene Vormerkungen eines Nutzers zählen (12.9, Konzept 12
 * 3.4, O9): Grundlage der Rückfrage beim Abmelden.
 *
 * Gezählt wird je Eintrag des Nutzers (`sameUser`), fremde nicht:
 * - Anlagen (`pendingCreates`, auch abgelehnte und gelöschte mit
 *   ausstehendem `DELETE`)
 * - Änderungen (`pendingUpdates`, auch `conflict`, `gone`, `rejected`)
 * - Upload-Vormerkungen (`imageUploads:`, je Rezept)
 * - Favoriten (`pendingFavorites`)
 * - verzögerte Löschungen (`pendingDeletes`, fällig oder nicht)
 *
 * Nur lesen, nie schreiben: Die Einträge bleiben beim Abmelden in jedem Fall
 * beim `sub` (die nächste Anmeldung desselben Nutzers überträgt sie). Muss vor
 * `logout()` laufen; danach sind Schreibzugriffe gesperrt (`clearUserData`).
 */

import { sameUser } from "@/auth/userId";
import { countQueuedUploads } from "@/js/draftImages";
import { readPendingCreates } from "@/js/offlineCache";
import { readPendingDeletions } from "@/store/pendingDeletes";
import { readPendingFavorites } from "@/store/pendingFavorites";
import { readPendingUpdates } from "@/store/pendingUpdates";

export interface PendingSummary {
  creates: number;
  updates: number;
  uploads: number;
  favorites: number;
  deletes: number;
  /** Summe aller Arten */
  total: number;
}

/** Vormerkungen des Nutzers `sub` zählen; wirft, wenn eine nicht lesbar ist. */
export async function readPendingSummary(sub: string): Promise<PendingSummary> {
  const [creates, updates, uploads, favorites, deletes] = await Promise.all([
    readPendingCreates().then(
      (entries) => entries.filter((e) => sameUser(e.sub, sub)).length,
    ),
    readPendingUpdates(sub).then((entries) => entries.length),
    countQueuedUploads(sub),
    readPendingFavorites(sub).then((entries) => entries.length),
    readPendingDeletions(sub).then((entries) => entries.length),
  ]);
  return {
    creates,
    updates,
    uploads,
    favorites,
    deletes,
    total: creates + updates + uploads + favorites + deletes,
  };
}

/**
 * Wie `readPendingSummary` für den Nutzer `sub`, aber ohne Ausnahme: Ohne
 * `sub` bzw. bei Lesefehlern `null` mit Warnung im Log (dann meldet der
 * Aufrufer ohne Hinweis auf offene Einträge ab).
 */
export async function pendingSummaryOf(
  sub: string | null,
): Promise<PendingSummary | null> {
  if (!sub) {
    console.warn("[Abmelden] Vormerkungen nicht zählbar: kein Nutzer");
    return null;
  }
  try {
    return await readPendingSummary(sub);
  } catch (e) {
    console.warn("[Abmelden] Vormerkungen nicht lesbar", e);
    return null;
  }
}
