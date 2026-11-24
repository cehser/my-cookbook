<script setup lang="ts">
import { computed, nextTick, ref, useId } from "vue";
import { useTextareaAutosize } from "@vueuse/core";
import RowExtra from "@/components/edit/RowExtra.vue";
import RowMenu from "@/components/edit/RowMenu.vue";
import { textList } from "@/js/textList";
import type { Step } from "@/types/recipe";

/**
 * Schrittzeile (Konzept Editor 4.2, 5.3): Nummer je Abschnitt (R-13),
 * mitwachsendes Textfeld in 16 px, Zeilenumbruch erlaubt, ⋯-Menü wie bei
 * Zutaten ohne Verarbeitung. Die Notiz erscheint sofort mit Fokus (E-15),
 * als beschriftete Zusatzzeile unter dem Textfeld (`RowExtra`, W.63).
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
const notesRef = ref<InstanceType<typeof RowExtra> | null>(null);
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

    <RowExtra
      v-if="hasNotes"
      ref="notesRef"
      label="Notiz"
      icon="bi-chat-left-text"
      multiline
      field="notes"
      placeholder="z. B. Tipp oder Variante"
      remove-label="Notiz entfernen"
      :value="notesText"
      @input="emit('update:notes', $event.split('\n'))"
      @remove="toggleNotes"
    />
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

.step-text {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
  flex: 1;
  min-width: 0;
  resize: none;
  overflow: hidden;
  line-height: 1.35;
  padding-top: 10px;
  padding-bottom: 10px;
}
</style>
