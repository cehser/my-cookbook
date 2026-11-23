/**
 * Fotos im Entwurf des Editors (7.1, „Fotos A“): hält gewähltes Foto, das
 * Entfernen und die Vorlagenseiten des KI-Imports in der IndexedDB
 * (`js/draftImages.ts`), je Nutzer und Rezept.
 *
 * Jede Änderung an `file`, `deleteImage` oder `sources` wird sofort
 * geschrieben (ohne Änderung: Eintrag entfernt). Dadurch löscht Verwerfen
 * (Zurücksetzen der Felder) die Fotos mit, und Rückgängig legt sie wieder ab.
 * `state` sagt, ob der aktuelle Stand im Entwurf liegt; `failed` (IndexedDB
 * fehlt oder voll, ohne angemeldeten Nutzer) und `tooLarge` (über
 * `MAX_DRAFT_IMAGE_BYTES`) melden ehrlich, dass er es nicht tut.
 */

import { ref, watch, type Ref } from "vue";
import {
  DraftImagesTooLargeError,
  isEmptyImages,
  readDraftImages,
  writeDraftImages,
  type DraftImages,
} from "@/js/draftImages";

export type DraftImagesState =
  "none" | "saving" | "saved" | "failed" | "tooLarge";

export function useDraftImages({
  uuid,
  sub,
  file,
  deleteImage,
  sources,
  onSaved,
}: {
  uuid: Ref<string>;
  /** `undefined`, solange noch nicht gelesen; `null` ohne Nutzer */
  sub: Ref<string | null | undefined>;
  file: Ref<File | null>;
  deleteImage: Ref<boolean>;
  sources: Ref<Blob[]>;
  /** Nach erfolgreichem Schreiben (z. B. Rezeptentwurf mitsichern) */
  onSaved?: () => void;
}) {
  const state = ref<DraftImagesState>("none");
  let chain: Promise<unknown> = Promise.resolve();
  let seq = 0;
  let restoring = false;

  /** Aktuelle Bildänderungen (Kopie der Felder). */
  function current(): DraftImages {
    const images: DraftImages = {};
    if (file.value) images.photo = file.value;
    else if (deleteImage.value) images.photo = null;
    if (sources.value.length) images.sources = [...sources.value];
    return images;
  }

  function persist(): Promise<void> {
    const images = current();
    const owner = sub.value;
    const id = uuid.value;
    const mine = ++seq;
    state.value = isEmptyImages(images) ? "none" : "saving";
    const run = chain.then(async () => {
      if (!owner) {
        // Ohne Nutzer kein Entwurf je Nutzer möglich
        if (!isEmptyImages(images)) state.value = "failed";
        return;
      }
      try {
        await writeDraftImages(owner, id, images);
        // Nur der letzte Schreibvorgang bestimmt den Zustand
        if (mine !== seq) return;
        state.value = isEmptyImages(images) ? "none" : "saved";
        if (state.value === "saved") onSaved?.();
      } catch (e) {
        if (mine !== seq) return;
        if (e instanceof DraftImagesTooLargeError) state.value = "tooLarge";
        else {
          console.warn("Fotos im Entwurf nicht gesichert", e);
          state.value = "failed";
        }
      }
    });
    chain = run.catch(() => undefined);
    return run;
  }

  watch(
    [file, deleteImage, sources],
    () => {
      if (restoring || sub.value === undefined) return;
      void persist();
    },
    { flush: "sync" },
  );
  // Nutzer erst jetzt bekannt: schon Gewähltes (Vorlage) nachträglich sichern;
  // ohne Auswahl nichts tun, sonst entfiele ein Entwurf vor dem Wiederherstellen
  watch(sub, (now, before) => {
    if (
      before === undefined &&
      now !== undefined &&
      !isEmptyImages(current())
    ) {
      void persist();
    }
  });

  /**
   * Fotos des Entwurfs übernehmen; `true`, wenn welche da waren. Nur wenn
   * der Editor noch keine eigenen gewählt hat.
   */
  async function restore(): Promise<boolean> {
    const owner = sub.value;
    if (!owner) return false;
    const images = await readDraftImages(owner, uuid.value);
    if (!images || isEmptyImages(images)) return false;
    // Inzwischen selbst gewählt: nicht überschreiben
    if (!isEmptyImages(current())) return false;
    restoring = true;
    try {
      if (images.photo) file.value = images.photo as File;
      else if (images.photo === null) deleteImage.value = true;
      if (images.sources) sources.value = images.sources;
    } finally {
      restoring = false;
    }
    state.value = "saved";
    return true;
  }

  /** Auf laufende Schreibvorgänge warten; `true`, wenn nichts offen bleibt. */
  async function flush(): Promise<boolean> {
    await chain;
    return state.value === "none" || state.value === "saved";
  }

  // Vorlage aus dem KI-Import gleich beim Öffnen sichern
  if (sub.value !== undefined && !isEmptyImages(current())) void persist();

  return { state, restore, flush, current };
}
