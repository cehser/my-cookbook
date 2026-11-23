<script setup lang="ts">
import { computed } from "vue";
import type { Recipe } from "@/types/recipe";
import { formatRecipeTime } from "@/js/formatRecipeTime";

/**
 * Infozeile unter dem Titel (R-04): Gesamtzeit, Portionen, Schwierigkeit,
 * nur vorhandene Werte. Einzelzeiten, Autor und Quelle bleiben im Info-Sheet.
 */
const props = defineProps<{
  recipe: Recipe;
  /** Angezeigte Portionen (umgerechnet), `null` ohne `yields` */
  portions: number | null;
  unit: string | null;
}>();

const DIFFICULTY: Record<string, string> = {
  easy: "Einfach",
  medium: "Mittel",
  hard: "Schwer",
};

const items = computed(() => {
  const list: { icon: string; label: string; text: string }[] = [];
  const total = formatRecipeTime(props.recipe.total_time);
  if (total) list.push({ icon: "bi-clock", label: "Gesamtzeit", text: total });
  if (props.portions && props.unit) {
    list.push({
      icon: "bi-people",
      label: "Menge",
      text: `${props.portions} ${props.unit}`,
    });
  }
  const difficulty = DIFFICULTY[props.recipe.difficulty ?? ""];
  if (difficulty) {
    list.push({
      icon: "bi-bar-chart",
      label: "Schwierigkeit",
      text: difficulty,
    });
  }
  return list;
});
</script>

<template>
  <ul v-if="items.length" class="info-line">
    <li v-for="item in items" :key="item.label">
      <i class="bi" :class="item.icon" aria-hidden="true"></i>
      <span class="visually-hidden">{{ item.label }}:</span>
      {{ item.text }}
    </li>
  </ul>
</template>

<style scoped>
.info-line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-4);
  margin: var(--space-2) 0 0;
  padding: 0;
  list-style: none;
  font-size: var(--font-size-base);
}

.info-line li {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  white-space: nowrap;
}

.info-line i {
  opacity: 0.75;
}
</style>
