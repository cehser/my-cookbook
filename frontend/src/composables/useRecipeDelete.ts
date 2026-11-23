import { useToast } from "@/composables/useToast";
import { deleteFailedMessage } from "@/js/appendFeedback";
import { useRecipeStore } from "@/store/recipeStore";
import type { UndoResult } from "@/store/scheduledDeletes";

export const RECIPE_DELETED_TEXT = "Rezept gelöscht.";
export const UNDO_TOO_LATE_TEXT = "Zu spät – Rezept ist gelöscht.";
export const UNDO_FAILED_TEXT =
  "Rückgängig nicht möglich (Speicher auf diesem Gerät): Rezept wird gelöscht.";

/**
 * Rezept löschen ohne Rückfrage, mit „Rückgängig“ im Toast (U.18, X-08):
 * Das Rezept verschwindet sofort, gesendet wird nach Ablauf der Frist
 * (`store.scheduleDelete`). Rückgängig setzt es an seine Stelle zurück.
 * Ob der Knopf erscheint, entscheidet `store.canDelete`. Nur innerhalb von
 * `BApp` verwenden (`useToast`).
 *
 * Der Toast läuft genau bis `dueAt` und hält unter der Maus nicht an
 * (`noHoverPause`): Sein Knopf gilt nur bis zum Senden. Ein Rückgängig, das
 * trotzdem zu spät kommt oder scheitert, meldet das.
 *
 * Nicht über `useUndoToast` (Editor): Der bindet den Toast an ein
 * ersetzbares Rezept-Objekt und kennt weder Frist noch Ergebnis des
 * Rückgängig; Bezug ist hier die ID mit ihrer Frist.
 */
export function useRecipeDelete() {
  const store = useRecipeStore();
  const { toast } = useToast();

  function failed(error: unknown): false {
    toast(deleteFailedMessage(error), "danger");
    return false;
  }

  function reportUndo(result: UndoResult) {
    if (result === "too-late") toast(UNDO_TOO_LATE_TEXT, "warning");
    else if (result === "failed") toast(UNDO_FAILED_TEXT, "danger");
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
      durationMs: Math.max(0, result.dueAt - Date.now()),
      noHoverPause: true,
      action: {
        label: "Rückgängig",
        onClick: () => void store.undoDelete(uuid).then(reportUndo),
      },
    });
    return true;
  }

  return { deleteRecipe };
}
