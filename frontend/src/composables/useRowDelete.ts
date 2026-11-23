import { watch, type Ref } from "vue";
import { useToast } from "@/composables/useToast";
import type { Recipe } from "@/types/recipe";

const DELETED_TEXT = {
  ingredients: "Zutat gelöscht.",
  steps: "Schritt gelöscht.",
} as const;

/**
 * Zeile löschen ohne Rückfrage, mit „Rückgängig“ im Toast (5 s, Konzept
 * Editor 4.2, D6). Rückgängig setzt denselben Eintrag an dieselbe Stelle der
 * Liste zurück. Wird das Rezept ersetzt (↶, Verwerfen, Entwurf), schließt
 * der Toast sofort: Sein Knopf hätte kein Ziel mehr.
 */
export function useRowDelete(recipe: Ref<Recipe | null>) {
  const { toast } = useToast();

  function deleteRow(kind: "ingredients" | "steps", index: number) {
    const owner = recipe.value;
    if (!owner) return;
    const list: unknown[] = owner[kind];
    if (index < 0 || index >= list.length) return;
    const [removed] = list.splice(index, 1);
    const handle = toast(DELETED_TEXT[kind], "info", {
      action: {
        label: "Rückgängig",
        onClick: () => {
          if (recipe.value !== owner) return;
          const target: unknown[] = owner[kind];
          target.splice(Math.min(index, target.length), 0, removed);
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

  return { deleteRow };
}
