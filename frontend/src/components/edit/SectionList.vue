<script setup lang="ts">
import { computed, ref, toRef } from "vue";
import SectionCard from "@/components/edit/SectionCard.vue";
import SectionNameSheet from "@/components/edit/SectionNameSheet.vue";
import SectionDeleteSheet from "@/components/edit/SectionDeleteSheet.vue";
import { useSectionEditor } from "@/composables/useSectionEditor";
import { useIngredientEditor } from "@/composables/useIngredientEditor";
import { useStepEditor } from "@/composables/useStepEditor";
import { useRowDelete } from "@/composables/useRowDelete";
import { useRowList } from "@/composables/useRowList";
import { isStructured } from "@/js/recipeSections";
import type { Recipe } from "@/types/recipe";

/**
 * Rezeptinhalt im Editor (Konzept 4.1 B): ohne Abschnitte schlichte Listen
 * mit „In Abschnitte aufteilen …“, mit Abschnitten Überschriften mit ⋯-Menü
 * und „+ Abschnitt“. Ändert `recipe` an Ort und Stelle; ersetzt der Aufrufer
 * das Rezept (↶, Verwerfen), schließen offene Rückgängig-Toasts.
 */
const props = defineProps<{ recipe: Recipe }>();

const recipeRef = toRef(props, "recipe");
const { renameSection, addSection, splitSections, moveSection, deleteSection } =
  useSectionEditor(recipeRef);
const {
  ingredient_units,
  addIngredient,
  updateIngredient,
  reorderIngredientInSection,
  crossMoveIngredient,
} = useIngredientEditor(recipeRef);
const {
  addStep,
  updateStepText,
  updateStepNotes,
  reorderStepInSection,
  crossMoveStep,
} = useStepEditor(recipeRef);
const { deleteRow } = useRowDelete(recipeRef);

// Karten nach Objektidentität: Umbenennen und Verschieben behalten die Karte
const { rowKey: sectionKey } = useRowList(ref());

const sections = computed(() => props.recipe.sections);
const structured = computed(() => isStructured(sections.value));

// --- Namensabfrage: Aufteilen, „+ Abschnitt“, Umbenennen ---
type NameMode =
  { kind: "split" } | { kind: "add" } | { kind: "rename"; index: number };
// Modus bleibt beim Schließen stehen (sonst wechselte der Titel im Ausblenden)
const nameMode = ref<NameMode>({ kind: "add" });
const nameOpen = ref(false);
function askName(mode: NameMode) {
  nameMode.value = mode;
  nameOpen.value = true;
}

const nameSheet = computed(() => {
  const mode = nameMode.value;
  if (mode.kind === "split") {
    return {
      title: "In Abschnitte aufteilen",
      confirmLabel: "Aufteilen",
      hint: "Alle bisherigen Zutaten und Schritte kommen in den ersten Abschnitt.",
      fields: [
        {
          label: "Bisheriger Teil heißt",
          value: sections.value[0]?.section ?? "",
          placeholder: "z. B. Teig",
        },
        { label: "Neuer Abschnitt", value: "", placeholder: "z. B. Füllung" },
      ],
      submit: ([current = "", added = ""]: string[]) =>
        splitSections(current, added),
    };
  }
  if (mode.kind === "rename") {
    const alone = sections.value.length === 1;
    return {
      title: "Abschnitt umbenennen",
      confirmLabel: "Umbenennen",
      hint: alone ? "Leer lassen entfernt die Überschrift." : undefined,
      fields: [
        {
          label: "Name",
          value: sections.value[mode.index]?.section ?? "",
          placeholder: alone ? "" : "z. B. Füllung",
        },
      ],
      submit: ([name = ""]: string[]) => [renameSection(mode.index, name)],
    };
  }
  return {
    title: "Abschnitt hinzufügen",
    confirmLabel: "Hinzufügen",
    hint: undefined,
    fields: [{ label: "Name", value: "", placeholder: "z. B. Füllung" }],
    submit: ([name = ""]: string[]) => [addSection(name)],
  };
});

