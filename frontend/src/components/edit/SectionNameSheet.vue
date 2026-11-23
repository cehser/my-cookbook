<script setup lang="ts">
import { ref, useId, watch } from "vue";
import AppSheet from "@/components/common/AppSheet.vue";

/**
 * Namensabfrage für Abschnitte (Konzept Editor 4.1 B, Skizze 5.2): Aufteilen
 * (zwei Felder), Umbenennen und „+ Abschnitt“ (ein Feld). `submit` führt die
 * Änderung aus und liefert je Feld einen Hinweis oder `null`; nur ohne
 * Hinweis schließt das Sheet (Regel 2).
 */
const props = withDefaults(
  defineProps<{
    title: string;
    fields: { label: string; value: string; placeholder?: string }[];
    confirmLabel: string;
    /** Erklärung unter den Feldern, z. B. „Leer lassen entfernt …“ */
    hint?: string;
    submit: (values: string[]) => (string | null)[];
  }>(),
  { hint: undefined },
);

const open = defineModel<boolean>("open", { required: true });

const baseId = useId();
const values = ref<string[]>([]);
const errors = ref<(string | null)[]>([]);

// Jedes Öffnen beginnt mit den Vorgaben
watch(
  open,
  (value) => {
    if (!value) return;
    values.value = props.fields.map((f) => f.value);
    errors.value = props.fields.map(() => null);
  },
  { immediate: true },
);

function onInput(index: number) {
  errors.value[index] = null;
}

/** „Weiter“ springt ins nächste Feld, im letzten wird bestätigt */
function onEnter(ev: KeyboardEvent, index: number) {
  if (index >= props.fields.length - 1) return;
  ev.preventDefault();
  document.getElementById(`${baseId}-${index + 1}`)?.focus();
}

function confirm() {
  const result = props.submit(values.value);
  errors.value = props.fields.map((_, i) => result[i] ?? null);
  if (errors.value.every((e) => !e)) open.value = false;
}
</script>

<template>
  <AppSheet
    v-model:open="open"
    :title="title"
    icon="bi-layout-split"
    :initial-focus="`#${baseId}-0`"
  >
    <form class="section-name-form" novalidate @submit.prevent="confirm">
      <div v-for="(field, i) in fields" :key="i" class="section-name-field">
        <label :for="`${baseId}-${i}`" class="form-label">{{
          field.label
        }}</label>
        <input
          :id="`${baseId}-${i}`"
          v-model="values[i]"
          type="text"
          class="form-control"
          :class="{ 'is-invalid': errors[i] }"
          :placeholder="field.placeholder"
          :aria-invalid="errors[i] ? 'true' : undefined"
          :aria-describedby="errors[i] ? `${baseId}-${i}-error` : undefined"
          autocomplete="off"
          :enterkeyhint="i < fields.length - 1 ? 'next' : 'done'"
          @input="onInput(i)"
          @keydown.enter="onEnter($event, i)"
        />
        <div
          v-if="errors[i]"
          :id="`${baseId}-${i}-error`"
          class="invalid-feedback d-block"
        >
          {{ errors[i] }}
        </div>
      </div>
      <p v-if="hint" class="section-name-hint">{{ hint }}</p>
      <!-- Enter im Feld sendet das Formular -->
      <button type="submit" class="visually-hidden" tabindex="-1">
        {{ confirmLabel }}
      </button>
    </form>
    <template #footer>
      <div class="section-name-actions">
        <button
          type="button"
          class="btn btn-light section-name-cancel"
          @click="open = false"
        >
          Abbrechen
        </button>
        <button
          type="button"
          class="btn btn-primary section-name-confirm"
          @click="confirm"
        >
          {{ confirmLabel }}
        </button>
      </div>
    </template>
  </AppSheet>
</template>

<style scoped>
.section-name-field + .section-name-field {
  margin-top: var(--space-3);
}

.section-name-field .form-control {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
}

.section-name-hint {
  margin: var(--space-3) 0 0;
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.section-name-actions {
  display: flex;
  gap: var(--space-2);
}

.section-name-actions .btn {
  flex: 1;
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
  font-weight: var(--font-weight-medium);
}

.section-name-cancel {
  background: var(--color-divider);
  border-color: var(--color-divider);
  color: var(--color-text);
}
</style>
