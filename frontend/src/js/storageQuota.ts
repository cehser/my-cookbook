/**
 * Speicher des Geräts (12.8, Konzept 12 3.3 „Speichergrenzen“).
 *
 * - `requestPersistentStorage`: einmal je Seitenladen den Browser bitten, den
 *   Speicher zu behalten (`navigator.storage.persist()`), nur wenn verfügbar
 *   und noch nicht `persisted()`. Das Ergebnis wird nur protokolliert; ob
 *   iOS es einer Home-Screen-PWA gewährt, prüft 12.10 am Gerät.
 * - `storageLow`: vor dem Ablegen eines Fotos (Entwurf, Upload-Vormerkung)
 *   `estimate()`; `true` bei weniger als `LOW_STORAGE_BYTES` frei
 *   (`quota - usage`), höchstens einmal je Seitenladen. Ohne API `false`.
 *
 * Ein Schreibfehler bleibt wie bisher Sache des Aufrufers (7.1: Hinweis,
 * Status „Nicht gespeichert“).
 */

/** Unter dieser freien Menge warnt die App (Konzept 12 3.3). */
export const LOW_STORAGE_BYTES = 50 * 1024 * 1024;

export const STORAGE_LOW_TEXT = "Speicher auf diesem Gerät fast voll.";

let persistRequested = false;
let lowWarned = false;

function storageManager(): StorageManager | undefined {
  return typeof navigator !== "undefined" ? navigator.storage : undefined;
}

/**
 * Dauerhaften Speicher anfragen (einmal je Seitenladen; aufgerufen nur
 * angemeldet über `usePersistentStorage`). Liefert das Ergebnis von
 * `persist()`, `true` bei schon gewährtem, `null` ohne API, bei einem
 * Fehler und bei jedem weiteren Aufruf.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  if (persistRequested) return null;
  persistRequested = true;
  const storage = storageManager();
  if (!storage?.persist || !storage.persisted) return null;
  try {
    const granted = (await storage.persisted()) || (await storage.persist());
    // Nur protokollieren (Gerätetest 12.10 liest es mit); kein Fehlerfall
    // eslint-disable-next-line no-console
    console.info(`[Storage] dauerhaft: ${granted ? "ja" : "abgelehnt"}`);
    return granted;
  } catch (e) {
    console.warn("[Storage] persist() fehlgeschlagen", e);
    return null;
  }
}

/**
 * Wenig Speicher frei? `true` nur beim ersten Mal je Seitenladen (dann
 * Hinweis zeigen), danach immer `false`. Ohne API oder bei Fehlern `false`.
 */
export async function storageLow(): Promise<boolean> {
  if (lowWarned) return false;
  const storage = storageManager();
  if (!storage?.estimate) return false;
  try {
    const { quota, usage } = await storage.estimate();
    if (quota === undefined || usage === undefined) return false;
    if (quota - usage >= LOW_STORAGE_BYTES || lowWarned) return false;
    lowWarned = true;
    return true;
  } catch (e) {
    console.warn("[Storage] estimate() fehlgeschlagen", e);
    return false;
  }
}

/** Zustand zurücksetzen (Specs). */
export function resetStorageQuota(): void {
  persistRequested = false;
  lowWarned = false;
}
