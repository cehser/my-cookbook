<script setup lang="ts">
import { computed, ref } from "vue";
import InlineEditField from "@/components/edit/InlineEditField.vue";
import IngredientRow from "@/components/edit/IngredientRow.vue";
import StepRow from "@/components/edit/StepRow.vue";
import { useRowList } from "@/composables/useRowList";
import { useRowSortable } from "@/composables/useRowSortable";
import "@/components/edit/editRows.css";
import type { Ingredient, Step, Section } from "@/types/recipe";

const props = defineProps<{
  section: Section;
  /** Alle Abschnitte (Ziele für „In Abschnitt …“) */
  sections: Section[];
  ingredients: Ingredient[];
  steps: Step[];
  sectionIndex: number;
  showHeader: boolean;
}>();

const emit = defineEmits<{
  "update:sectionName": [name: string];
  "delete-section": [];
  "move-section": [direction: "up" | "down"];
  "add-ingredient": [section: string];
  "add-step": [section: string];
  "delete-ingredient": [index: number];
  "update-ingredient": [index: number, ingredient: Ingredient];
  "delete-step": [index: number];
  "update-step-text": [index: number, text: string];
  "update-step-notes": [index: number, notes: string[]];
  "reorder-ingredient": [oldLocalIdx: number, newLocalIdx: number];
  "reorder-step": [oldLocalIdx: number, newLocalIdx: number];
  "cross-move-ingredient": [
    originalIndex: number,
    targetLocalIdx: number,
    targetSection: string,
  ];
  "cross-move-step": [
    originalIndex: number,
    targetLocalIdx: number,
    targetSection: string,
  ];
}>();

const sectionName = computed(() => props.section.section);
const totalSections = computed(() => props.sections.length);

// Andere Abschnitte für „In Abschnitt …“ (nur bei mehreren)
const targetSections = computed(() => [
  ...new Set(
    props.sections
      .map((s) => s.section)
      .filter((name) => name !== sectionName.value),
  ),
]);

// Filtered items for this section (with original indices for mutation)
const filteredIngredients = computed(() => {
  return props.ingredients
    .map((ing, idx) => ({ ingredient: ing, originalIndex: idx }))
    .filter((item) => item.ingredient.section === sectionName.value);
});

const filteredSteps = computed(() => {
  return props.steps
    .map((step, idx) => ({ step, originalIndex: idx }))
    .filter((item) => item.step.section === sectionName.value);
});

// --- Zeilen: Ziehen (Griffe nur ab 768 px), Fokusführung, neue Zeile,
// Verschieben per ⋯ (Konzept 4.2) ---
const ingredientListRef = ref<HTMLElement>();
const stepListRef = ref<HTMLElement>();
const ingredientList = useRowList(ingredientListRef);
const stepList = useRowList(stepListRef);
useRowSortable(ingredientListRef, {
  group: "ingredients",
  onReorder: (o, n) => emit("reorder-ingredient", o, n),
  onAdd: (orig, n) => emit("cross-move-ingredient", orig, n, sectionName.value),
});
useRowSortable(stepListRef, {
  group: "steps",
  onReorder: (o, n) => emit("reorder-step", o, n),
  onAdd: (orig, n) => emit("cross-move-step", orig, n, sectionName.value),
});

function addIngredient() {
  emit("add-ingredient", sectionName.value);
  void ingredientList.focusField(-1, "amount");
}

function addStep() {
  emit("add-step", sectionName.value);
  void stepList.focusField(-1, "step");
}

/** „Weiter“ im Namen: nächste Zeile, am Listenende eine neue */
function nextIngredient(localIdx: number) {
  if (localIdx < filteredIngredients.value.length - 1) {
    void ingredientList.focusField(localIdx + 1, "amount");
  } else addIngredient();
}

const moveIngredient = (localIdx: number, dir: "up" | "down") =>
  emit("reorder-ingredient", localIdx, localIdx + (dir === "up" ? -1 : 1));
const moveStep = (localIdx: number, dir: "up" | "down") =>
  emit("reorder-step", localIdx, localIdx + (dir === "up" ? -1 : 1));
// „In Abschnitt …“: ans Ende des Zielabschnitts
const END = Number.MAX_SAFE_INTEGER;
</script>

