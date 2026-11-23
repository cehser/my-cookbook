<script setup lang="ts">
import { ref, useId, watch } from "vue";
import { useQuantityInput } from "@/composables/useQuantityInput";
import type { Recipe } from "@/types/recipe";

/**
 * „Ergibt [6] [Portionen]“ (Konzept 5.1, E-04, E-07). Die Anzahl ist ein
 * Textfeld mit Parser (`js/quantity.ts`): „1,5“, „½“, „1 1/2“. Leer heißt
 * „keine Angabe“ (`value` mit `null`), Unlesbares oder 0 wird rot markiert
 * und nicht übernommen.
 */
const props = defineProps<{ recipe: Recipe }>();
const recalc = defineModel<boolean>("recalc", { required: true });

const emit = defineEmits<{
  /** Neue Anzahl (`null` = keine Angabe), mit der Einheit aus dem Feld */
  value: [value: number | null, unit: string];
  unit: [unit: string];
}>();

const id = useId();
const hintId = `${id}-hint`;

const unitText = ref(props.recipe.yields?.[0]?.unit ?? "");
const {
  text,
  error,
  onInput: onValueInput,
} = useQuantityInput(() => props.recipe.yields?.[0]?.value ?? null, {
  validate: (v) => (v !== null && v <= 0 ? "Mehr als 0, oder leer lassen" : ""),
  onValue: (v) => emit("value", v, unitText.value),
});
watch(
  () => props.recipe.yields?.[0]?.unit,
  (unit) => {
    if (unit !== undefined) unitText.value = unit;
  },
);

function onUnitInput(ev: Event) {
  unitText.value = (ev.target as HTMLInputElement).value;
  emit("unit", unitText.value);
}
</script>

<template>
  <div class="yields-field">
    <div class="yields-row">
      <label :for="id" class="yields-label">Ergibt</label>
      <input
        :id="id"
        type="text"
        inputmode="decimal"
        autocomplete="off"
        class="form-control yields-value"
        :class="{ 'is-invalid': error }"
        placeholder="4"
        :value="text"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="error ? hintId : undefined"
        @input="onValueInput"
      />
      <label :for="`${id}-unit`" class="visually-hidden">Einheit</label>
      <input
        :id="`${id}-unit`"
        type="text"
        autocomplete="off"
        class="form-control yields-unit"
        placeholder="Portionen"
        :value="unitText"
        @input="onUnitInput"
      />
    </div>
    <div v-if="error" :id="hintId" class="invalid-feedback d-block">
      {{ error }}
    </div>
    <div class="form-check form-switch yields-recalc">
      <input
        :id="`${id}-recalc`"
        v-model="recalc"
        class="form-check-input"
        type="checkbox"
        :aria-describedby="`${id}-recalc-hint`"
      />
      <label class="form-check-label" :for="`${id}-recalc`"
        >Mengen beim Ändern mitrechnen</label
      >
      <div :id="`${id}-recalc-hint`" class="form-text">
        Passt die Zutatenmengen an, wenn du die Anzahl änderst.
      </div>
    </div>
  </div>
</template>

<style scoped>
.yields-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.yields-label {
  margin: 0;
  font-weight: var(--font-weight-medium);
}

.yields-value {
  width: 5.5rem;
  flex-shrink: 0;
}

.yields-unit {
  flex: 1;
  min-width: 0;
  max-width: 16rem;
}

.yields-row .form-control {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
}

.yields-recalc {
  margin-top: var(--space-2);
  min-height: var(--action-btn-size);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: var(--space-2);
  padding-left: 0;
}

.yields-recalc .form-check-input {
  float: none;
  width: 2.75rem;
  height: 1.5rem;
  margin: 0;
}

.yields-recalc .form-text {
  flex-basis: 100%;
  margin-top: 0;
}
</style>