// --- Löschen ---
// Index bleibt beim Schließen stehen: Das Sheet meldet die Wahl erst danach
const deleteIndex = ref(0);
const deleteOpen = ref(false);
function askDelete(index: number) {
  deleteIndex.value = index;
  deleteOpen.value = true;
}
const deleteInfo = computed(() => {
  const index = deleteIndex.value;
  const name = sections.value[index]?.section ?? "";
  const others = sections.value.filter((_, i) => i !== index);
  // bevorzugt der vorherige, beim ersten der nächste (Skizze 5.2)
  const preferred = index > 0 ? index - 1 : 0;
  const targets = [
    others[preferred],
    ...others.filter((_, i) => i !== preferred),
  ].flatMap((s) => (s ? [s.section] : []));
  return {
    name,
    targets,
    ingredientCount: props.recipe.ingredients.filter((i) => i.section === name)
      .length,
    stepCount: props.recipe.steps.filter((s) => s.section === name).length,
    remaining: others.length === 1 ? others[0]!.section : null,
  };
});

const onDelete = (target: string | null) =>
  deleteSection(deleteIndex.value, target);
</script>

<template>
  <div class="section-list" :class="{ structured }">
    <datalist id="ingredient-units-list">
      <option
        v-for="unit in ingredient_units"
        :key="unit"
        :value="unit"
      ></option>
    </datalist>

    <SectionCard
      v-for="(section, idx) in recipe.sections"
      :key="sectionKey(section)"
      :section="section"
      :sections="recipe.sections"
      :ingredients="recipe.ingredients"
      :steps="recipe.steps"
      :section-index="idx"
      :show-header="structured"
      @rename="askName({ kind: 'rename', index: idx })"
      @delete-section="askDelete(idx)"
      @move-section="moveSection(idx, $event)"
      @add-ingredient="addIngredient($event)"
      @add-step="addStep($event)"
      @delete-ingredient="deleteRow('ingredients', $event)"
      @update-ingredient="(i, ing) => updateIngredient(i, ing)"
      @delete-step="deleteRow('steps', $event)"
      @update-step-text="(i, txt) => updateStepText(i, txt)"
      @update-step-notes="(i, notes) => updateStepNotes(i, notes)"
      @reorder-ingredient="(o, n) => reorderIngredientInSection(idx, o, n)"
      @reorder-step="(o, n) => reorderStepInSection(idx, o, n)"
      @cross-move-ingredient="
        (origIdx, targetLocal, targetSec) =>
          crossMoveIngredient(origIdx, targetLocal, targetSec)
      "
      @cross-move-step="
        (origIdx, targetLocal, targetSec) =>
          crossMoveStep(origIdx, targetLocal, targetSec)
      "
    />

    <button
      v-if="structured"
      type="button"
      class="section-add"
      @click="askName({ kind: 'add' })"
    >
      <i class="bi bi-plus-lg" aria-hidden="true"></i> Abschnitt
    </button>
    <button
      v-else
      type="button"
      class="section-split"
      @click="askName({ kind: 'split' })"
    >
      In Abschnitte aufteilen …
    </button>

    <SectionNameSheet
      v-model:open="nameOpen"
      :title="nameSheet.title"
      :fields="nameSheet.fields"
      :confirm-label="nameSheet.confirmLabel"
      :hint="nameSheet.hint"
      :submit="nameSheet.submit"
    />
    <SectionDeleteSheet
      v-model:open="deleteOpen"
      :name="deleteInfo.name"
      :targets="deleteInfo.targets"
      :ingredient-count="deleteInfo.ingredientCount"
      :step-count="deleteInfo.stepCount"
      :remaining="deleteInfo.remaining"
      @delete="onDelete"
    />
  </div>
</template>

<style scoped>
/* „+ Abschnitt“: wie „+ Zutat“, 44 pt */
.section-add {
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

.section-add:hover {
  background: var(--color-primary-subtle);
  border-color: var(--color-primary);
}

/* „In Abschnitte aufteilen …“: dezenter Textlink, 44 pt */
.section-split {
  display: inline-flex;
  align-items: center;
  min-height: var(--action-btn-size);
  padding: 0;
  border: none;
  background: none;
  color: var(--color-text-muted);
  font-size: var(--font-size-base);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.section-split:hover {
  color: var(--color-primary);
}
</style>
