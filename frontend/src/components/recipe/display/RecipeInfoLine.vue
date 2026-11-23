<script setup lang="ts">
import { computed } from "vue";
import type { Recipe } from "@/types/recipe";
import { formatRecipeTime } from "@/js/formatRecipeTime";

/**
 * Infozeile unter dem Titel (R-04, U.21): Zeit, Portionen, Schwierigkeit,
 * nur vorhandene Werte. Mit Gesamtzeit nur diese, sonst alle vorhandenen
 * Einzelzeiten mit Kurzbezeichnung („Backen 45 Min.“).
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

interface Item {
  key: string;
  /** Icon; ohne Icon (weitere Einzelzeit) folgt der Eintrag dem ersten */
  icon?: string;
  /** Bezeichnung nur für Screenreader */
  hidden?: string;
  text: string;
}

function times(): Item[] {
  const total = formatRecipeTime(props.recipe.total_time);
  if (total) {
    return [
      { key: "total", icon: "bi-clock", hidden: "Gesamtzeit", text: total },
    ];
  }
  return (
    [
      ["prep", "Vorbereitung", props.recipe.prep_time],
      ["cook", "Kochen", props.recipe.cook_time],
      ["bake", "Backen", props.recipe.bake_time],
    ] as const
  )
    .map(([key, label, value]) => ({
      key,
      label,
      value: formatRecipeTime(value),
    }))
    .filter((t) => t.value)
    .map((t, i) => ({
      key: t.key,
      icon: i === 0 ? "bi-clock" : undefined,
      text: `${t.label} ${t.value}`,
    }));
}

const items = computed(() => {
  const list = times();
  if (props.portions && props.unit) {
    list.push({
      key: "yields",
      icon: "bi-people",
      hidden: "Menge",
      text: `${props.portions} ${props.unit}`,
    });
  }
  const difficulty = DIFFICULTY[props.recipe.difficulty ?? ""];
  if (difficulty) {
    list.push({
      key: "difficulty",
      icon: "bi-bar-chart",
      hidden: "Schwierigkeit",
      text: difficulty,
    });
  }
  return list;
});
</script>

<template>
  <ul v-if="items.length" class="info-line">
    <li v-for="item in items" :key="item.key">
      <i v-if="item.icon" class="bi" :class="item.icon" aria-hidden="true"></i>
      <span v-if="item.hidden" class="visually-hidden">{{ item.hidden }}:</span>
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

/* Umbruch zwischen den Einträgen; ein überlanger Eintrag bricht in sich */
.info-line li {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
  overflow-wrap: anywhere;
}

.info-line i {
  opacity: 0.75;
}
</style>
