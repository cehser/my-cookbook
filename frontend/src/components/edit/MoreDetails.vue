<script setup lang="ts">
import { computed, reactive, watch } from "vue";
import type { Recipe } from "@/types/recipe";
import { TIME_FIELDS, parseMinutes, type TimeField } from "@/js/recipeTime";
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

// Zeiten als ganze Minuten (U.20); ab 60 Min. zeigt ein Hinweis die Umrechnung.
// Platzhalter mit „z. B.“, sonst wirken sie wie eingetragene Werte (W.64)
const TIMES = [
  { key: "prep_time", label: TIME_FIELDS.prep_time, placeholder: "z. B. 15" },
  { key: "cook_time", label: TIME_FIELDS.cook_time, placeholder: "z. B. 30" },
  { key: "bake_time", label: TIME_FIELDS.bake_time, placeholder: "z. B. 45" },
  { key: "total_time", label: TIME_FIELDS.total_time, placeholder: "z. B. 90" },
] as const;

const TIME_INPUT_HINT = "Minuten als Zahl, z. B. 90 oder 1:30";

const asText = (minutes: number | null | undefined) =>
  typeof minutes === "number" ? String(minutes) : "";

/**
 * Zeitfelder als Text wie die Mengenfelder (U.6): `parseMinutes` liest „90“,
 * „1:30“, „1,5 h“; leer heißt `null`. Unlesbares (auch negativ) wird rot
 * markiert und nicht übernommen, der Text bleibt bis zur Korrektur; solange
 * sperrt `Edit.vue` das Speichern (`findInvalidQuantity`, Fokus aufs Feld).
 */
const texts = reactive(
  Object.fromEntries(
    TIMES.map((t) => [t.key, asText(props.recipe[t.key])]),
  ) as Record<TimeField, string>,
);
const errors = reactive(
  Object.fromEntries(TIMES.map((t) => [t.key, ""])) as Record<
    TimeField,
    string
  >,
);

// Von außen geändert (Rückgängig, Verwerfen, Entwurf): Feld zieht nach,
// sofern es nicht schon denselben Wert zeigt
for (const { key } of TIMES) {
  watch(
    () => props.recipe[key],
    (value) => {
      if (parseMinutes(texts[key]) !== (value ?? null)) {
        texts[key] = asText(value);
        errors[key] = "";
      }
    },
  );
}

function onTimeInput(key: TimeField, event: Event) {
  const text = (event.target as HTMLInputElement).value;
  texts[key] = text;
  const minutes = text.trim() ? parseMinutes(text) : null;
  if (text.trim() && minutes === null) {
    errors[key] = TIME_INPUT_HINT;
    return;
  }
  errors[key] = "";
  if (minutes !== (props.recipe[key] ?? null)) props.recipe[key] = minutes;
}

/** „= 1 Std. 30 Min.“ unter dem Feld, nur ab einer Stunde */
function timeHint(key: TimeField): string {
  const minutes = props.recipe[key];
  return !errors[key] && typeof minutes === "number" && minutes >= 60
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
          :value="texts[t.key]"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          class="form-control"
          :class="{ 'is-invalid': errors[t.key] }"
          :placeholder="t.placeholder"
          :aria-invalid="errors[t.key] ? 'true' : undefined"
          :data-invalid-message="`${t.label} korrigieren (${TIME_INPUT_HINT}).`"
          :aria-describedby="
            errors[t.key] || timeHint(t.key) ? `v2-${t.key}-hint` : undefined
          "
          @input="onTimeInput(t.key, $event)"
        />
        <div
          v-if="errors[t.key]"
          :id="`v2-${t.key}-hint`"
          class="invalid-feedback d-block"
        >
          {{ errors[t.key] }}
        </div>
        <div
          v-else-if="timeHint(t.key)"
          :id="`v2-${t.key}-hint`"
          class="form-text"
        >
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
