<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { useTextareaAutosize } from "@vueuse/core";

/**
 * Zusatzzeile unter einer Editor-Zeile (W.63, Option A): Notiz am Schritt,
 * Notiz an der Zutat, Verarbeitung. Sichtbare Beschriftung als `<label>`
 * über dem Feld, Linie links als Verbindung zur Zeile, ✕ rechts neben dem
 * Feld (Spalte des ⋯). `multiline`: Textfeld wächst mit dem Text
 * (`useTextareaAutosize`), sonst einzeiliges `input`. Den Wert hält der
 * Aufrufer (Liste ↔ Text), die Komponente meldet nur den Rohtext.
 */
const props = defineProps<{
  label: string;
  /** Bootstrap-Icon vor der Beschriftung, z. B. `bi-chat-left-text` */
  icon?: string;
  value: string;
  placeholder?: string;
  /** `data-field` des Feldes (Fokus über `useRowList.focusField`) */
  field: string;
  removeLabel: string;
  multiline?: boolean;
}>();

const emit = defineEmits<{
  input: [value: string];
  remove: [];
}>();

const id = useId();
// Reaktive Quelle: Der Wert entsteht beim Aufrufer aus einer Liste
const { textarea } = useTextareaAutosize({
  input: computed(() => props.value),
});
const inputRef = ref<HTMLInputElement | null>(null);

function focus() {
  (props.multiline ? textarea.value : inputRef.value)?.focus();
}

defineExpose({ focus });
</script>

<template>
  <div class="row-extra">
    <label :for="id" class="row-extra-label">
      <i v-if="icon" class="bi" :class="icon" aria-hidden="true"></i>
      {{ label }}
    </label>
    <div class="row-extra-body">
      <textarea
        v-if="multiline"
        :id="id"
        ref="textarea"
        rows="1"
        class="form-control row-extra-field"
        :placeholder="placeholder"
        :data-field="field"
        :value="value"
        @input="emit('input', ($event.target as HTMLTextAreaElement).value)"
      ></textarea>
      <input
        v-else
        :id="id"
        ref="inputRef"
        type="text"
        autocomplete="off"
        class="form-control row-extra-field"
        :placeholder="placeholder"
        :data-field="field"
        :value="value"
        @input="emit('input', ($event.target as HTMLInputElement).value)"
      />
      <button
        type="button"
        class="row-extra-remove"
        :title="removeLabel"
        :aria-label="removeLabel"
        @click="emit('remove')"
      >
        <i class="bi bi-x-lg" aria-hidden="true"></i>
      </button>
    </div>
  </div>
</template>

<style scoped>
.row-extra {
  margin-top: var(--space-1);
  padding-left: var(--space-2);
  border-left: 2px solid var(--color-border-strong);
}

/* Wie die Abschnittsköpfe (`.section-label`), eine Zeile */
.row-extra-label {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  margin: 0 0 2px;
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  line-height: 1.3;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.row-extra-body {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

/* Wie `ItemNotes` in der Ansicht: klein, gedämpft */
.row-extra-field {
  flex: 1;
  min-width: 0;
  min-height: var(--action-btn-size);
  resize: none;
  overflow: hidden;
  font-size: var(--font-size-sm);
  line-height: 1.4;
  padding: 10px var(--space-2);
  color: var(--color-text-muted);
}

/* iOS zoomt in Felder unter 16 px (frontend.md „Zoom“); die Regel aus
   App.vue unterliegt sonst der Spezifität dieses Selektors */
@media (pointer: coarse) {
  .row-extra-field {
    font-size: var(--font-size-md);
    line-height: 1.35;
  }
}

.row-extra-remove {
  width: var(--action-btn-size);
  height: var(--action-btn-size);
  flex-shrink: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--color-text-muted);
}

.row-extra-remove:hover {
  color: var(--color-danger);
  background: var(--color-divider);
}
</style>
