/**
 * Übergang vom KI-Import in den Editor (7.1, A-02): Das erkannte Rezept
 * öffnet im Editor im Modus „neu“, die Seiten des Foto-Wegs liegen dort als
 * Vorlage im Entwurf. Angelegt wird erst beim Speichern im Editor, die Vorlage
 * danach hochgeladen. Endete die Erkennung bei geschlossenem Dialog (W.66),
 * legt `saveAsDraft` das Rezept ohne Editor als Entwurf ab. Eingabe,
 * Erkennung und Ergebnis liegen in `useImportPages.ts`, die Anzeige in
 * `AIRecipeImport.vue`, die Meldung danach in `ImportNotice.vue`.
 */

import { useRouter } from "vue-router";
import { useImportPages } from "@/composables/useImportPages";
import {
  stageNewRecipe,
  writeNewRecipeDraft,
} from "@/composables/useNewRecipe";
import { useRecipeStore } from "@/store/recipeStore";
import { currentUserSub } from "@/auth/userManager";

export interface RecipeImportOptions {
  /** Vor der Navigation, z. B. um den Dialog zu schließen. */
  onOpened?: () => void;
}

/** Als Entwurf abgelegtes Rezept (UUID und Titel für den Link). */
export interface SavedDraft {
  uuid: string;
  name: string;
}

export function useRecipeImport({ onOpened }: RecipeImportOptions = {}) {
  const router = useRouter();
  const store = useRecipeStore();
  const { result, handOff, pendingResult } = useImportPages();

  /**
   * Erkanntes Rezept im Editor öffnen; der Zustand des Imports wird danach
   * geleert (Seiten, Text, Ergebnis). Liefert `false` ohne Ergebnis.
   */
  const openInEditor = async (): Promise<boolean> => {
    const handed = handOff();
    if (!handed) return false;
    // Erkanntes Rezept ist schon eine Änderung: Verlassen fragt
    const url = stageNewRecipe(handed.recipe, {
      sources: handed.sources,
      changed: true,
      imageOrigin: handed.imageOrigin,
    });
    onOpened?.();
    await router.push(url);
    return true;
  };

  /**
   * Erkanntes Rezept als neuen Entwurf des angemeldeten Nutzers ablegen
   * (Seiten des Foto-Wegs als Vorlage) und den Import leeren wie
   * `openInEditor`. Ohne `sub` oder wenn das Schreiben scheitert, bleibt das
   * Ergebnis im Dialog stehen: `null`.
   */
  const saveAsDraft = async (): Promise<SavedDraft | null> => {
    const pending = pendingResult();
    if (!pending) return null;
    const { recipe, sources, imageOrigin } = pending;
    // Entwürfe nur je Nutzer; beim Kaltstart setzt loadAllOnce store.userSub erst später
    const sub =
      store.userSub || (await currentUserSub().catch(() => null)) || null;
    if (!sub) return null;
    const uuid = await writeNewRecipeDraft(sub, recipe, sources);
    if (!uuid) return null;
    // Herkunftshinweis des Bilds (W.65) gehört nicht ins Rezept: als Vorlage
    // unter derselben UUID bereitlegen. Der Editor nimmt beim Öffnen das Rezept
    // aus dem Entwurf (geht vor), den Hinweis aus der Vorlage; gilt nur in
    // diesem Tab, nach dem Neuladen fehlt der Hinweis
    if (imageOrigin) {
      stageNewRecipe(
        { ...recipe, recipe_uuid: uuid },
        { changed: true, imageOrigin },
      );
    }
    // Inzwischen über den Dialog im Editor geöffnet: Der Entwurf hat dieselbe
    // UUID (kein zweiter Eintrag), dort ist schon geleert
    if (result.value === recipe) handOff();
    return { uuid, name: recipe.recipe_name };
  };

  return { openInEditor, saveAsDraft };
}