<template>
  <div
    class="section-card card mb-3"
    :data-section-name="
      showHeader ? section.section || 'Ohne Überschrift' : undefined
    "
  >
    <!-- Section Header -->
    <div v-if="showHeader" class="card-header section-header">
      <span
        class="section-drag-handle drag-handle"
        title="Abschnitt verschieben"
      >
        <i class="bi bi-grip-vertical"></i>
      </span>

      <InlineEditField
        :model-value="section.section"
        placeholder="Abschnittsname"
        @update:model-value="emit('update:sectionName', $event)"
      />

      <div class="section-actions ms-auto">
        <BButton
          size="sm"
          variant="outline-secondary"
          title="Nach oben"
          aria-label="Nach oben"
          :disabled="sectionIndex === 0"
          @click="emit('move-section', 'up')"
        >
          <i class="bi bi-chevron-up"></i>
        </BButton>
        <BButton
          size="sm"
          variant="outline-secondary"
          title="Nach unten"
          aria-label="Nach unten"
          :disabled="sectionIndex >= totalSections - 1"
          @click="emit('move-section', 'down')"
        >
          <i class="bi bi-chevron-down"></i>
        </BButton>
        <BButton
          size="sm"
          variant="outline-danger"
          title="Abschnitt löschen"
          aria-label="Abschnitt löschen"
          @click="emit('delete-section')"
        >
          <i class="bi bi-trash"></i>
        </BButton>
      </div>
    </div>

    <!-- Card Body: 2-Column Layout -->
    <div class="card-body section-body">
      <!-- Ingredients Column -->
      <div class="section-col section-ingredients">
        <h3 class="section-col-title"><i class="bi bi-basket"></i> Zutaten</h3>

        <div ref="ingredientListRef" class="ingredient-list">
          <IngredientRow
            v-for="(item, localIdx) in filteredIngredients"
            :key="ingredientList.rowKey(item.ingredient)"
            :data-original-index="item.originalIndex"
            :ingredient="item.ingredient"
            :can-move-up="localIdx > 0"
            :can-move-down="localIdx < filteredIngredients.length - 1"
            :target-sections="targetSections"
            @update="emit('update-ingredient', item.originalIndex, $event)"
            @delete="emit('delete-ingredient', item.originalIndex)"
            @move="moveIngredient(localIdx, $event)"
            @move-to="
              emit('cross-move-ingredient', item.originalIndex, END, $event)
            "
            @next="nextIngredient(localIdx)"
          />
        </div>

        <button type="button" class="row-add" @click="addIngredient">
          <i class="bi bi-plus-lg" aria-hidden="true"></i> Zutat
        </button>
      </div>

      <!-- Steps Column -->
      <div class="section-col section-steps">
        <h3 class="section-col-title">
          <i class="bi bi-list-ol"></i> Schritte
        </h3>

        <div ref="stepListRef" class="step-list">
          <!-- Nummer je Abschnitt (R-13, E-11) -->
          <StepRow
            v-for="(item, localIdx) in filteredSteps"
            :key="stepList.rowKey(item.step)"
            :data-original-index="item.originalIndex"
            :step="item.step"
            :number="localIdx + 1"
            :can-move-up="localIdx > 0"
            :can-move-down="localIdx < filteredSteps.length - 1"
            :target-sections="targetSections"
            @update:step="emit('update-step-text', item.originalIndex, $event)"
            @update:notes="
              emit('update-step-notes', item.originalIndex, $event)
            "
            @delete="emit('delete-step', item.originalIndex)"
            @move="moveStep(localIdx, $event)"
            @move-to="emit('cross-move-step', item.originalIndex, END, $event)"
          />
        </div>

        <button type="button" class="row-add" @click="addStep">
          <i class="bi bi-plus-lg" aria-hidden="true"></i> Schritt
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.section-card {
  border: 1px solid var(--color-border);
}

.section-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background-color: var(--color-divider);
}

.section-actions {
  display: flex;
  gap: 2px;
}

.section-body {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

@media (max-width: 768px) {
  .section-body {
    grid-template-columns: 1fr;
    padding-left: var(--space-3);
    padding-right: var(--space-2);
  }
}

.section-col {
  min-width: 0;
}

.section-col-title {
  font-size: 0.85em;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
  margin-bottom: 8px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--color-border);
}

.drag-handle {
  cursor: grab;
  padding: 4px;
  color: var(--color-text-muted);
  font-size: 1.1em;
}

.drag-handle:active {
  cursor: grabbing;
}

@media (max-width: 768px) {
  .section-drag-handle {
    min-width: 44px;
    min-height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 1.3em;
  }
}

.ingredient-list,
.step-list {
  min-height: 20px;
}

/* „+ Zutat“ / „+ Schritt“: 44 pt, Farbe über Tokens (E-14) */
.row-add {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-height: var(--action-btn-size);
  padding: 0 var(--space-3);
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-primary);
  font-size: var(--font-size-md);
  font-weight: var(--font-weight-medium);
}

.row-add:hover {
  background: var(--color-primary-subtle);
  border-color: var(--color-primary);
}
</style>
