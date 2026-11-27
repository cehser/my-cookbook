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
 * Vor jedem Schritt prüft er den aktuellen Eintrag (W.90; gelesen nur vor
 * dem ersten Schritt je Rezept, danach der Rest aus `removeQueuedUpload`,
 * Nacharbeit 1): Ein inzwischen
 * verworfenes Foto bzw. eine entfernte Seite überspringt er, ist der Eintrag
 * ganz weg („Meine verwerfen“, Löschen, Umzug), endet das Rezept im Lauf.
 * Ein Schritt, der bei der Verwerfung schon läuft, geht noch hoch.
 */

import { isClientError } from "@/api/client";
import { imageApi } from "@/api/images";
import {
  isEmptyImages,
  listQueuedUploads,
  readQueuedUploadPart,
  removeQueuedUpload,
  type DraftImages,
  type QueuedUpload,
  type QueuedUploadPart,
} from "@/js/draftImages";
import { onTestReset } from "@/js/testReset";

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

/** Schritt: das Foto bzw. die Vorlagenseite `index` aus `images.sources` */
export type UploadStep = { kind: "photo" } | { kind: "source"; index: number };

/**
 * Vor einem Schritt (W.90): hochladen, überspringen (nicht mehr vorgemerkt)
 * oder das Rezept beenden (Vormerkung ganz weg).
 */
export type StepCheck = "upload" | "skip" | "stop";

/**
 * Bildänderungen eines Rezepts hochladen, Schritt für Schritt. `check`
 * entscheidet vor jedem Schritt, ob er noch ansteht; `progress` erhält nach
 * jedem erledigten Schritt diesen Schritt (der Aufrufer entfernt ihn aus der
 * Vormerkung, W.86); wirft beim ersten Fehler. Liefert `stopped`, wenn
 * `check` das Rezept beendet hat.
 */
export async function uploadImages(
  uuid: string,
  images: DraftImages,
  {
    onPhoto,
    check,
    progress,
  }: {
    onPhoto?: ImageUploadHandlers["onPhoto"];
    check?: (step: UploadStep) => Promise<StepCheck>;
    progress?: (step: UploadStep) => Promise<void>;
  } = {},
): Promise<"done" | "stopped"> {
  if (images.photo !== undefined) {
    const step: UploadStep = { kind: "photo" };
    const go = (await check?.(step)) ?? "upload";
    if (go === "stop") return "stopped";
    if (go === "upload") {
      const photo = images.photo;
      // Vorhandene Fotos ersetzen; Vorlagen (kind=source) bleiben
      for (const img of await imageApi.list(uuid, "photo")) {
        await imageApi.delete(uuid, img.id);
      }
      const id = photo ? (await imageApi.upload(uuid, photo)).id : undefined;
      onPhoto?.(uuid, id);
      await progress?.(step);
    }
  }
  for (const [index, source] of (images.sources ?? []).entries()) {
    const step: UploadStep = { kind: "source", index };
    const go = (await check?.(step)) ?? "upload";
    if (go === "stop") return "stopped";
    if (go === "skip") continue;
    await imageApi.upload(uuid, source, "source");
    await progress?.(step);
  }
  return "done";
}

/**
 * Steht `step` laut der aktuell gespeicherten Vormerkung `current` noch an?
 * Foto: gleiche `photoId` (ein inzwischen neu gewähltes oder entferntes geht
 * mit dem nächsten Lauf); Seite: gleiche Kennung, Seiten ohne Kennung (vor
 * W.86) solange noch eine ohne Kennung vorgemerkt ist.
 */
function stillQueued(
  step: UploadStep,
  current: QueuedUploadPart,
  { photoId, sourceIds }: QueuedUpload,
): boolean {
  if (step.kind === "photo") {
    return current.photo !== undefined && current.photo.id === photoId;
  }
  return (current.sources ?? []).includes(sourceIds[step.index]);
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
  const next: Promise<ImageUploadReport> = tail.then(() => {
    // Nur den eigenen Platz räumen: Nach `onTestReset` kann schon ein
    // neuer Lauf warten
    if (waiting === next) waiting = null;
    return run(handlers);
  });
  waiting = next;
  tail = next.catch(() => EMPTY);
  return next;
}

// Specs (W.93): Der nächste Test reiht sich nicht hinter einen Lauf, den
// ein früherer nicht abgewartet hat (gebunden an dessen Store)
onTestReset(() => {
  tail = Promise.resolve();
  waiting = null;
});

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
    // Stand der Vormerkung, wie ihn `removeQueuedUpload` nach dem letzten
    // Schritt geschrieben hat (`undefined`: unbekannt, selbst lesen). Er ist
    // so aktuell wie eine eigene Lesung: Zwischen `progress` und dem nächsten
    // `check` liegt kein Netz- und kein Nutzer-Await, nur Mikrotasks; eine
    // Verwerfung danach sähe auch eine Lesung nicht (Nacharbeit 1). Gelesen
    // wird so je Rezept einmal, vor dem ersten Schritt (bzw. nach einem
    // Schreibfehler), nicht je Schritt den ganzen Eintrag samt Bildern.
    let known: QueuedUploadPart | null | undefined;
    const done = async (part: QueuedUploadPart) => {
      known = await removeQueuedUpload(sub, uuid, part);
    };
    try {
      const outcome = await uploadImages(uuid, images, {
        onPhoto,
        // Vor jedem Schritt: noch vorgemerkt? (W.90; Lesefehler werfen und
        // gelten als Ausfall, der Rest bleibt)
        check: async (step) => {
          const current =
            known !== undefined ? known : await readQueuedUploadPart(sub, uuid);
          // Ein übersprungener Schritt ändert nichts, `known` bleibt gültig;
          // nach dem Start eines Uploads (Netz) gilt er nicht mehr
          known = current;
          if (!current) return "stop";
          if (!stillQueued(step, current, upload)) return "skip";
          known = undefined;
          return "upload";
        },
        progress: (step) => {
          if (step.kind === "photo") {
            photoDone = true;
            return done({ photo: { id: photoId } });
          }
          sourcesDone = step.index + 1;
          return done({ sources: [sourceIds[step.index]] });
        },
      });
      // Verworfen (`stopped`) zählt weder als übertragen noch als abgelehnt
      if (outcome === "done") report.uploaded++;
    } catch (e) {
      if (isClientError(e)) {
        // Verworfen wird der Rest dieses Laufs; inzwischen Vorgemerktes
        // (neues Foto, weitere Seiten) bleibt für den nächsten Lauf
        console.warn("Image upload rejected, dropped", e);
        // Nach übersprungenen Seiten (W.90) stehen hier auch Kennungen, die
        // nicht mehr im Eintrag sind; `removeQueuedUpload` übergeht sie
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
