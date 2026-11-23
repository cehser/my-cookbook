<script setup lang="ts">
import { computed } from "vue";
import type { Recipe } from "@/types/recipe";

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

const TIMES = [
  { key: "prep_time", label: "Vorbereitung", placeholder: "15 Min." },
  { key: "cook_time", label: "Koch-/Bratzeit", placeholder: "30 Min." },
  { key: "bake_time", label: "Backzeit", placeholder: "45 Min." },
  { key: "total_time", label: "Gesamtzeit", placeholder: "1 Std. 30 Min." },
] as const;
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
        <label :for="`v2-${t.key}`" class="form-label">{{ t.label }}</label>
        <input
          :id="`v2-${t.key}`"
          v-model="recipe[t.key]"
          class="form-control"
          :placeholder="t.placeholder"
        />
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
