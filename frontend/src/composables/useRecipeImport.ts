/**
 * Ablauf „Rezept importieren“ des KI-Imports: Anlegen → Vorlagen hochladen →
 * Meldungen → Zurücksetzen → Bearbeitung öffnen. Eingabe, Erkennung und
 * Ergebnis liegen in `useImportPages.ts`, die Anzeige in `AIRecipeImport.vue`.
 *
 * Status (`importing`, `uploadProgress`) und Meldungen liegen hier, nicht in
 * der Komponente: Das Sheet darf während des Speicherns geschlossen werden
 * (Inhalt abgebaut). Wiederöffnen zeigt den laufenden Import, ein zweiter
 * Klick legt nichts doppelt an, Toasts kommen auch ohne Komponente.
 */

import { ref } from "vue";
import { useRouter } from "vue-router";
import { useRecipeStore } from "@/store/recipeStore";
import { useImportPages } from "@/composables/useImportPages";
import { useToast } from "@/composables/useToast";
import { imageApi } from "@/api/images";
import { generateUUID } from "@/js/uuid";
import { editUrl } from "@/js/slug";
import { appendFailedMessage, LOCAL_PENDING_TEXT } from "@/js/appendFeedback";

const importing = ref(false);
/** Fortschritt beim Speichern der Vorlage. */
const uploadProgress = ref({ done: 0, total: 0 });

export interface RecipeImportOptions {
  /**
   * Nach dem Anlegen (bzw. lokalen Speichern), vor der Navigation, z. B. um
   * den Dialog zu schließen. Meldungen und Zurücksetzen erledigt der Ablauf.
   */
  onImported?: () => void;
}

export function useRecipeImport({ onImported }: RecipeImportOptions = {}) {
  const store = useRecipeStore();
  const router = useRouter();
  // In setup holen: `toast` funktioniert danach auch ohne Komponente (BApp genügt)
  const { toast } = useToast();
  const {
    pages,
    result,
    resultFrom,
    error,
    textInput,
    clearPages,
    resetFeedback,
  } = useImportPages();

  /**
   * Lädt die Seiten als Vorlage (kind=source) in Seitenreihenfolge hoch,
   * nacheinander. Einzelne Fehler brechen nicht ab; gibt die Hinweise zurück.
   */
  const uploadSources = async (
    recipeId: string,
    blobs: Blob[],
  ): Promise<string[]> => {
    uploadProgress.value = { done: 0, total: blobs.length };
    const failed: number[] = [];
    for (const [i, blob] of blobs.entries()) {
      try {
        await imageApi.upload(recipeId, blob, "source");
      } catch (err: unknown) {
        console.warn(`Vorlage Seite ${i + 1} nicht gespeichert`, err);
        failed.push(i + 1);
      }
      uploadProgress.value.done++;
    }
    if (failed.length === 0) return [];
    return [
      `Vorlage: Seite ${failed.join(", ")} von ${blobs.length} konnte nicht gespeichert werden.`,
    ];
  };

  /**
   * Legt das erkannte Rezept an; beim Foto-Weg werden die Seiten als Vorlage
   * gespeichert. Abgelehnt → Meldung in `error`, keine Navigation, Ergebnis und
   * Seiten bleiben. Sonst Toasts, Zustand leeren, Bearbeitung öffnen.
   * Liefert `true`, wenn angelegt (bzw. vorgemerkt).
   */
  const importRecipe = async (): Promise<boolean> => {
    const recipe = result.value;
    const from = resultFrom.value;
    if (importing.value || !recipe || !from) return false;
    recipe.recipe_uuid ||= generateUUID();
    // Blobs vor clearPages() übernehmen; nur der Foto-Weg hat eine Vorlage
    const sourceBlobs = from === "images" ? pages.value.map((p) => p.blob) : [];

    importing.value = true;
    error.value = null;
    try {
      // imageurl lädt das Backend beim Speichern selbst herunter
      const appended = await store.appendRecipe(recipe);
      if (appended.status === "failed") {
        error.value = appendFailedMessage(appended.error);
        return false;
      }

      const warnings: string[] = [];
      let id: string;
      if (appended.status === "created") {
        id = appended.detail.id;
        if (sourceBlobs.length > 0) {
          warnings.push(...(await uploadSources(id, sourceBlobs)));
        }
      } else {
        id = recipe.recipe_uuid;
        warnings.push(
          sourceBlobs.length > 0
            ? `${LOCAL_PENDING_TEXT} Die Vorlage wurde nicht gespeichert.`
            : LOCAL_PENDING_TEXT,
        );
      }

      toast(`Rezept "${recipe.recipe_name}" importiert.`, "success");
      warnings.forEach((w) => toast(w, "warning"));
      resetFeedback();
      textInput.value = "";
      clearPages();
      onImported?.();
      // Bearbeitung des neuen Rezepts öffnen (Backend-ID bzw. lokale UUID)
      await router.push(editUrl(id, recipe.recipe_name));
      return true;
    } finally {
      importing.value = false;
      uploadProgress.value = { done: 0, total: 0 };
    }
  };

  return { importing, uploadProgress, importRecipe };
}
