<script setup lang="ts">
import { ref, computed, nextTick } from "vue";
import { useRouter, useRoute, onBeforeRouteLeave } from "vue-router";
import { onKeyStroke } from "@vueuse/core";
import SectionCard from "@/components/edit/SectionCard.vue";
import EditHeader from "@/components/edit/EditHeader.vue";
import DraftBanner from "@/components/edit/DraftBanner.vue";
import EditTags from "@/components/edit/EditTags.vue";
import EditImage from "@/components/edit/EditImage.vue";
import YieldsField from "@/components/edit/YieldsField.vue";
import MoreDetails from "@/components/edit/MoreDetails.vue";
import RecipeDisplay from "@/components/recipe/display/RecipeDisplay.vue";
import SourceImages from "@/components/recipe/display/SourceImages.vue";
import { useRecipeHelper } from "@/composables/useRecipeHelper";
import { useToast } from "@/composables/useToast";
import { useConfirm, type SheetAction } from "@/composables/useConfirm";
import { useDraft, type DraftEntry } from "@/composables/useDraft";
import { useEditHistory } from "@/composables/useEditHistory";
import { useSectionEditor } from "@/composables/useSectionEditor";
import { useIngredientEditor } from "@/composables/useIngredientEditor";
import { useStepEditor } from "@/composables/useStepEditor";
import { useRowDelete } from "@/composables/useRowDelete";
import { useRowSortable } from "@/composables/useRowSortable";
import { useRecipeStore } from "@/store/recipeStore";
import { editStatus } from "@/js/editStatus";
import { findInvalidQuantity } from "@/js/invalidQuantity";
import {
  EMPTY_RECIPE_TEXT,
  dropEmptyRows,
  hasRows,
  keepsRows,
} from "@/js/recipeRows";
import {
  LOCAL_PENDING_TEXT,
  LOCAL_REJECTED_TEXT,
  saveFailedMessage,
} from "@/js/appendFeedback";
import type { Recipe } from "@/types/recipe";

const props = defineProps<{ id: string }>();

const router = useRouter();
const route = useRoute();
const store = useRecipeStore();
const { toast } = useToast();
const { confirm, choose } = useConfirm();

const idRef = computed(() => props.id);
const {
  current_recipe,
  isLoaded,
  loadFailed,
  do_recalc,
  selected,
  own_picture_src,
  setYieldsUnit,
  setYieldsValue,
  loadRecipe,
} = useRecipeHelper({ recipeId: idRef });

// --- Editor CRUD Composables ---
const { addSection, updateSectionName, deleteSection, moveSection } =
  useSectionEditor(current_recipe);
const {
  ingredient_units,
  addIngredient,
  updateIngredient,
  reorderIngredientInSection,
  crossMoveIngredient,
} = useIngredientEditor(current_recipe);
const {
  addStep,
  updateStepText,
  updateStepNotes,
  reorderStepInSection,
  crossMoveStep,
} = useStepEditor(current_recipe);
const { deleteRow } = useRowDelete(current_recipe);

// Override do_recalc default
do_recalc.value = false;

// Gespeicherter Stand (JSON) für den Vergleich; Bildwahl zählt als Änderung
const loadedSnapshot = ref<string>("");
const currentJson = computed(() => JSON.stringify(current_recipe.value));
const isDirty = computed(
  () =>
    !!current_recipe.value &&
    !!loadedSnapshot.value &&
    currentJson.value !== loadedSnapshot.value,
);
const file = ref<File | null>(null);
const delete_image = ref(false);
const hasChanges = computed(
  () => isDirty.value || !!file.value || delete_image.value,
);
const saving = ref(false);
const editRoot = ref<HTMLElement>();
const showPreview = ref(false);

// --- Entwurf ---
const {
  draftState,
  restoredFrom,
  restoreDraft,
  discardDraft,
  peekDraft,
  putDraft,
  flushDraft,
} = useDraft(idRef, current_recipe, isDirty);
const DRAFT_FAILED_TEXT =
  "Entwurf nicht gesichert: Speicher auf diesem Gerät nicht verfügbar. Bitte speichern oder weiter bearbeiten.";

// Banner bis zur ersten Änderung bzw. bis zum Schließen (Konzept 4.4)
const bannerFor = ref<string | null>(null);
const showBanner = computed(
  () => bannerFor.value !== null && bannerFor.value === currentJson.value,
);

