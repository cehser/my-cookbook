<script setup lang="ts">
import { computed, ref } from "vue";
import AppMenu from "@/components/common/AppMenu.vue";
import IngredientRow from "@/components/edit/IngredientRow.vue";
import StepRow from "@/components/edit/StepRow.vue";
import { useRowList } from "@/composables/useRowList";
import { useRowSortable } from "@/composables/useRowSortable";
import "@/components/edit/editRows.css";
import { sectionLabel } from "@/js/recipeSections";
import type { Ingredient, Step, Section } from "@/types/recipe";

const props = defineProps<{
  section: Section;
  /** Alle Abschnitte (Ziele für „In Abschnitt …“) */
  sections: Section[];
  ingredients: Ingredient[];
  steps: Step[];
  sectionIndex: number;
  /** Gegliedert: Überschrift mit ⋯-Menü; sonst schlichte Listen ohne Rahmen */
  showHeader: boolean;
}>();

const emit = defineEmits<{
  rename: [];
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
// Überschriften: h2 „Rezept-Inhalt“ > h3 Abschnitt > h4 Zutaten/Schritte
const colTag = computed(() => (props.showHeader ? "h4" : "h3"));
const canMoveUp = computed(() => props.sectionIndex > 0);
const canMoveDown = computed(
  () => props.sectionIndex < totalSections.value - 1,
);

function moveSection(direction: "up" | "down") {
  if (direction === "up" ? canMoveUp.value : canMoveDown.value) {
    emit("move-section", direction);
  }
}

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
    class="section-card mb-3"
    :class="showHeader ? 'card' : 'section-plain'"
    :data-section-name="showHeader ? sectionLabel(section.section) : undefined"
  >
    <!-- Überschrift mit ⋯-Menü (Konzept 4.1 B, Skizze 5.2) -->
    <div v-if="showHeader" class="card-header section-header">
      <h3
        class="section-title"
        :class="{ 'section-title-unnamed': !section.section.trim() }"
      >
        {{ sectionLabel(section.section) }}
      </h3>
      <AppMenu
        :label="`Aktionen für Abschnitt „${sectionLabel(section.section)}“`"
        icon="bi-three-dots"
        toggle-class="section-menu-toggle"
        class="section-menu"
      >
        <button type="button" role="menuitem" @click="emit('rename')">
          <i class="bi bi-pencil" aria-hidden="true"></i> Umbenennen …
        </button>
        <button
          type="button"
          role="menuitem"
          :aria-disabled="!canMoveUp"
          @click="moveSection('up')"
        >
          <i class="bi bi-arrow-up" aria-hidden="true"></i> Nach oben
        </button>
        <button
          type="button"
          role="menuitem"
          :aria-disabled="!canMoveDown"
          @click="moveSection('down')"
        >
          <i class="bi bi-arrow-down" aria-hidden="true"></i> Nach unten
        </button>
        <template v-if="totalSections > 1">
          <hr role="separator" />
          <button
            type="button"
            role="menuitem"
            class="text-danger"
            @click="emit('delete-section')"
          >
            <i class="bi bi-trash" aria-hidden="true"></i> Löschen …
          </button>
        </template>
      </AppMenu>
    </div>

    <!-- Card Body: 2-Column Layout -->
    <div class="section-body" :class="{ 'card-body': showHeader }">
      <!-- Ingredients Column -->
      <div class="section-col section-ingredients">
        <component :is="colTag" class="section-col-title">
          <i class="bi bi-basket"></i> Zutaten
        </component>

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
        <component :is="colTag" class="section-col-title">
          <i class="bi bi-list-ol"></i> Schritte
        </component>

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

/* Ohne Abschnitte: schlichte Listen ohne Rahmen (D2 B) */
.section-plain {
  border: none;
}

.section-header {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0 var(--space-1) 0 var(--space-3);
  background-color: var(--color-divider);
}

.section-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-semibold);
  overflow-wrap: anywhere;
}

/* Regel 3: der unbenannte Abschnitt neben benannten */
.section-title-unnamed {
  font-style: italic;
  font-weight: var(--font-weight-medium);
  color: var(--color-text-muted);
}

.section-menu {
  flex-shrink: 0;
}

.section-menu :deep(.section-menu-toggle) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--action-btn-size);
  height: var(--action-btn-size);
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-muted);
  font-size: 1.25rem;
}

.section-menu :deep(.section-menu-toggle:hover),
.section-menu :deep(.section-menu-toggle[aria-expanded="true"]) {
  background: var(--color-border);
  color: var(--color-text);
}

.section-menu :deep(.app-menu-list) {
  min-width: 220px;
}

.section-menu :deep([role="menuitem"][aria-disabled="true"]) {
  opacity: 0.45;
  align-items: center;
  font-size: var(--font-size-base);
}

.section-body {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

@media (max-width: 768px) {
  .section-body {
    grid-template-columns: 1fr;
  }

  .section-body.card-body {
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
