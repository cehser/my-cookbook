/**
 * Upload der Bildänderungen gespeicherter Rezepte (7.1): Titelfoto ersetzen
 * bzw. entfernen, Vorlagenseiten (`kind=source`) anhängen.
 *
 * Der Editor merkt die Änderungen beim Speichern in der IndexedDB vor
 * (`js/draftImages.ts`, `queueImageUploads`). Hochgeladen wird nur für
 * Rezepte, die der Server hat: Ein vorgemerktes (`local`) Rezept wartet, bis
 * die Übertragung es angelegt hat; `recipeStore.transferPending` ruft den
 * Upload danach auf. So gehen Fotos eines offline angelegten Rezepts nicht
 * verloren, und der Nutzer muss nichts erneut tun.
 *
 * Nacheinander, Single-Flight. Ausfall (offline, 5xx, 401): Rest bleibt
 * vorgemerkt, der Lauf endet, die nächste Übertragung versucht es erneut.
 * 404 (Rezept inzwischen gelöscht) und übrige 4xx: Eintrag entfällt
 * (`dropped`), eine Wiederholung hülfe nicht.
 */

import { isClientError } from "@/api/client";
import { imageApi } from "@/api/images";
import {
  isEmptyImages,
  listQueuedUploads,
  updateQueuedUpload,
  type DraftImages,
} from "@/js/draftImages";

export interface ImageUploadReport {
  /** Rezepte, deren Bildänderungen vollständig übertragen sind */
  uploaded: number;
  /** Abgelehnt und verworfen (Rezept fehlt, 4xx) */
  dropped: number;
  /** Bleibt nach einem Ausfall vorgemerkt */
  remaining: number;
}

export interface ImageUploadHandlers {
  /** `sub` des angemeldeten Nutzers */
  sub: string;
  /** Rezepte, die (noch) nicht auf dem Server sind: überspringen */
  skip: ReadonlySet<string>;
  /** Titelfoto geändert: neue Bild-ID bzw. `undefined` nach dem Entfernen */
  onPhoto?: (uuid: string, imageId: string | undefined) => void;
}

/**
 * Bildänderungen eines Rezepts hochladen, Schritt für Schritt. `progress`
 * erhält nach jedem erledigten Schritt den Rest; wirft beim ersten Fehler.
 */
export async function uploadImages(
  uuid: string,
  images: DraftImages,
  {
    onPhoto,
    progress,
  }: {
    onPhoto?: ImageUploadHandlers["onPhoto"];
    progress?: (rest: DraftImages) => Promise<void>;
  } = {},
): Promise<void> {
  const rest: DraftImages = { ...images, sources: [...(images.sources ?? [])] };
  if (rest.photo !== undefined) {
    // Vorhandene Fotos ersetzen; Vorlagen (kind=source) bleiben
    for (const img of await imageApi.list(uuid, "photo")) {
      await imageApi.delete(uuid, img.id);
    }
    const id = rest.photo
      ? (await imageApi.upload(uuid, rest.photo)).id
      : undefined;
    delete rest.photo;
    onPhoto?.(uuid, id);
    await progress?.(rest);
  }
  while (rest.sources?.length) {
    await imageApi.upload(uuid, rest.sources[0], "source");
    rest.sources = rest.sources.slice(1);
    await progress?.(rest);
  }
}

const EMPTY: ImageUploadReport = { uploaded: 0, dropped: 0, remaining: 0 };
/** Letzter Lauf; ein Aufruf während eines Laufs wartet auf ihn. */
let tail: Promise<unknown> = Promise.resolve();
/** Wartender Lauf; weitere Aufrufer teilen ihn. */
let waiting: Promise<ImageUploadReport> | null = null;

/**
 * Vorgemerkte Uploads übertragen (nur mit gültiger Sitzung aufrufen).
 * Höchstens ein Lauf zur Zeit; ein Aufruf währenddessen startet danach
 * einen weiteren Lauf (er sieht dann auch eben Vorgemerktes), weitere
 * Aufrufer teilen diesen.
 */
export function uploadQueuedImages(
  handlers: ImageUploadHandlers,
): Promise<ImageUploadReport> {
  if (waiting) return waiting;
  const next = tail.then(() => {
    waiting = null;
    return run(handlers);
  });
  waiting = next;
  tail = next.catch(() => EMPTY);
  return next;
}

/**
 * `fn` in der Reihe der Upload-Läufe ausführen: nach dem laufenden und dem
 * wartenden Lauf, ein später angeforderter Lauf wartet auf `fn`. Für das
 * Aufräumen der Vormerkung (W.53), das sonst einem Lauf Einträge entzöge.
 */
export function afterUploads<T>(fn: () => Promise<T>): Promise<T> {
  const next = tail.then(fn);
  tail = next.catch(() => EMPTY);
  return next;
}

async function run({
  sub,
  skip,
  onPhoto,
}: ImageUploadHandlers): Promise<ImageUploadReport> {
  const report: ImageUploadReport = { uploaded: 0, dropped: 0, remaining: 0 };
  const queued = (await listQueuedUploads(sub)).filter(
    (q) => !skip.has(q.uuid) && !isEmptyImages(q.images),
  );
  for (const [i, { uuid, images }] of queued.entries()) {
    try {
      await uploadImages(uuid, images, {
        onPhoto,
        progress: (rest) => updateQueuedUpload(sub, uuid, rest),
      });
      report.uploaded++;
    } catch (e) {
      if (isClientError(e)) {
        console.warn("Image upload rejected, dropped", e);
        await updateQueuedUpload(sub, uuid, {});
        report.dropped++;
        continue;
      }
      console.warn("Image upload failed, will retry", e);
      report.remaining = queued.length - i;
      break;
    }
  }
  return report;
}
