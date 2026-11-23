<script setup lang="ts">
import { useId } from "vue";
import AppSheet from "@/components/common/AppSheet.vue";
import type { SheetAction } from "@/composables/useConfirm";

/**
 * Action-Sheet: Titel, optional Text, mehrere Aktionen (eine darf rot sein)
 * und Abbrechen. Meldet genau einmal `select`: den Schlüssel der Aktion oder
 * `null` (Abbrechen, Escape, Backdrop, Wischen). Grundlage von `useConfirm`;
 * auch direkt nutzbar, z. B. für das Verlassen-Sheet im Editor (U.5).
 */
withDefaults(
  defineProps<{
    title: string;
    text?: string;
    actions: SheetAction[];
    cancelLabel?: string;
  }>(),
  { text: undefined, cancelLabel: "Abbrechen" },
);

const open = defineModel<boolean>("open", { required: true });

const emit = defineEmits<{
  select: [key: string | null];
}>();

const textId = useId();
let chosen: string | null = null;

function choose(key: string) {
  chosen = key;
  onOpen(false);
}

// Jedes Schließen endet in genau einem `select`
function onOpen(value: boolean) {
  open.value = value;
  if (value) return;
  const key = chosen;
  chosen = null;
  emit("select", key);
}

function actionClass(action: SheetAction) {
  if (action.variant === "danger") return "btn-danger";
  if (action.variant === "primary") return "btn-primary";
  return "btn-outline-secondary";
}
</script>

<template>
  <AppSheet
    :open="open"
    :title="title"
    no-close
    initial-focus=".app-action-cancel"
    :describedby="text ? textId : undefined"
    @update:open="onOpen"
  >
    <p v-if="text" :id="textId" class="app-action-text">{{ text }}</p>
    <div class="app-action-list">
      <button
        v-for="action in actions"
        :key="action.key"
        type="button"
        class="btn app-action"
        :class="actionClass(action)"
        @click="choose(action.key)"
      >
        {{ action.label }}
      </button>
      <button
        type="button"
        class="btn btn-light app-action app-action-cancel"
        @click="onOpen(false)"
      >
        {{ cancelLabel }}
      </button>
    </div>
  </AppSheet>
</template>

<style scoped>
.app-action-text {
  margin: 0 0 var(--space-4);
  color: var(--color-text-muted);
}

.app-action-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.app-action {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
  font-weight: var(--font-weight-medium);
}

/* Abbrechen abgesetzt, wie im iOS-Action-Sheet */
.app-action-cancel {
  margin-top: var(--space-2);
  background: var(--color-divider);
  border-color: var(--color-divider);
  color: var(--color-text);
}

/* Ab Tablet: Knöpfe in einer Zeile, Abbrechen links */
@media (min-width: 768px) {
  .app-action-list {
    flex-direction: row-reverse;
    flex-wrap: wrap;
    justify-content: flex-start;
  }

  .app-action {
    min-width: 120px;
  }

  .app-action-cancel {
    margin-top: 0;
    margin-right: auto;
  }
}
</style>
