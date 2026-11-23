<script setup lang="ts">
import { computed, nextTick, ref, useId } from "vue";
import { useTextareaAutosize } from "@vueuse/core";
import RowMenu from "@/components/edit/RowMenu.vue";
import { textList } from "@/js/textList";
import type { Step } from "@/types/recipe";

/**
 * Schrittzeile (Konzept Editor 4.2, 5.3): Nummer je Abschnitt (R-13),
 * mitwachsendes Textfeld in 16 px, Zeilenumbruch erlaubt, ⋯-Menü wie bei
 * Zutaten ohne Verarbeitung. Die Notiz erscheint sofort mit Fokus (E-15).
 */
const props = defineProps<{
  step: Step;
  number: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  targetSections: string[];
}>();

const emit = defineEmits<{
  "update:step": [value: string];
  "update:notes": [value: string[]];
  delete: [];
  move: [direction: "up" | "down"];
  "move-to": [section: string];
}>();

const id = useId();
const notesRef = ref<HTMLTextAreaElement | null>(null);
const { textarea } = useTextareaAutosize({
  input: computed(() => props.step.step),
});

// Altbestand: einzelner Text statt Liste (textList wie die Rezeptansicht)
const notes = computed(() => textList(props.step.notes));
const hasNotes = computed(() => notes.value.length > 0);
const notesText = computed(() => notes.value.join("\n"));

async function toggleNotes() {
  const adding = !hasNotes.value;
  emit("update:notes", adding ? [""] : []);
  if (adding) {
    await nextTick();
    notesRef.value?.focus();
  }
}

function focus() {
  textarea.value?.focus();
}

defineExpose({ focus });
</script>

<template>
  <div class="step-row">
    <div class="step-row-main">
      <span
        class="drag-handle"
        title="Ziehen zum Verschieben"
        aria-hidden="true"
      >
        <i class="bi bi-grip-vertical"></i>
      </span>

      <label :for="`${id}-text`" class="step-number">
        {{ number }}<span class="visually-hidden">. Schritt</span>
      </label>

      <textarea
        :id="`${id}-text`"
        ref="textarea"
        rows="1"
        class="form-control step-text"
        placeholder="Schritt beschreiben"
        data-field="step"
        :value="step.step"
        @input="
          emit('update:step', ($event.target as HTMLTextAreaElement).value)
        "
      ></textarea>

      <RowMenu
        :label="`Aktionen für Schritt ${number}`"
        :has-notes="hasNotes"
        :can-move-up="canMoveUp"
        :can-move-down="canMoveDown"
        :target-sections="targetSections"
        @toggle-notes="toggleNotes"
        @move="emit('move', $event)"
        @move-to="emit('move-to', $event)"
        @delete="emit('delete')"
      />
    </div>

    <div v-if="hasNotes" class="step-extra row-extra">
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
        @input="
          emit(
            'update:notes',
            ($event.target as HTMLTextAreaElement).value.split('\n'),
          )
        "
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
.step-row {
  margin-bottom: var(--space-2);
}

.step-row-main {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.step-number {
  min-width: 20px;
  margin: 0;
  line-height: var(--action-btn-size);
  text-align: right;
  font-weight: var(--font-weight-semibold);
  color: var(--color-text-muted);
}

.step-text,
.step-row .form-control {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
}

.step-text {
  flex: 1;
  min-width: 0;
  resize: none;
  overflow: hidden;
  line-height: 1.35;
  padding-top: 10px;
  padding-bottom: 10px;
}

.step-extra {
  margin-left: 26px;
}
</style>
