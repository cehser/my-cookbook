/**
 * Übergang vom KI-Import in den Editor (7.1, A-02): Das erkannte Rezept
 * öffnet im Editor im Modus „neu“, die Seiten des Foto-Wegs liegen dort als
 * Vorlage im Entwurf. Angelegt wird erst beim Speichern im Editor, die Vorlage
 * danach hochgeladen. Eingabe, Erkennung und Ergebnis liegen in
 * `useImportPages.ts`, die Anzeige in `AIRecipeImport.vue`.
 */

import { useRouter } from "vue-router";
import { useImportPages } from "@/composables/useImportPages";
import { stageNewRecipe } from "@/composables/useNewRecipe";

export interface RecipeImportOptions {
  /** Vor der Navigation, z. B. um den Dialog zu schließen. */
  onOpened?: () => void;
}

export function useRecipeImport({ onOpened }: RecipeImportOptions = {}) {
  const router = useRouter();
  const {
    pages,
    result,
    resultFrom,
    rawJson,
    imageOrigin,
    textInput,
    clearPages,
    resetFeedback,
  } = useImportPages();

  /**
   * Erkanntes Rezept im Editor öffnen; der Zustand des Imports wird danach
   * geleert (Seiten, Text, Ergebnis). Liefert `false` ohne Ergebnis.
   */
  const openInEditor = async (): Promise<boolean> => {
    const recipe = result.value;
    const from = resultFrom.value;
    if (!recipe || !from) return false;
    // Blobs vor clearPages() übernehmen; nur der Foto-Weg hat eine Vorlage
    const sources = from === "images" ? pages.value.map((p) => p.blob) : [];
    // Erkanntes Rezept ist schon eine Änderung: Verlassen fragt
    const url = stageNewRecipe(recipe, {
      sources,
      changed: true,
      imageOrigin: imageOrigin.value,
    });
    // Rohantwort bleibt für Admins zur Fehlersuche stehen (Dialog wieder öffnen)
    const raw = rawJson.value;
    resetFeedback();
    rawJson.value = raw;
    textInput.value = "";
    clearPages();
    onOpened?.();
    await router.push(url);
    return true;
  };

  return { openInEditor };
}
