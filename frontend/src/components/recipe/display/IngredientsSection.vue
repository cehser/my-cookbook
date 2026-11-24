<script setup lang="ts">
import { computed } from "vue";
import type { Ingredient, Section } from "@/types/recipe";
import { currentSectionOnly, effectiveSections } from "@/js/recipeSections";
import { textList } from "@/js/textList";
import { formatScaledAmount, hasFraction } from "@/js/quantity";
import ItemNotes from "./ItemNotes.vue";

const props = withDefaults(
  defineProps<{
    /** Vollständige Abschnittsliste des Rezepts (nie vorgefiltert, R-01) */
    sections: Section[];
    activeSection: string | null;
    ingredients: Ingredient[];
    /** Nur den aktiven Abschnitt zeigen („Nur aktuell“) */
    onlyCurrent?: boolean;
    /** Faktor der Portionen-Umrechnung */
    factor?: number;
  }>(),
  { onlyCurrent: false, factor: 1 },
);

const shownSections = computed(() => {
  const all = effectiveSections(props.sections, props.ingredients);
  return props.onlyCurrent ? currentSectionOnly(all, props.activeSection) : all;
});

function getSectionIngredients(sectionName: string) {
  return props.ingredients.filter((x) => (x.section ?? "") === sectionName);
}

function getUnit(ingredient: Ingredient) {
  return ingredient.amounts?.[0]?.unit || "";
}

/** Verarbeitung hinter dem Namen: „Zwiebel, fein gewürfelt“ (R-03) */
function processingText(ingredient: Ingredient) {
  return textList(ingredient.processing)
    .map((x) => x.trim())
    .filter(Boolean)
    .join(", ");
}

/**
 * Menge wie im PDF: Brüche unter 10, sonst 2 signifikante Stellen (U.26).
 * `spoken` ist die Dezimalzahl für Screenreader, wenn sichtbar ein Bruch
 * steht (VoiceOver und NVDA lesen ½ ⅓ … je nach Version und Stimme
 * verschieden oder gar nicht), sonst `null`.
 */
function formatAmount(ingredient: Ingredient) {
  const amount = ingredient.amounts?.[0]?.amount;
  const shown = formatScaledAmount(amount, props.factor);
  const decimal = formatScaledAmount(amount, props.factor, {
    fractions: false,
  });
  return { shown, spoken: hasFraction(shown) ? decimal : null };
}

const amounts = computed(
  () => new Map(props.ingredients.map((x) => [x, formatAmount(x)])),
);

function amountOf(ingredient: Ingredient) {
  return amounts.value.get(ingredient) ?? formatAmount(ingredient);
}
</script>

<template>
  <div class="ingredients-sections">
    <p v-if="!shownSections.length" class="ingredients-empty">
      <template v-if="activeSection">
        Keine Zutaten für „{{ activeSection }}“.
      </template>
      <template v-else>Keine Zutaten.</template>
    </p>
    <div
      v-for="section in shownSections"
      :key="'ing-section-' + section.section"
      class="ingredients-section"
      :class="{ active: section.section === activeSection }"
      :data-section="section.section"
    >
      <h3 v-if="section.section" class="h5">{{ section.section }}</h3>

      <div
        class="row mb-2 ingredient-row"
        v-for="(ingredient, idx) in getSectionIngredients(section.section)"
        :key="'ing-' + idx"
      >
        <div class="col-4 ingredient-amount">
          <template v-if="amountOf(ingredient).spoken !== null"
            ><span aria-hidden="true">{{ amountOf(ingredient).shown }}</span
            ><span class="visually-hidden amount-spoken">{{
              amountOf(ingredient).spoken
            }}</span></template
          ><template v-else>{{ amountOf(ingredient).shown }}</template>
          {{ getUnit(ingredient) }}
        </div>
        <div class="col-8 ingredient-name">
          {{ ingredient.name
          }}<span
            v-if="processingText(ingredient)"
            class="ingredient-processing"
            >, {{ processingText(ingredient) }}</span
          >
          <ItemNotes :notes="ingredient.notes" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ingredients-sections {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.ingredients-empty {
  margin: 0;
  color: var(--color-text-muted);
}

.ingredients-section {
  padding: var(--space-4);
  background: var(--color-surface);
  border-radius: var(--radius-md);
  border-left: 3px solid transparent;
  transition: all var(--transition-fast);
}

.ingredients-section.active {
  border-left-color: var(--color-primary);
  background: var(--color-primary-subtle);
}

.ingredients-section h3 {
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-semibold);
  margin-bottom: var(--space-4);
  color: var(--color-primary);
}

.ingredient-row {
  padding: var(--space-1) 0;
  border-bottom: 1px solid var(--color-divider);
}

.ingredient-row:last-child {
  border-bottom: none;
}

.ingredient-amount {
  font-weight: var(--font-weight-semibold);
  color: var(--color-text-muted);
}

/* Nur für Screenreader: beim Kopieren nicht „1½1,5 TL“ (U.26) */
.amount-spoken {
  -webkit-user-select: none;
  user-select: none;
}

.ingredient-name {
  color: var(--color-text);
}

.ingredient-processing {
  color: var(--color-text-muted);
}
</style>
