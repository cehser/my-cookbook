import { watch, type Ref } from "vue";
import { useToast } from "@/composables/useToast";
import type { Recipe } from "@/types/recipe";

/** Bearbeitetes Rezept; Composables des Editors lesen nur `.value` */
export type RecipeRef = Readonly<Ref<Recipe | null>>;

/**
 * Toast mit „Rückgängig“ (5 s) für eine Änderung am bearbeiteten Rezept
 * (Konzept Editor 4.2, D4, D6). `undo` läuft nur, solange es dasselbe Rezept
 * ist. Wird das Rezept ersetzt (↶, Verwerfen, Entwurf), schließt der Toast
 * sofort: Sein Knopf hätte kein Ziel mehr.
 */
export function useUndoToast(recipe: RecipeRef) {
  const { toast } = useToast();

  function undoToast(text: string, undo: () => void) {
    const owner = recipe.value;
    if (!owner) return;
    const handle = toast(text, "info", {
      action: {
        label: "Rückgängig",
        onClick: () => {
          if (recipe.value === owner) undo();
        },
      },
    });
    const stop = watch(recipe, (current) => {
      if (current === owner) return;
      handle.hide();
      stop();
    });
    void handle.closed.finally(stop);
  }

  return { undoToast };
}