// --- Undo / Redo (inkl. Strg/Cmd+Z/Y) ---
const { undo, redo, canUndo, canRedo, reset } = useEditHistory(
  current_recipe,
  isLoaded,
  {
    onLoaded() {
      loadedSnapshot.value = JSON.stringify(current_recipe.value);
      // Nur die Listenzeile: kein Editor, also auch keinen Entwurf darüber
      if (loadFailed.value) return;
      // Entwurf übernehmen, nicht rückgängig zu machen
      if (restoreDraft()) {
        reset();
        bannerFor.value = JSON.stringify(current_recipe.value);
      }
      if (route.query.draft) router.replace({ ...route, query: {} });
    },
  },
);

const status = computed(() =>
  editStatus({
    saving: saving.value,
    dirty: isDirty.value,
    imagePending: !!file.value || delete_image.value,
    draftState: draftState.value,
    local:
      !!current_recipe.value?.recipe_uuid &&
      !!store.localStatus(current_recipe.value.recipe_uuid),
  }),
);

onKeyStroke("s", (e) => {
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    void saveRecipe();
  }
});

// Detail nicht ladbar: Die Listenzeile hat keine Zutaten und Schritte, ein
// Speichern ersetzte das Rezept auf dem Server (der Store lehnt es zusätzlich ab)
const listRowOnly = computed(() => current_recipe.value?.listOnly === true);
const notLoadable = computed(
  () => isLoaded.value && (loadFailed.value || listRowOnly.value),
);
const NOT_LOADABLE_TEXT =
  "Rezept konnte nicht geladen werden. Bearbeiten ist erst wieder möglich, wenn der Server erreichbar ist.";

/**
 * Speichern. `true`, wenn nichts offen bleibt (gespeichert, vorgemerkt oder
 * unverändert); bei `failed` bleiben Entwurf und Änderungen, der Grund kommt
 * als Toast.
 */
async function saveRecipe(): Promise<boolean> {
  const recipe = current_recipe.value;
  if (!recipe || saving.value) return false;
  if (listRowOnly.value || notLoadable.value) {
    toast(NOT_LOADABLE_TEXT, "danger");
    return false;
  }
  // Rotes Mengenfeld: Das Rezept hält noch den alten Wert, nicht speichern
  const invalid = findInvalidQuantity(editRoot.value);
  if (invalid) {
    toast(invalid.message, "warning");
    // Zugeklappte „Weitere Angaben“ (Zeiten) öffnen, sonst kein Fokus möglich
    const details = invalid.field.closest("details");
    if (details) details.open = true;
    // nach dem Schließen eines Sheets (Verlassen), das den Fokus zurückgibt
    void nextTick(() => invalid.field.focus());
    return false;
  }
  // Leere Zeilen fallen vorher weg (Konzept 4.2); bliebe nichts übrig, wo
  // vorher Inhalt war, lehnte das Backend ab (W.40): gar nicht erst senden
  const saved = JSON.parse(loadedSnapshot.value || "null") as Recipe | null;
  if (!keepsRows(recipe) && saved && hasRows(saved)) {
    toast(EMPTY_RECIPE_TEXT, "warning");
    return false;
  }
  dropEmptyRows(recipe);
  if (!hasChanges.value) {
    toast("Unverändert.", "success");
    return true;
  }
  recipe.lastUpdated = new Date().toISOString();
  const uuid = recipe.recipe_uuid;
  if (file.value) {
    store
      .setRecipePicture({ uuid, picture: file.value })
      .then(() => (file.value = null))
      .catch(() => toast("Bild konnte nicht hochgeladen werden.", "danger"));
  }
  if (delete_image.value) {
    store
      .setRecipePicture({ uuid, picture: null })
      .then(() => (delete_image.value = false))
      .catch(() => toast("Bild konnte nicht entfernt werden.", "danger"));
  }
  const json = JSON.stringify(recipe);
  saving.value = true;
  try {
    const result = await store.setRecipe(recipe);
    if (result.status === "failed") {
      toast(saveFailedMessage(result.error), "danger");
      return false;
    }
    // Nur verwerfen, was gespeichert wurde (nicht spätere Eingaben)
    if (currentJson.value === json) discardDraft();
    loadedSnapshot.value = json;
    if (result.status === "local") {
      // Fremd abgelehnt: bleibt nur hier, wird nicht übertragen
      toast(
        result.stillRejected ? LOCAL_REJECTED_TEXT : LOCAL_PENDING_TEXT,
        "warning",
      );
    } else toast("Gespeichert.", "success");
    return true;
  } finally {
    saving.value = false;
  }
}

