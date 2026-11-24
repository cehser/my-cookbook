<script setup lang="ts">
import { computed } from "vue";
import type { Recipe } from "@/types/recipe";
import { infoTimes } from "@/js/formatRecipeTime";
import { DIFFICULTY_LABELS } from "@/js/recipeLabels";

/**
 * Infozeile unter dem Titel (R-04, U.21, W.64): Zeiten, Portionen,
 * Schwierigkeit, nur vorhandene Werte. Die Zeiten bilden eine Gruppe mit
 * einer Uhr: Gesamtzeit zuerst (Bezeichnung nur für Screenreader), danach
 * die vorhandenen Einzelzeiten mit Kurzbezeichnung, getrennt durch „·“
 * („🕐 1 Std. 40 Min. · Backen 45 Min.“). Der Punkt ist `aria-hidden`,
 * Screenreader hören stattdessen ein Komma. Er gehört zur Zeit davor (W.67),
 * damit keine umgebrochene Zeile mit „·“ beginnt.
 */
const props = defineProps<{
  recipe: Recipe;
  /** Angezeigte Portionen (umgerechnet), `null` ohne `yields` */
  portions: number | null;
  unit: string | null;
}>();

interface Item {
  key: string;
  icon: string;
  /** Bezeichnung nur für Screenreader */
  hidden: string;
  text: string;
}

const times = computed(() =>
  infoTimes(props.recipe).map((t) =>
    t.key === "total"
      ? { key: t.key, hidden: `${t.label}:`, text: t.text }
      : { key: t.key, hidden: "", text: `${t.label} ${t.text}` },
  ),
);

const items = computed(() => {
  const list: Item[] = [];
  if (props.portions && props.unit) {
    list.push({
      key: "yields",
      icon: "bi-people",
      hidden: "Menge",
      text: `${props.portions} ${props.unit}`,
    });
  }
  const difficulty = DIFFICULTY_LABELS[props.recipe.difficulty ?? ""];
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
  <ul v-if="times.length || items.length" class="info-line">
    <li v-if="times.length" class="info-times">
      <i class="bi bi-clock" aria-hidden="true"></i>
      <span v-for="(t, i) in times" :key="t.key" class="info-time">
        <span v-if="t.hidden" class="visually-hidden">{{ t.hidden }}</span>
        {{ t.text }}
        <template v-if="i < times.length - 1">
          <span class="info-sep" aria-hidden="true"> · </span>
          <span class="visually-hidden">, </span>
        </template>
      </span>
    </li>
    <li v-for="item in items" :key="item.key">
      <i class="bi" :class="item.icon" aria-hidden="true"></i>
      <span class="visually-hidden">{{ item.hidden }}:</span>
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

/*
 * Zeitgruppe bricht zwischen den Zeiten um (W.67): Jede Zeit hält ihren
 * nachfolgenden „·“ ohne Umbruch fest, umbrechen kann es nur nach dem Punkt.
 * Er steht so am Ende der oberen Zeile, die Folgezeile beginnt mit einer Zeit.
 * Nicht die ganze Gruppe `nowrap`: dann liefe sie bei 375 px über.
 */
.info-line .info-times {
  flex-wrap: wrap;
}

.info-time {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  white-space: nowrap;
}

.info-line i,
.info-sep {
  opacity: 0.75;
}
</style>
