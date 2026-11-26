/**
 * Anzeige vorgemerkter Titelfotos (12.8, Konzept 12 3.3 „Anzeige“): Ein
 * gespeichertes, aber noch nicht hochgeladenes Foto (Upload-Vormerkung
 * `imageUploads:<sub>:<uuid>`) erscheint in Karte, Ansicht und Editor, auch
 * nach dem Neuladen; ein vorgemerktes Entfernen zeigt den Platzhalter.
 *
 * Der Store hält je Rezept-ID die Object-URL bzw. `""` (entfernt) in
 * `queuedPhotos`, gelesen wird nur hier (beim Laden, nach dem Vormerken,
 * nach dem Upload und nach Verwerfen bzw. Löschen), nie je Karte beim
 * Rendern. Object-URLs gelten je Dokument: Nach dem Neuladen entstehen sie
 * aus den Blobs neu. Je vorgemerktem Foto genau eine URL; sie wird
 * freigegeben, sobald die Vormerkung es nicht mehr enthält (Upload durch,
 * verworfen, Rezept gelöscht) oder ein anderes Foto es ersetzt. Die
 * Freigabe hängt am Zustand, nicht am Abbau einer Karte (KeepAlive, W.79).
 */

import { listQueuedPhotos, type QueuedPhoto } from "@/js/draftImages";

/** Rezept-ID → Object-URL des vorgemerkten Fotos bzw. `""` (entfernt) */
export type QueuedPhotoUrls = Record<string, string>;

interface Shown {
  id: string;
  /** Object-URL; `""` bei vorgemerktem Entfernen */
  url: string;
}

/** Je Rezept-ID das angezeigte vorgemerkte Foto (Tab, nicht persistent) */
const shown = new Map<string, Shown>();
let inFlight: Promise<void> | null = null;
let rerun = false;

function revoke(entry: Shown | undefined) {
  if (entry?.url) URL.revokeObjectURL(entry.url);
}

function urls(): QueuedPhotoUrls {
  const result: QueuedPhotoUrls = {};
  for (const [uuid, { url }] of shown) result[uuid] = url;
  return result;
}

/** Ein Foto übernehmen; unveränderte (gleiche Kennung) behalten ihre URL. */
function show({ uuid, photo, id }: QueuedPhoto) {
  const before = shown.get(uuid);
  if (before?.id === id) return;
  revoke(before);
  shown.set(uuid, { id, url: photo ? URL.createObjectURL(photo) : "" });
}

/**
 * Vormerkung lesen und angleichen; `apply` erhält den neuen Stand. Ohne
 * `sub` gilt nichts als vorgemerkt. Läuft ein Abgleich, folgt genau einer
 * danach (er sieht dann auch eben Vorgemerktes).
 */
export function refreshQueuedPhotos(
  sub: string | null,
  apply: (urls: QueuedPhotoUrls) => void,
): Promise<void> {
  if (inFlight) {
    rerun = true;
    return inFlight;
  }
  inFlight = (async () => {
    try {
      do {
        rerun = false;
        const queued = sub ? await listQueuedPhotos(sub) : [];
        const ids = new Set(queued.map((q) => q.uuid));
        for (const [uuid, entry] of shown) {
          if (ids.has(uuid)) continue;
          revoke(entry);
          shown.delete(uuid);
        }
        for (const q of queued) show(q);
        apply(urls());
      } while (rerun);
    } finally {
      inFlight = null;
      rerun = false;
    }
  })();
  return inFlight;
}

/**
 * Eben vorgemerktes Foto sofort zeigen (Editor nach dem Speichern), ohne auf
 * die nächste Lesung zu warten. `id` ist die Kennung aus
 * `queueImageUploads`; der nächste Abgleich behält die URL dann.
 */
export function noteQueuedPhoto(
  photo: QueuedPhoto,
  apply: (urls: QueuedPhotoUrls) => void,
): void {
  show(photo);
  apply(urls());
}

/** Alle URLs freigeben (Specs). */
export function resetQueuedPhotos(): void {
  for (const entry of shown.values()) revoke(entry);
  shown.clear();
  inFlight = null;
  rerun = false;
}
