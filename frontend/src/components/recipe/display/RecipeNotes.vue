<script setup lang="ts">
import { computed, ref } from "vue";

/**
 * Rezept-Notizen als aufklappbarer Block vor „Zubereitung“ (R-04).
 * Zugeklappt zeigt die Zusammenfassung die erste Zeile, damit Hinweise wie
 * „Ragù am Vortag kochen“ vor dem Start sichtbar sind.
 */
const props = defineProps<{ notes?: string | null }>();

const text = computed(() => (props.notes ?? "").trim());
const preview = computed(() => text.value.split("\n")[0]);
const open = ref(false);

function onToggle(ev: Event) {
  open.value = (ev.target as HTMLDetailsElement).open;
}
</script>

<template>
  <details v-if="text" class="recipe-notes" :open="open" @toggle="onToggle">
    <summary>
      <i class="bi bi-journal-text" aria-hidden="true"></i>
      <span class="notes-title">Notizen</span>
      <span v-if="!open" class="notes-preview">{{ preview }}</span>
    </summary>
    <p class="notes-text">{{ text }}</p>
  </details>
</template>

<style scoped>
.recipe-notes {
  margin-bottom: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
}

summary {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--action-btn-size);
  padding: var(--space-2) var(--space-4);
  cursor: pointer;
  list-style: none;
  touch-action: manipulation;
}

summary::-webkit-details-marker {
  display: none;
}

summary::after {
  content: "\F282"; /* bi-chevron-down */
  font-family: bootstrap-icons;
  margin-left: auto;
  transition: transform var(--transition-fast);
}

.recipe-notes[open] summary::after {
  transform: rotate(180deg);
}

summary:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
  border-radius: var(--radius-md);
}

.notes-title {
  font-weight: var(--font-weight-semibold);
  flex-shrink: 0;
}

.notes-preview {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--color-text-muted);
}

.notes-text {
  margin: 0;
  padding: 0 var(--space-4) var(--space-4);
  white-space: pre-line;
}
</style>
