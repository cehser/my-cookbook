/**
 * Bilder im Editor (7.1): Felder für Titelfoto, Entfernen und Vorlagenseiten,
 * ihr Entwurf in der IndexedDB (`useDraftImages`), Hinweise, wenn er nicht
 * gesichert ist, und der Weg nach dem Speichern (`commit`: Upload-Vormerkung,
 * dann Upload, sobald der Server das Rezept hat). Hält `Edit.vue` schlank.
 */

import { computed, onBeforeUnmount, ref, watch, type Ref } from "vue";
import { useDraftImages } from "@/composables/useDraftImages";
import { useToast } from "@/composables/useToast";
import { useRecipeStore } from "@/store/recipeStore";
import { uploadImages } from "@/store/imageUploads";
import { isEmptyImages, queueImageUploads } from "@/js/draftImages";
import type { Recipe } from "@/types/recipe";

export const IMAGE_TOO_LARGE_TEXT =
  "Fotos zu groß für den Entwurf (höchstens 25 MB). Sie gelten nur mit Speichern.";
export const IMAGE_DRAFT_FAILED_TEXT =
  "Foto nicht im Entwurf gesichert: Speicher auf diesem Gerät nicht verfügbar. Es gilt nur mit Speichern.";
const IMAGE_LATER_TEXT =
  "Foto noch nicht übertragen, es wird beim nächsten Online-Start erneut versucht.";
const IMAGE_FAILED_TEXT = "Foto konnte nicht hochgeladen werden.";
const IMAGE_LOST_TEXT =
  "Foto nicht gespeichert: Speicher auf diesem Gerät nicht verfügbar.";

/** Stand der Bildfelder (für Rückgängig nach „Verwerfen“). */
export interface EditImagesSnapshot {
  file: File | null;
  deleteImage: boolean;
  sources: Blob[];
}

