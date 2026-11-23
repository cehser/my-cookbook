import { useToast } from "@/composables/useToast";
import { deleteFailedMessage } from "@/js/appendFeedback";
import { useRecipeStore } from "@/store/recipeStore";

export const RECIPE_DELETED_TEXT = "Rezept gelöscht.";

/**
 * Rezept löschen ohne Rückfrage, mit „Rückgängig“ im Toast (U.18, X-08):
 * Das Rezept verschwindet sofort, gesendet wird nach Ablauf der Frist
 * (`store.scheduleDelete`). Rückgängig setzt es an seine Stelle zurück.
 * Ob der Knopf erscheint, entscheidet `store.canDelete`. Nur innerhalb von
 * `BApp` verwenden (`useToast`).
 *
 * Anders als `useRowDelete` im Editor schließt der Toast nicht vorzeitig:
 * Sein Bezug ist die ID, nicht ein Objekt, das ersetzt werden kann; ein
 * Rückgängig nach Ablauf bewirkt nichts (`undoDelete` → `false`).
 */
export function useRecipeDelete() {
  const store = useRecipeStore();
  const { toast } = useToast();

  function failed(error: unknown): false {
    toast(deleteFailedMessage(error), "danger");
    return false;
  }

  /** `true`, wenn ausgeblendet und vorgemerkt; sonst Toast mit Grund. */
  async function deleteRecipe(idOrIndex: string | number): Promise<boolean> {
    const uuid =
      typeof idOrIndex === "string"
        ? idOrIndex
        : store.recipes[idOrIndex]?.recipe_uuid;
    if (!uuid) return failed(new Error("Rezept nicht gefunden"));
    const result = await store.scheduleDelete(uuid);
    if (result.status === "failed") return failed(result.error);
    toast(RECIPE_DELETED_TEXT, "info", {
      action: {
        label: "Rückgängig",
        onClick: () => void store.undoDelete(uuid),
      },
    });
    return true;
  }

  return { deleteRecipe };
}
