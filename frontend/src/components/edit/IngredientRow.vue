<script setup lang="ts">
import { computed, nextTick, ref, useId } from "vue";
import { useTextareaAutosize } from "@vueuse/core";
import RowMenu from "@/components/edit/RowMenu.vue";
import { useQuantityInput } from "@/composables/useQuantityInput";
import { textList } from "@/js/textList";
import type { Ingredient } from "@/types/recipe";

/**
 * Zutatzeile `[Menge][Einheit][Name][⋯]` (Konzept Editor 4.2, D5 A, 5.2).
 * „Weiter“ (Enter) springt Menge → Einheit → Name → `next` (nächste Zeile
 * bzw. neue Zeile, das entscheidet die Liste). Notiz und Verarbeitung als
 * Zusatzzeilen, nur wenn vorhanden; hinzufügen über das ⋯-Menü, das Feld
 * bekommt sofort den Fokus (E-15). Die Zeile zeigt `amounts[0]`, weitere
 * Mengen bleiben erhalten.
 */
const props = defineProps<{
  ingredient: Ingredient;
  canMoveUp: boolean;
  canMoveDown: boolean;
  targetSections: string[];
}>();

const emit = defineEmits<{
  update: [value: Ingredient];
  delete: [];
  move: [direction: "up" | "down"];
  "move-to": [section: string];
  /** „Weiter“ im Namensfeld */
  next: [];
}>();

const id = useId();
const amountRef = ref<HTMLInputElement | null>(null);
const unitRef = ref<HTMLInputElement | null>(null);
const notesRef = ref<HTMLTextAreaElement | null>(null);
const processingRef = ref<HTMLInputElement | null>(null);

// Feld vorhanden = Eintrag im Array, auch leer: Das Feld bleibt beim Leeren
// stehen, erst ✕ oder das Menü entfernt es; leere Einträge fallen beim
// Speichern weg (js/recipeRows.ts). Altbestand: einzelner Text statt Liste
// (textList wie die Rezeptansicht)
const notes = computed(() => textList(props.ingredient.notes));
const processing = computed(() => textList(props.ingredient.processing));
const hasNotes = computed(() => notes.value.length > 0);
const hasProcessing = computed(() => processing.value.length > 0);
const notesText = computed(() => notes.value.join("\n"));
const processingText = computed(() => processing.value.join(", "));
const name = computed(() => props.ingredient.name);
const menuLabel = computed(() =>
  props.ingredient.name.trim()
    ? `Aktionen für ${props.ingredient.name.trim()}`
    : "Aktionen für Zutat",
);

const { textarea: nameRef } = useTextareaAutosize({ input: name });

function clone(): Ingredient {
  const u = JSON.parse(JSON.stringify(props.ingredient)) as Ingredient;
  if (!u.amounts?.length) u.amounts = [{ amount: null, unit: "" }];
  return u;
}

function patch(change: (u: Ingredient) => void) {
  const u = clone();
  change(u);
  emit("update", u);
}

const amount = useQuantityInput(
  () => props.ingredient.amounts?.[0]?.amount ?? null,
  { onValue: (v) => patch((u) => (u.amounts[0]!.amount = v)) },
);

function onUnitInput(ev: Event) {
  const value = (ev.target as HTMLInputElement).value;
  patch((u) => (u.amounts[0]!.unit = value));
}

function onNameInput(ev: Event) {
  const el = ev.target as HTMLTextAreaElement;
  // Kein Umbruch im Namen (Einfügen mit Zeilenumbruch)
  const value = el.value.replace(/\s*\n\s*/g, " ");
  if (value !== el.value) el.value = value;
  patch((u) => (u.name = value));
}

function onEnter(ev: KeyboardEvent, next: () => void) {
  if (ev.isComposing) return;
  ev.preventDefault();
  next();
}

async function toggleNotes() {
  const adding = !hasNotes.value;
  patch((u) => (u.notes = adding ? [""] : []));
  if (adding) {
    await nextTick();
    notesRef.value?.focus();
  }
}

async function toggleProcessing() {
  const adding = !hasProcessing.value;
  patch((u) => (u.processing = adding ? [""] : []));
  if (adding) {
    await nextTick();
    processingRef.value?.focus();
  }
}

function onNotesInput(ev: Event) {
  const text = (ev.target as HTMLTextAreaElement).value;
  patch((u) => (u.notes = text.split("\n")));
}

function onProcessingInput(ev: Event) {
  const text = (ev.target as HTMLInputElement).value;
  patch((u) => (u.processing = [text]));
}

function focus(field: "amount" | "name" = "amount") {
  (field === "amount" ? amountRef.value : nameRef.value)?.focus();
}

defineExpose({ focus });
</script>

