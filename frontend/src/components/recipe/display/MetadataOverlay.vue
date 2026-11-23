<script setup lang="ts">
import { computed } from "vue";
import type { Recipe } from "@/types/recipe";
import AppSheet from "@/components/common/AppSheet.vue";

const props = defineProps<{
  show: boolean;
  recipe: Recipe;
  yieldsValue: number | null;
  yieldsUnit: string | null;
}>();

defineEmits<{
  close: [];
}>();

const hasTimeInfo = computed(
  () =>
    !!(
      props.recipe.prep_time ||
      props.recipe.cook_time ||
      props.recipe.bake_time ||
      props.recipe.total_time
    ),
);

const difficultyLabel = computed(() => {
  if (!props.recipe.difficulty) return "";
  const difficulties: Record<string, string> = {
    easy: "Einfach",
    medium: "Mittel",
    hard: "Schwer",
  };
  return difficulties[props.recipe.difficulty] || "";
});

const difficultyClass = computed(() => {
  if (!props.recipe.difficulty) return "bg-secondary";
  const classes: Record<string, string> = {
    easy: "bg-success",
    medium: "bg-warning",
    hard: "bg-danger",
  };
  return classes[props.recipe.difficulty] || "bg-secondary";
});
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

      <div v-if="yieldsValue && yieldsUnit" class="meta-row">
        <i class="bi bi-calculator" aria-hidden="true"></i>
        <div>
          <strong>Menge</strong>
          <p>{{ yieldsValue }} {{ yieldsUnit }}</p>
        </div>
      </div>

      <div v-if="hasTimeInfo" class="meta-row">
        <i class="bi bi-clock" aria-hidden="true"></i>
        <div>
          <strong>Zeiten</strong>
          <p v-if="recipe.prep_time">
            Vorbereitung: {{ recipe.prep_time }} Min
          </p>
          <p v-if="recipe.cook_time">Kochen: {{ recipe.cook_time }} Min</p>
          <p v-if="recipe.bake_time">Backen: {{ recipe.bake_time }} Min</p>
          <p v-if="recipe.total_time">Gesamt: {{ recipe.total_time }} Min</p>
        </div>
      </div>

      <div v-if="recipe.difficulty" class="meta-row">
        <i class="bi bi-bar-chart" aria-hidden="true"></i>
        <div>
          <strong>Schwierigkeit</strong>
          <span class="badge" :class="difficultyClass">{{
            difficultyLabel
          }}</span>
        </div>
      </div>

      <div v-if="recipe.notes" class="meta-row">
        <i class="bi bi-journal-text" aria-hidden="true"></i>
        <div>
          <strong>Notizen</strong>
          <p>{{ recipe.notes }}</p>
        </div>
      </div>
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
</style>
