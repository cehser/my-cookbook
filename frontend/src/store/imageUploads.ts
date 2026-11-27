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
 * 404 (Rezept inzwischen gelöscht) und übrige 4xx: Der Rest dieses Laufs
 * entfällt (`dropped`), eine Wiederholung hülfe nicht.
 *
 * Der Lauf arbeitet auf seiner Lesung der Vormerkung. Nach jedem Schritt
 * entfernt er nur das Erledigte aus dem aktuell gespeicherten Eintrag
 * (`removeQueuedUpload`, W.86): Ein währenddessen gewähltes oder entferntes
 * Foto und angehängte Vorlagenseiten bleiben und gehen mit dem nächsten
 * Lauf (der Editor stößt ihn nach dem Vormerken an, er wartet auf diesen).
 */

import { isClientError } from "@/api/client";
import { imageApi } from "@/api/images";
import {
  isEmptyImages,
  listQueuedUploads,
  removeQueuedUpload,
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

/** Erledigter Schritt: das Foto bzw. die Vorlagenseite `index` aus `images.sources` */
export type UploadStep = { kind: "photo" } | { kind: "source"; index: number };

/**
 * Bildänderungen eines Rezepts hochladen, Schritt für Schritt. `progress`
 * erhält nach jedem erledigten Schritt diesen Schritt (der Aufrufer entfernt
 * ihn aus der Vormerkung, W.86); wirft beim ersten Fehler.
 */
export async function uploadImages(
  uuid: string,
  images: DraftImages,
  {
    onPhoto,
    progress,
  }: {
    onPhoto?: ImageUploadHandlers["onPhoto"];
    progress?: (step: UploadStep) => Promise<void>;
  } = {},
): Promise<void> {
  if (images.photo !== undefined) {
    const photo = images.photo;
    // Vorhandene Fotos ersetzen; Vorlagen (kind=source) bleiben
    for (const img of await imageApi.list(uuid, "photo")) {
      await imageApi.delete(uuid, img.id);
    }
    const id = photo ? (await imageApi.upload(uuid, photo)).id : undefined;
    onPhoto?.(uuid, id);
    await progress?.({ kind: "photo" });
  }
  for (const [index, source] of (images.sources ?? []).entries()) {
    await imageApi.upload(uuid, source, "source");
    await progress?.({ kind: "source", index });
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
  for (const [i, upload] of queued.entries()) {
    const { uuid, images, photoId, sourceIds } = upload;
    // Erledigtes wird mit den gelesenen Kennungen aus dem aktuell
    // gespeicherten Eintrag entfernt, nie der alte Rest geschrieben (W.86)
    let photoDone = images.photo === undefined;
    let sourcesDone = 0;
    try {
      await uploadImages(uuid, images, {
        onPhoto,
        progress: (step) => {
          if (step.kind === "photo") {
            photoDone = true;
            return removeQueuedUpload(sub, uuid, { photo: { id: photoId } });
          }
          sourcesDone = step.index + 1;
          return removeQueuedUpload(sub, uuid, {
            sources: [sourceIds[step.index]],
          });
        },
      });
      report.uploaded++;
    } catch (e) {
      if (isClientError(e)) {
        // Verworfen wird der Rest dieses Laufs; inzwischen Vorgemerktes
        // (neues Foto, weitere Seiten) bleibt für den nächsten Lauf
        console.warn("Image upload rejected, dropped", e);
        await removeQueuedUpload(sub, uuid, {
          photo: photoDone ? undefined : { id: photoId },
          sources: sourceIds.slice(sourcesDone),
        });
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