<template>
  <div class="ingredient-row">
    <div class="ingredient-row-main">
      <span
        class="drag-handle"
        title="Ziehen zum Verschieben"
        aria-hidden="true"
      >
        <i class="bi bi-grip-vertical"></i>
      </span>

      <label :for="`${id}-amount`" class="visually-hidden">Menge</label>
      <input
        :id="`${id}-amount`"
        ref="amountRef"
        type="text"
        inputmode="decimal"
        enterkeyhint="next"
        autocomplete="off"
        class="form-control ingredient-amount"
        :class="{ 'is-invalid': amount.error.value }"
        placeholder="Menge"
        data-field="amount"
        :value="amount.text.value"
        :aria-invalid="amount.error.value ? 'true' : undefined"
        :aria-describedby="amount.error.value ? `${id}-hint` : undefined"
        @input="amount.onInput"
        @keydown.enter="onEnter($event, () => unitRef?.focus())"
      />

      <label :for="`${id}-unit`" class="visually-hidden">Einheit</label>
      <input
        :id="`${id}-unit`"
        ref="unitRef"
        type="text"
        enterkeyhint="next"
        autocomplete="off"
        autocapitalize="none"
        class="form-control ingredient-unit"
        placeholder="Einheit"
        list="ingredient-units-list"
        data-field="unit"
        :value="ingredient.amounts?.[0]?.unit ?? ''"
        @input="onUnitInput"
        @keydown.enter="onEnter($event, () => nameRef?.focus())"
      />

      <label :for="`${id}-name`" class="visually-hidden">Zutat</label>
      <textarea
        :id="`${id}-name`"
        ref="nameRef"
        rows="1"
        enterkeyhint="next"
        class="form-control ingredient-name"
        placeholder="Zutat"
        data-field="name"
        :value="ingredient.name"
        @input="onNameInput"
        @keydown.enter="onEnter($event, () => emit('next'))"
      ></textarea>

      <RowMenu
        :label="menuLabel"
        :has-notes="hasNotes"
        with-processing
        :has-processing="hasProcessing"
        :can-move-up="canMoveUp"
        :can-move-down="canMoveDown"
        :target-sections="targetSections"
        @toggle-notes="toggleNotes"
        @toggle-processing="toggleProcessing"
        @move="emit('move', $event)"
        @move-to="emit('move-to', $event)"
        @delete="emit('delete')"
      />
    </div>

    <div
      v-if="amount.error.value"
      :id="`${id}-hint`"
      class="invalid-feedback d-block ingredient-extra"
    >
      {{ amount.error.value }}
    </div>

    <div v-if="hasProcessing" class="ingredient-extra row-extra">
      <span class="row-extra-mark" aria-hidden="true">↳</span>
      <label :for="`${id}-processing`" class="visually-hidden"
        >Verarbeitung</label
      >
      <input
        :id="`${id}-processing`"
        ref="processingRef"
        type="text"
        autocomplete="off"
        class="form-control"
        placeholder="Verarbeitung, z. B. fein gewürfelt"
        data-field="processing"
        :value="processingText"
        @input="onProcessingInput"
      />
      <button
        type="button"
        class="row-extra-remove"
        title="Verarbeitung entfernen"
        aria-label="Verarbeitung entfernen"
        @click="toggleProcessing"
      >
        <i class="bi bi-x-lg" aria-hidden="true"></i>
      </button>
    </div>

    <div v-if="hasNotes" class="ingredient-extra row-extra">
      <span class="row-extra-mark" aria-hidden="true">↳</span>
      <label :for="`${id}-notes`" class="visually-hidden">Notiz</label>
      <textarea
        :id="`${id}-notes`"
        ref="notesRef"
        rows="1"
        class="form-control"
        placeholder="Notiz"
        data-field="notes"
        :value="notesText"
        @input="onNotesInput"
      ></textarea>
      <button
        type="button"
        class="row-extra-remove"
        title="Notiz entfernen"
        aria-label="Notiz entfernen"
        @click="toggleNotes"
      >
        <i class="bi bi-x-lg" aria-hidden="true"></i>
      </button>
    </div>
  </div>
</template>

<style scoped>
.ingredient-row {
  margin-bottom: var(--space-2);
}

.ingredient-row-main {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.ingredient-row .form-control {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
  padding-left: var(--space-2);
  padding-right: var(--space-2);
}

/* Konzept 4.2: Menge 64, Einheit 76, Rest für den Namen */
.ingredient-amount {
  width: 64px;
  flex-shrink: 0;
}

.ingredient-unit {
  width: 76px;
  flex-shrink: 0;
}

.ingredient-row .ingredient-amount,
.ingredient-row .ingredient-unit {
  padding-left: 6px;
  padding-right: 6px;
}

/* Mitwachsend: lange Namen brechen um statt abgeschnitten zu werden */
.ingredient-name {
  flex: 1;
  min-width: 0;
  resize: none;
  overflow: hidden;
  line-height: 1.35;
  /* einzeilig auf Höhe der Nachbarfelder (44 pt) */
  padding-top: 10px;
  padding-bottom: 10px;
}

.ingredient-amount.is-invalid {
  background-image: none;
  padding-right: var(--space-2);
}
</style>
