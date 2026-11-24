<script setup lang="ts">
import { computed } from "vue";
import type { Recipe } from "@/types/recipe";
import { nutritionSummary } from "@/js/nutrition";

/**
 * Nährwerte unter der Infozeile (13.2): kompakte Zeile, aufklappbar mit den
 * Annahmen je Zutat (`<details>`). Ohne Schätzung nichts. Bei `stale` steht
 * „veraltet“ daneben, für Bearbeiter mit „Neu schätzen“ (`action`, sonst
 * `null`). Den Aufruf selbst macht der Aufrufer (`estimate`).
 */
const props = defineProps<{
  recipe: Recipe;
  /** Knopf „Neu schätzen“ bei veralteten Werten; `null` = keiner */
  action: { busy: boolean; disabled: boolean } | null;
}>();
const emit = defineEmits<{ estimate: [] }>();

const summary = computed(() => nutritionSummary(props.recipe));
</script>

<template>
  <div v-if="summary" class="recipe-nutrition">
    <details>
      <summary>
        <span aria-hidden="true">
          <i class="bi bi-fire"></i>
          {{ summary.values }}
          <span class="nutrition-per">{{ summary.per }}</span>
        </span>
        <span class="visually-hidden">{{ summary.spoken }}</span>
      </summary>
      <ul v-if="summary.items.length" class="nutrition-items">
        <li v-for="(item, i) in summary.items" :key="i">
          <span class="nutrition-name">{{ item.ingredient }}</span>
          <span class="nutrition-amount"
            >{{ item.grams }} · {{ item.kcal }}</span
          >
        </li>
      </ul>
      <p class="nutrition-note">
        Mengen und Werte hat die KI angenommen, für rohe Zutaten.
      </p>
    </details>
    <div v-if="summary.stale" class="nutrition-stale">
      <span class="badge nutrition-badge">veraltet</span>
      <span class="nutrition-stale-text">Zutaten oder Portionen geändert.</span>
      <button
        v-if="action"
        type="button"
        class="btn btn-outline-primary btn-sm"
        :disabled="action.busy || action.disabled"
        :aria-busy="action.busy"
        @click="emit('estimate')"
      >
        <span
          v-if="action.busy"
          class="spinner-border spinner-border-sm"
          aria-hidden="true"
        ></span>
        Neu schätzen
      </button>
    </div>
  </div>
</template>

<style scoped>
.recipe-nutrition {
  margin-bottom: var(--space-4);
  font-size: var(--font-size-base);
}

summary {
  cursor: pointer;
  /* Antippbar wie die übrigen Bedienelemente */
  min-height: var(--action-btn-size);
  display: list-item;
  padding: var(--space-2) 0;
}

summary .bi {
  opacity: 0.75;
}

.nutrition-per {
  color: var(--color-text-muted);
}

.nutrition-items {
  margin: var(--space-1) 0 var(--space-2);
  padding: 0;
  list-style: none;
}

.nutrition-items li {
  display: flex;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-1) 0;
  border-bottom: 1px solid var(--color-divider);
}

.nutrition-name {
  min-width: 0;
  overflow-wrap: anywhere;
}

.nutrition-amount {
  flex: none;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.nutrition-note,
.nutrition-stale-text {
  margin: 0;
  color: var(--color-text-muted);
}

.nutrition-stale {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.nutrition-badge {
  /* wie LocalStatusBadge (Kontrast laut Tabelle 6.5) */
  background-color: var(--color-warning-bg);
  color: var(--color-warning-text);
}

.nutrition-stale .btn {
  min-height: var(--action-btn-size);
}
</style>
