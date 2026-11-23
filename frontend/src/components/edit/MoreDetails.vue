<script setup lang="ts">
import { computed } from "vue";
import type { Recipe } from "@/types/recipe";
import { TIME_FIELDS, type TimeField } from "@/js/recipeTime";
import { formatRecipeTime } from "@/js/formatRecipeTime";

/**
 * „Weitere Angaben“ am Ende des Editors, zugeklappt (Konzept 5.6, D12,
 * E-09): Autor, Quelle, Zeiten, Schwierigkeit, Notizen, Exponent. Ändert
 * das übergebene Rezept direkt (wie bisher in `Edit.vue`).
 */
const props = defineProps<{ recipe: Recipe }>();

// Ein Quellfeld: beginnt mit http → source_url, sonst source_book
const source = computed({
  get: () => props.recipe.source_url || props.recipe.source_book || "",
  set(val: string) {
    if (/^https?:\/\//i.test(val)) {
      props.recipe.source_url = val;
      props.recipe.source_book = "";
    } else {
      props.recipe.source_book = val;
      props.recipe.source_url = "";
    }
  },
});

// Zeiten als ganze Minuten (U.20); ab 60 Min. zeigt ein Hinweis die Umrechnung
const TIMES = [
  { key: "prep_time", label: TIME_FIELDS.prep_time, placeholder: "15" },
  { key: "cook_time", label: TIME_FIELDS.cook_time, placeholder: "30" },
  { key: "bake_time", label: TIME_FIELDS.bake_time, placeholder: "45" },
  { key: "total_time", label: TIME_FIELDS.total_time, placeholder: "90" },
] as const;

/** Leer → `null`; sonst ganze, nicht negative Minuten (Rest ignoriert). */
function setTime(key: TimeField, event: Event) {
  const input = event.target as HTMLInputElement;
  const value = input.valueAsNumber;
  props.recipe[key] =
    input.value === "" || !Number.isFinite(value) || value < 0
      ? null
      : Math.round(value);
}

/** „= 1 Std. 30 Min.“ unter dem Feld, nur ab einer Stunde */
function timeHint(key: TimeField): string {
  const minutes = props.recipe[key];
  return typeof minutes === "number" && minutes >= 60
    ? `= ${formatRecipeTime(minutes)}`
    : "";
}
</script>

<template>
  <details class="more-details">
    <summary class="more-details-summary">
      <span class="more-details-title">Weitere Angaben</span>
      <span class="more-details-hint"
        >Autor, Quelle, Zeiten, Schwierigkeit, Notizen</span
      >
    </summary>

    <div class="row g-3 mt-1">
      <div class="col-lg-6">
        <label for="v2-author" class="form-label">Autor</label>
        <input
          id="v2-author"
          v-model="recipe.author"
          class="form-control"
          placeholder="Wer hat das Rezept?"
        />
      </div>
      <div class="col-lg-6">
        <label for="v2-source" class="form-label">Quelle</label>
        <input
          id="v2-source"
          v-model="source"
          class="form-control"
          placeholder="Link oder Buchtitel"
        />
      </div>
      <div v-for="t in TIMES" :key="t.key" class="col-6 col-lg-3">
        <label :for="`v2-${t.key}`" class="form-label"
          >{{ t.label }} (Min.)</label
        >
        <input
          :id="`v2-${t.key}`"
          :value="recipe[t.key] ?? ''"
          type="number"
          inputmode="numeric"
          min="0"
          step="1"
          class="form-control"
          :placeholder="t.placeholder"
          :aria-describedby="timeHint(t.key) ? `v2-${t.key}-hint` : undefined"
          @input="setTime(t.key, $event)"
        />
        <div v-if="timeHint(t.key)" :id="`v2-${t.key}-hint`" class="form-text">
          {{ timeHint(t.key) }}
        </div>
      </div>
      <div class="col-sm-6 col-lg-3">
        <label for="v2-difficulty" class="form-label">Schwierigkeit</label>
        <select
          id="v2-difficulty"
          v-model="recipe.difficulty"
          class="form-select"
        >
          <option :value="undefined">– keine Angabe –</option>
          <option value="easy">Einfach</option>
          <option value="medium">Mittel</option>
          <option value="hard">Schwer</option>
        </select>
      </div>
      <div class="col-sm-6 col-lg-3">
        <label for="v2-recalc-exp" class="form-label">Exponent</label>
        <input
          id="v2-recalc-exp"
          v-model.number="recipe.recalc_exp"
          type="number"
          inputmode="numeric"
          min="1"
          step="1"
          class="form-control"
          placeholder="1"
          aria-describedby="v2-recalc-exp-hint"
        />
        <div id="v2-recalc-exp-hint" class="form-text">
          Für das Mitrechnen der Mengen: 1 = linear. Größer z. B. für
          Backformen, deren Fläche mit dem Durchmesser wächst.
        </div>
      </div>
      <div class="col-lg-6">
        <label for="v2-notes" class="form-label">Notizen</label>
        <textarea
          id="v2-notes"
          v-model="recipe.notes"
          class="form-control"
          rows="3"
          placeholder="Zusätzliche Notizen …"
        ></textarea>
      </div>
    </div>
  </details>
</template>

<style scoped>
.more-details {
  margin-top: var(--space-5);
  border-top: 1px solid var(--color-border);
  padding-top: var(--space-2);
}

/* Ein Marker (E-09): eigener Pfeil, der Standard-Marker entfällt */
.more-details-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: var(--space-2);
  min-height: var(--action-btn-size);
  padding: var(--space-2) 0;
  cursor: pointer;
  user-select: none;
  list-style: none;
}

.more-details-summary::-webkit-details-marker {
  display: none;
}

.more-details-summary::before {
  content: "▸";
  display: inline-block;
  width: 1em;
  transition: transform var(--transition-fast);
}

.more-details[open] > .more-details-summary::before {
  transform: rotate(90deg);
}

.more-details-title {
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-semibold);
}

.more-details-hint {
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.more-details .form-label {
  margin-bottom: var(--space-1);
}

.more-details .form-control,
.more-details .form-select {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
}
</style>
