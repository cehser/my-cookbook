import { useUndoToast, type RecipeRef } from "@/composables/useUndoToast";

const DELETED_TEXT = {
  ingredients: "Zutat gelöscht.",
  steps: "Schritt gelöscht.",
} as const;

/**
 * Zeile löschen ohne Rückfrage, mit „Rückgängig“ im Toast (Konzept Editor
 * 4.2, D6). Rückgängig setzt denselben Eintrag an dieselbe Stelle der Liste
 * zurück.
 */
export function useRowDelete(recipe: RecipeRef) {
  const { undoToast } = useUndoToast(recipe);

  function deleteRow(kind: "ingredients" | "steps", index: number) {
    const owner = recipe.value;
    if (!owner) return;
    const list: unknown[] = owner[kind];
    if (index < 0 || index >= list.length) return;
    const [removed] = list.splice(index, 1);
    undoToast(DELETED_TEXT[kind], () => {
      const target: unknown[] = owner[kind];
      target.splice(Math.min(index, target.length), 0, removed);
    });
  }

  return { deleteRow };
}
