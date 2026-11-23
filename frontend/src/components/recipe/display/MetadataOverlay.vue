<script setup lang="ts">
import { computed } from "vue";
import type { Recipe } from "@/types/recipe";
import AppSheet from "@/components/common/AppSheet.vue";
import { formatRecipeTime } from "@/js/formatRecipeTime";

const props = defineProps<{
  show: boolean;
  recipe: Recipe;
}>();

defineEmits<{
  close: [];
}>();

// Gesamtzeit, Portionen, Schwierigkeit und Notizen stehen seit U.4 in der
// Ansicht (Infozeile, Notizblock); hier bleibt der Rest.
const times = computed(() =>
  (
    [
      ["Vorbereitung", props.recipe.prep_time],
      ["Kochen", props.recipe.cook_time],
      ["Backen", props.recipe.bake_time],
      ["Gesamt", props.recipe.total_time],
    ] as const
  )
    .map(([label, value]) => ({ label, value: formatRecipeTime(value) }))
    .filter((t) => t.value),
);

const isEmpty = computed(
  () =>
    !props.recipe.author &&
    !props.recipe.source_url &&
    !props.recipe.source_book &&
    !times.value.length,
);
</script>

<template>
  <AppSheet
    :open="show"
    title="Informationen"
    icon="bi-info-circle"
    @update:open="!$event && $emit('close')"
  >
    <div class="metadata-content">
      <div v-if="recipe.author" class="meta-row">
        <i class="bi bi-person" aria-hidden="true"></i>
        <div>
          <strong>Autor</strong>
          <p>{{ recipe.author }}</p>
        </div>
      </div>

      <div v-if="recipe.source_url || recipe.source_book" class="meta-row">
        <i class="bi bi-link-45deg" aria-hidden="true"></i>
        <div>
          <strong>Quelle</strong>
          <a v-if="recipe.source_url" :href="recipe.source_url" target="_blank">
            {{ recipe.source_url }}
          </a>
          <p v-if="recipe.source_book">{{ recipe.source_book }}</p>
        </div>
      </div>

      <div v-if="times.length" class="meta-row">
        <i class="bi bi-clock" aria-hidden="true"></i>
        <div>
          <strong>Zeiten</strong>
          <p v-for="t in times" :key="t.label" class="meta-time">
            {{ t.label }}: {{ t.value }}
          </p>
        </div>
      </div>

      <p v-if="isEmpty" class="meta-empty">Keine weiteren Angaben.</p>
    </div>
  </AppSheet>
</template>

<style scoped>
.metadata-content {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.meta-row {
  display: flex;
  gap: var(--space-4);
  padding: var(--space-4);
  background: var(--color-surface);
  border-radius: var(--radius-md);
  align-items: start;
}

.meta-row i {
  font-size: var(--font-size-xl);
  color: var(--color-text-muted);
  min-width: 24px;
}

.meta-row strong {
  display: block;
  margin-bottom: var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.meta-row p {
  margin: 0;
  font-size: var(--font-size-md);
}

.meta-row a {
  word-break: break-all;
}

.meta-empty {
  margin: 0;
  color: var(--color-text-muted);
}
</style>
