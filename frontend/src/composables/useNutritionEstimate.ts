import { computed, ref, type Ref } from "vue";
import { useOnline } from "@vueuse/core";
import { useRecipeStore } from "@/store/recipeStore";
import { useToast } from "@/composables/useToast";
import { nutritionFailedMessage } from "@/js/appendFeedback";
import { recipeNutrition } from "@/js/nutrition";
import type { Recipe } from "@/types/recipe";

/**
 * „Nährwerte schätzen“ in der Rezeptansicht (13.2): nur für Bearbeiter
 * (`allowed`), nicht für vorgemerkte Rezepte und Listenzeilen, offline
 * gesperrt. Läuft bis zu zwei Minuten: Toast beim Start, Ergebnis als Toast.
 * Nach Erfolg übernimmt die Ansicht nur `nutrition` laut Server (wie
 * `applyAdoptedImage`); Liste und Detail-Cache gleicht der Store an.
 */
export function useNutritionEstimate(
  recipe: Ref<Recipe | null | undefined>,
  allowed: Ref<boolean>,
) {
  const store = useRecipeStore();
  const { toast } = useToast();
  const online = useOnline();
  const busy = ref(false);

  /** Eintrag im ⋮-Menü überhaupt zeigen */
  const available = computed(() => {
    const current = recipe.value;
    return (
      allowed.value &&
      !!current &&
      !current.listOnly &&
      !store.localStatus(current.recipe_uuid)
    );
  });
  const hasEstimate = computed(() => !!recipeNutrition(recipe.value));
  /** Für den Knopf an veralteten Werten; `null` = keiner */
  const action = computed(() =>
    available.value ? { busy: busy.value, disabled: !online.value } : null,
  );

  async function estimate(): Promise<void> {
    const current = recipe.value;
    if (!current || busy.value || !online.value || !available.value) return;
    const uuid = current.recipe_uuid;
    busy.value = true;
    toast(
      "Nährwerte werden geschätzt, das dauert bis zu zwei Minuten.",
      "info",
    );
    try {
      const estimated = await store.estimateNutrition(uuid);
      const shown = recipe.value;
      if (shown?.recipe_uuid === uuid) shown.nutrition = estimated.nutrition;
      toast("Nährwerte geschätzt.", "success");
    } catch (e) {
      toast(nutritionFailedMessage(e), "danger");
    } finally {
      busy.value = false;
    }
  }

  return { available, hasEstimate, action, busy, online, estimate };
}