export function useEditImages({
  uuid,
  sub,
  initialSources,
  ownPictureSrc,
  onDraftSaved,
}: {
  uuid: Ref<string>;
  sub: Ref<string | null | undefined>;
  /** Vorlagenseiten eines neuen Rezepts aus dem KI-Import */
  initialSources: Blob[];
  /** Bild des Rezepts laut Server, leer ohne */
  ownPictureSrc: Ref<string>;
  /** Fotos im Entwurf gesichert: Rezeptentwurf mitsichern (Home „Entwürfe“) */
  onDraftSaved: () => void;
}) {
  const store = useRecipeStore();
  const { toast } = useToast();

  const file = ref<File | null>(null);
  const deleteImage = ref(false);
  const sources = ref<Blob[]>(initialSources);
  const changed = computed(
    () => !!file.value || deleteImage.value || sources.value.length > 0,
  );

  const draft = useDraftImages({
    uuid,
    sub,
    file,
    deleteImage,
    sources,
    onSaved: onDraftSaved,
  });
  /** Foto-Änderung liegt (noch) nicht im Entwurf */
  const unsaved = computed(
    () => changed.value && draft.state.value !== "saved",
  );
  /** Foto-Änderung kann nicht in den Entwurf (IndexedDB fehlt, zu groß) */
  const lost = computed(
    () =>
      changed.value &&
      (draft.state.value === "failed" || draft.state.value === "tooLarge"),
  );

  // Hinweis einmal je Fehlerart, nicht bei jeder Änderung
  let warned: string | null = null;
  watch(
    () => draft.state.value,
    (state) => {
      if (state === warned) return;
      warned = state === "tooLarge" || state === "failed" ? state : null;
      if (state === "tooLarge") toast(IMAGE_TOO_LARGE_TEXT, "warning");
      else if (state === "failed" && changed.value) {
        toast(IMAGE_DRAFT_FAILED_TEXT, "warning");
      }
    },
  );

  // Gespeichertes Foto bis zum Neuladen des Rezepts anzeigen (Upload im Hintergrund)
  const committedPhoto = ref<string | null>(null);
  const pictureSrc = computed(() =>
    committedPhoto.value === null ? ownPictureSrc.value : committedPhoto.value,
  );
  onBeforeUnmount(() => {
    if (committedPhoto.value) URL.revokeObjectURL(committedPhoto.value);
  });

  /** Felder leeren; löscht damit auch die Fotos im Entwurf. */
  function clear() {
    file.value = null;
    deleteImage.value = false;
    sources.value = [];
  }

  function snapshot(): EditImagesSnapshot {
    return {
      file: file.value,
      deleteImage: deleteImage.value,
      sources: sources.value,
    };
  }

  function apply(s: EditImagesSnapshot) {
    file.value = s.file;
    deleteImage.value = s.deleteImage;
    sources.value = s.sources;
  }

  /**
   * Vor dem Speichern: Ein gewähltes oder entferntes Foto (`changes.photo`)
   * ersetzt auch das verlinkte Bild, `imageurl` wird am Rezept geleert (E6,
   * U.25). Sonst erschiene der Link nach dem Speichern wieder bzw. der Server
   * lüde ihn herunter. Liefert, was bei gescheitertem Speichern den Link
   * zurücksetzt (sonst ginge er mit „Behalten“ und erneutem Speichern verloren).
   */
  function dropLinkedImage(
    recipe: Recipe,
    changes: ReturnType<typeof draft.current>,
  ): () => void {
    const link = recipe.imageurl;
    if (changes.photo === undefined || !link) return () => {};
    recipe.imageurl = null;
    return () => {
      if (recipe.imageurl == null) recipe.imageurl = link;
    };
  }

  /**
   * Nach dem Speichern: Änderungen (`draft.current()` vor dem Speichern) in
   * die Upload-Vormerkung, Felder leeren, hochladen, sobald der Server das
   * Rezept hat (`local`: nach der Übertragung, `recipeStore.transferPending`).
   * Ohne IndexedDB direkt hochladen bzw. bei `local` ehrlich melden.
   */
  async function commit(
    id: string,
    images: ReturnType<typeof draft.current>,
    status: "saved" | "created" | "local",
  ) {
    if (isEmptyImages(images)) return;
    let queued = false;
    if (sub.value) {
      try {
        await queueImageUploads(sub.value, id, images);
        queued = true;
      } catch (e) {
        console.warn("Fotos nicht vorgemerkt", e);
      }
    }
    if (images.photo !== undefined) {
      if (committedPhoto.value) URL.revokeObjectURL(committedPhoto.value);
      committedPhoto.value = images.photo
        ? URL.createObjectURL(images.photo)
        : "";
    }
    clear();
    if (status === "local") {
      if (!queued) toast(IMAGE_LOST_TEXT, "warning");
      return;
    }
    if (queued) {
      void store.uploadQueuedImages().then((report) => {
        if (report.remaining > 0) toast(IMAGE_LATER_TEXT, "warning");
        else if (report.dropped > 0) toast(IMAGE_FAILED_TEXT, "danger");
      });
      return;
    }
    void uploadImages(id, images, {
      onPhoto: (recipeId, imageId) => {
        const listed = store.recipes.find((r) => r.recipe_uuid === recipeId);
        if (listed) listed.first_image_id = imageId;
      },
    }).catch(() => toast(IMAGE_FAILED_TEXT, "danger"));
  }

  /** Hinweis im Verlassen-Sheet, wenn das Foto nicht im Entwurf liegt */
  function leaveText(recipeDirty: boolean): string | undefined {
    if (!lost.value) return undefined;
    return recipeDirty
      ? "Das Foto bleibt nicht im Entwurf, es gilt nur mit Speichern."
      : "Die Änderung am Foto gilt nur mit Speichern.";
  }

  return {
    leaveText,
    file,
    deleteImage,
    sources,
    changed,
    unsaved,
    lost,
    pictureSrc,
    current: draft.current,
    restore: draft.restore,
    flush: draft.flush,
    clear,
    snapshot,
    apply,
    dropLinkedImage,
    commit,
  };
}