/** Editor auf den gespeicherten Stand; der Verlauf (↶) behält den Schritt. */
function resetToSaved() {
  current_recipe.value = JSON.parse(loadedSnapshot.value) as Recipe;
  file.value = null;
  delete_image.value = false;
}

// ⋮ „Änderungen verwerfen …“: Rückfrage, bleibt im Editor
async function revertRecipe() {
  if (!current_recipe.value || !hasChanges.value) return;
  const ok = await confirm({
    title: "Alle Änderungen verwerfen?",
    text: "Das Rezept springt auf den gespeicherten Stand zurück.",
    confirmLabel: "Verwerfen",
    cancelLabel: "Weiter bearbeiten",
    danger: true,
  });
  if (!ok) return;
  const original = store.recipes[selected.value];
  if (original) {
    // loadRecipe sets isLoaded=false → history pauses, then isLoaded=true → history resets
    file.value = null;
    delete_image.value = false;
    bannerFor.value = null;
    await loadRecipe(original);
    discardDraft();
    toast("Zurückgesetzt.", "info");
  }
}

// Banner „Verwerfen“ (D11): sofort, mit Rückgängig samt localStorage-Eintrag
function discardFromBanner() {
  const entry: DraftEntry | null = peekDraft();
  const draftRecipe = current_recipe.value;
  bannerFor.value = null;
  resetToSaved();
  discardDraft();
  toast("Entwurf verworfen.", "info", {
    action: {
      label: "Rückgängig",
      onClick: () => {
        current_recipe.value = draftRecipe;
        if (entry) putDraft(entry);
      },
    },
  });
}

// --- Verlassen (D10): Sheet bei Änderungen, für alle Wege über den Router ---
// Eine Rückfrage für alle Navigationen, die währenddessen eintreffen
// (mehrfaches Zurück, Doppeltipp auf Schließen): Der Router verwirft die
// früheren, die zuletzt gewünschte folgt der Antwort.
let leaving: Promise<boolean> | null = null;
onBeforeRouteLeave(() => {
  if (!hasChanges.value || notLoadable.value) return true;
  leaving ??= askLeave().finally(() => (leaving = null));
  return leaving;
});

async function askLeave(): Promise<boolean> {
  const name = current_recipe.value?.recipe_name?.trim();
  const imagePending = !!file.value || delete_image.value;
  // „Als Entwurf behalten“ nur, wenn etwas in den Entwurf geht; ein Foto nie
  const actions: SheetAction[] = [
    { key: "save", label: "Speichern", variant: "primary" },
  ];
  if (isDirty.value) {
    actions.push({ key: "keep", label: "Als Entwurf behalten" });
  }
  actions.push({ key: "discard", label: "Verwerfen", variant: "danger" });
  const choice = await choose({
    title: name
      ? `Änderungen an „${name}“ speichern?`
      : "Änderungen speichern?",
    text: !imagePending
      ? undefined
      : isDirty.value
        ? "Die Änderung am Foto bleibt nicht im Entwurf, sie gilt nur mit Speichern."
        : "Die Änderung am Foto gilt nur mit Speichern.",
    actions,
    cancelLabel: "Weiter bearbeiten",
  });
  switch (choice) {
    case "save":
      return await saveRecipe();
    case "keep":
      // Sofort sichern: Scheitert es, bleibt der Editor offen
      if (flushDraft()) return true;
      toast(DRAFT_FAILED_TEXT, "danger");
      return false;
    case "discard":
      resetToSaved();
      discardDraft();
      return true;
    default:
      return false;
  }
}
// --- Abschnitte ziehen (Ziel erscheint erst mit dem Rezept) ---
const sectionContainerRef = ref<HTMLElement>();
useRowSortable(sectionContainerRef, {
  handle: ".section-drag-handle",
  onReorder(oldIndex, newIndex) {
    const sections = current_recipe.value?.sections;
    if (!sections) return;
    const [moved] = sections.splice(oldIndex, 1);
    sections.splice(newIndex, 0, moved!);
  },
});
// Schließen: zurück bzw. Home; die Rückfrage kommt aus dem Route-Guard
function close() {
  if (!window.history.state?.back) router.push("/");
  else router.back();
}
</script>

