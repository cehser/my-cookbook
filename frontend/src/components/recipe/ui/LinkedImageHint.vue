<script setup lang="ts">
import { ref, useId } from "vue";
import { useOnline } from "@vueuse/core";
import { useRecipeStore } from "@/store/recipeStore";
import { useToast } from "@/composables/useToast";
import { adoptImageFailedMessage } from "@/js/appendFeedback";
import type { Recipe } from "@/types/recipe";

/**
 * Hinweis „Bild nur verlinkt“ mit „Bild übernehmen“ (E6, U.22): Das Bild
 * liegt auf einer fremden Seite (`imageurl`), der Server lädt es herunter und
 * speichert es als Foto. Sichtbarkeit entscheidet der Aufrufer
 * (`showLinkedImageHint`). Erfolg: Toast und `adopted` mit dem Rezept laut
 * Server; 409 (U.25: schon ein Foto bzw. Link inzwischen geändert):
 * Hinweis mit dem Grund und `adopted` mit dem neu geladenen Rezept (ohne,
 * wenn das Neuladen scheiterte); Fehler: Toast mit dem Grund, `imageurl`
 * bleibt. Offline gesperrt.
 */
const props = defineProps<{ recipeId: string }>();
// `revision` nur nach Erfolg: Revision nach der Übernahme (Basis im Editor, 12.4)
const emit = defineEmits<{ adopted: [recipe: Recipe, revision?: string] }>();

const store = useRecipeStore();
const { toast } = useToast();
const online = useOnline();
const busy = ref(false);
const titleId = useId();

async function adopt() {
  if (busy.value || !online.value) return;
  busy.value = true;
  try {
    const { recipe, conflict, revision } = await store.adoptLinkedImage(
      props.recipeId,
    );
    // 409: kein Fehler, nur der Grund vom Server als Hinweis
    if (conflict) toast(adoptImageFailedMessage(conflict), "info");
    else toast("Bild übernommen.", "success");
    if (recipe && revision) emit("adopted", recipe, revision);
    else if (recipe) emit("adopted", recipe);
  } catch (e) {
    toast(adoptImageFailedMessage(e), "danger");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="linked-image-hint" role="group" :aria-labelledby="titleId">
    <i class="bi bi-link-45deg" aria-hidden="true"></i>
    <div class="linked-image-text">
      <p :id="titleId" class="linked-image-title">Bild nur verlinkt</p>
      <p class="linked-image-note">
        {{
          online
            ? "Es liegt auf einer fremden Seite und kann dort verschwinden."
            : "Bild übernehmen geht nur mit Verbindung."
        }}
      </p>
    </div>
    <button
      type="button"
      class="btn btn-outline-primary"
      :disabled="busy || !online"
      :aria-busy="busy"
      @click="adopt"
    >
      <span
        v-if="busy"
        class="spinner-border spinner-border-sm"
        aria-hidden="true"
      ></span>
      Bild übernehmen
    </button>
  </div>
</template>

<style scoped>
.linked-image-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-3);
  border: 1px solid var(--color-divider);
  border-radius: var(--radius-sm);
  color: var(--color-text-muted);
}

.linked-image-hint > .bi {
  font-size: 1.5rem;
}

.linked-image-text {
  flex: 1 1 12rem;
  min-width: 0;
}

.linked-image-text p {
  margin: 0;
}

.linked-image-title {
  font-weight: 600;
  color: var(--color-text);
}

.linked-image-note {
  font-size: var(--font-size-base);
}

.linked-image-hint .btn {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
}
</style>