<template>
  <div id="edit-v2" ref="editRoot">
    <EditHeader
      :status="status"
      :can-undo="canUndo"
      :can-redo="canRedo"
      :can-save="!listRowOnly && !saving && hasChanges"
      :can-revert="hasChanges"
      @close="close"
      @undo="undo()"
      @redo="redo()"
      @save="saveRecipe"
      @preview="showPreview = true"
      @revert="revertRecipe"
    />
    <h1 class="visually-hidden">Rezept bearbeiten</h1>
    <DraftBanner
      v-if="showBanner"
      :saved-at="restoredFrom"
      @discard="discardFromBanner"
      @dismiss="bannerFor = null"
    />

    <BContainer v-if="notLoadable" class="mt-5">
      <div class="alert alert-warning text-center" role="alert">
        <i class="bi bi-cloud-slash"></i>
        {{ NOT_LOADABLE_TEXT }}
      </div>
    </BContainer>

    <!-- Listenzeile, Detail wird geladen -->
    <div v-else-if="listRowOnly" class="text-center mt-5">
      <div class="spinner-border" role="status">
        <span class="visually-hidden">Laden...</span>
      </div>
    </div>

    <BContainer v-else-if="current_recipe" class="edit-body mt-3 mb-5">
      <datalist id="ingredient-units-list">
        <option
          v-for="unit in ingredient_units"
          :key="unit"
          :value="unit"
        ></option>
      </datalist>

      <!-- Titel & Untertitel — nebeneinander auf lg+ -->
      <BRow class="mb-3 g-3">
        <BCol lg="6">
          <label for="v2-name" class="form-label mb-1">Titel</label>
          <BFormInput
            id="v2-name"
            placeholder="Namen eingeben"
            v-model="current_recipe.recipe_name"
          />
        </BCol>
        <BCol lg="6">
          <label for="v2-subtitle" class="form-label mb-1">Untertitel</label>
          <BFormInput
            id="v2-subtitle"
            placeholder="z. B. wie bei Oma"
            v-model="current_recipe.subtitle"
          />
        </BCol>
      </BRow>

      <EditTags v-model:tags="current_recipe.tags" class="mb-3" />

      <!-- Bild und Vorlage | Ergibt — nebeneinander auf lg+ -->
      <BRow class="g-3">
        <BCol lg="6">
          <EditImage
            v-model:file="file"
            v-model:delete-image="delete_image"
            :picture-src="own_picture_src"
            :recipe-name="current_recipe.recipe_name"
          />
          <!-- Vorlage des Foto-Imports zum Abgleich (nur sichtbar, wenn vorhanden) -->
          <SourceImages :recipe-id="current_recipe.recipe_uuid" />
        </BCol>
        <BCol lg="6">
          <YieldsField
            v-model:recalc="do_recalc"
            :recipe="current_recipe"
            @value="(v, unit) => setYieldsValue(v, unit)"
            @unit="setYieldsUnit"
          />
        </BCol>
      </BRow>

      <!-- ===== Rezept-Inhalt: SectionCards ===== -->
      <h2 class="h3 mt-4 mb-3">Rezept-Inhalt</h2>

      <div ref="sectionContainerRef">
        <SectionCard
          v-for="(section, idx) in current_recipe.sections"
          :key="'sec-' + idx"
          :section="section"
          :sections="current_recipe.sections"
          :ingredients="current_recipe.ingredients"
          :steps="current_recipe.steps"
          :section-index="idx"
          :show-header="current_recipe.sections.length > 1"
          @update:section-name="updateSectionName(idx, $event)"
          @delete-section="deleteSection(idx)"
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
      </div>

      <BButton variant="outline-secondary" class="mt-2" @click="addSection">
        <i class="bi bi-plus"></i> Abschnitt hinzufügen
      </BButton>

      <MoreDetails :recipe="current_recipe" />
    </BContainer>

    <!-- Preview Modal -->
    <BModal
      v-model="showPreview"
      title="Vorschau"
      size="xl"
      no-footer
      scrollable
    >
      <RecipeDisplay
        v-if="current_recipe"
        :recipe="current_recipe"
        :image-src="own_picture_src"
        title-tag="h2"
      />
    </BModal>
  </div>
</template>

<style scoped>
/* Felder des Kopfbereichs: 44 pt hoch, 16 px (X-03, X-07) */
.edit-body :deep(#v2-name),
.edit-body :deep(#v2-subtitle) {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
}
</style>
