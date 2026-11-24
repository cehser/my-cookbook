<script setup lang="ts">
import { ref, computed, nextTick, watch } from "vue";
import { useRouter, useRoute } from "vue-router";
import { onKeyStroke } from "@vueuse/core";
import SectionList from "@/components/edit/SectionList.vue";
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
import { useConfirm } from "@/composables/useConfirm";
import { useEditLeave } from "@/composables/useEditLeave";
import { useDraft, type DraftEntry } from "@/composables/useDraft";
import { editorRecipe, useEditBase } from "@/composables/useEditBase";
import { useEditImages } from "@/composables/useEditImages";
import { useEditHistory } from "@/composables/useEditHistory";
import { useNewRecipe } from "@/composables/useNewRecipe";
import { useSessionSub } from "@/composables/useSessionSub";
import { useRecipeStore } from "@/store/recipeStore";
import { editStatus } from "@/js/editStatus";
import { findInvalidQuantity } from "@/js/invalidQuantity";
import { normalizeForEditor } from "@/js/recipeSections";
import {
  applyAdoptedImage,
  imageOriginText,
  showLinkedImageHint,
} from "@/js/linkedImage";
import {
  TITLE_MISSING_TEXT,
  dropEmptyRows,
  saveBlockedText,
} from "@/js/recipeRows";
import {
  LOCAL_PENDING_TEXT,
  LOCAL_REJECTED_TEXT,
  saveFailedMessage,
} from "@/js/appendFeedback";
import { deepCopyJSON } from "@/js/deepCopy";
import { ConflictError } from "@/api/client";
import type { RecipeDetail } from "@/api/recipes";
import type { Recipe } from "@/types/recipe";

const props = defineProps<{ id: string }>();

const router = useRouter();
const route = useRoute();
const store = useRecipeStore();
const { toast } = useToast();
const { confirm } = useConfirm();

const idRef = computed(() => props.id);
const {
  current_recipe,
  isLoaded,
  loadFailed,
  loadedRevision,
  do_recalc,
  selected,
  own_picture_src,
  setYieldsUnit,
  setYieldsValue,
  loadRecipe,
} = useRecipeHelper({ recipeId: idRef });

// Override do_recalc default
do_recalc.value = false;

// Entwürfe und Fotos gehören je einem Nutzer (`undefined`: noch nicht gelesen)
const userSub = useSessionSub();
// Modus „neu“ (7.1): Rezept gibt es erst nach dem ersten Speichern
const newMode = useNewRecipe({
  id: props.id,
  current: current_recipe,
  isLoaded,
  hasChanges: () => hasChanges.value,
  onKnown: (listed) => void loadRecipe(listed),
});
const isNew = newMode.isNew;

// Gespeicherter Stand (JSON) für den Vergleich; Bildwahl zählt als Änderung
const loadedSnapshot = ref<string>("");
const currentJson = computed(() => JSON.stringify(current_recipe.value));
const isDirty = computed(
  () =>
    !!current_recipe.value &&
    !!loadedSnapshot.value &&
    currentJson.value !== loadedSnapshot.value,
);
// Basis (Revision) neben dem Rezept, bedingtes Speichern, Konflikt (12.4)
const base = useEditBase({
  uuid: idRef,
  sub: userSub,
  loadedSnapshot,
  // Entwurf samt `draftBase:` auf die neue Basis bringen (Nacharbeit 1)
  onBaseChanged: () => {
    if (hasDraft.value) flushDraft();
  },
});
// Fotos: Felder, Entwurf in der IndexedDB, Upload nach dem Speichern
const images = useEditImages({
  uuid: idRef,
  sub: userSub,
  initialSources: newMode.initialSources,
  ownPictureSrc: own_picture_src,
  onDraftSaved: () => void flushDraft(),
});
const { file, deleteImage: delete_image, sources, pictureSrc } = images;
const imageChanged = images.changed;
const hasChanges = computed(() => isDirty.value || imageChanged.value);
const saving = ref(false);
const editRoot = ref<HTMLElement>();
const showPreview = ref(false);

// --- Entwurf ---
const {
  hasDraft,
  draftState,
  restoredFrom,
  restoredBaseRevision,
  restoreDraft,
  discardDraft,
  peekDraft,
  putDraft,
  flushDraft,
} = useDraft(idRef, current_recipe, hasChanges, {
  sub: userSub,
  isNew,
  baseRevision: () => (isNew.value ? null : base.baseRevision.value),
  onWrite: base.onDraftWritten,
  onDiscard: base.onDraftDiscarded,
});

// Banner bis zur ersten Änderung bzw. bis zum Schließen (Konzept 4.4)
const bannerFor = ref<string | null>(null);
const showBanner = computed(
  () => bannerFor.value !== null && bannerFor.value === currentJson.value,
);

/** Abschnitte normalisieren (Konzept Editor 3, Regeln 1–2) */
const normalize = () =>
  !!current_recipe.value && normalizeForEditor(current_recipe.value);

const focusTitle = () =>
  void nextTick(() => document.getElementById("v2-name")?.focus());

// --- Undo / Redo (inkl. Strg/Cmd+Z/Y); erst mit bekanntem Nutzer (Entwurf) ---
const { undo, redo, canUndo, canRedo, reset } = useEditHistory(
  current_recipe,
  computed(() => isLoaded.value && userSub.value !== undefined),
  {
    onLoaded() {
      // Regeln 1–2 vor dem Schnappschuss: Altrezepte gelten nicht als geändert
      if (normalize()) reset();
      // Neues Rezept: Ausgangsstand ist die Vorlage bzw. ein leeres Rezept
      // (ohne Revision, das erste Speichern legt an); sonst die geladene
      // Fassung mit ihrer Revision als Basis (12.4)
      const baseline = newMode.baseline();
      base.setLoaded(
        baseline ? null : loadedRevision.value,
        JSON.stringify(baseline ?? current_recipe.value),
      );
      // Nur die Listenzeile: kein Editor, also auch keinen Entwurf darüber
      if (loadFailed.value) return;
      // Entwurf übernehmen, nicht rückgängig zu machen (normalisiert schon
      // parseDraft, damit er als unverändert gilt und seine Zeit behält).
      // Er speichert gegen seine Basis, nicht gegen die eben geladene
      if (restoreDraft()) {
        reset();
        bannerFor.value = JSON.stringify(current_recipe.value);
        if (!isNew.value) base.restoreFromDraft(restoredBaseRevision.value);
      }
      void images.restore();
      if (isNew.value && !current_recipe.value?.recipe_name) focusTitle();
      if (route.query?.draft) {
        router.replace({ ...route, query: newMode.queryAfterDraft() });
      }
    },
  },
);

const status = computed(() =>
  editStatus({
    saving: saving.value,
    dirty: hasChanges.value,
    imagePending: images.unsaved.value,
    draftState: draftState.value,
    isNew: isNew.value,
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
 * als Toast. Ein neues Rezept wird dabei angelegt (`appendRecipe`).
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
  // Ohne Titel bzw. Inhalt nicht senden (422, W.40; neues Rezept: 7.1)
  const saved = JSON.parse(loadedSnapshot.value || "null") as Recipe | null;
  const blocked = saveBlockedText(recipe, saved, isNew.value);
  if (blocked) {
    toast(blocked, "warning");
    if (blocked === TITLE_MISSING_TEXT) focusTitle();
    return false;
  }
  dropEmptyRows(recipe);
  if (!hasChanges.value && !isNew.value) {
    toast("Unverändert.", "success");
    return true;
  }
  const uuid = recipe.recipe_uuid;
  const changes = images.current();
  const settleLink = images.dropLinkedImage(recipe, changes);
  const json = JSON.stringify(recipe);
  // Zeitstempel nur an der gesendeten Kopie: Aus dem lebenden Rezept
  // schreibt der Entwurf, nach `failed` stünde dort sonst „jetzt“ (12.4)
  const sending: Recipe = {
    ...deepCopyJSON(recipe),
    lastUpdated: new Date().toISOString(),
  };
  saving.value = true;
  const answer: SaveAnswer = {};
  try {
    // Neues Rezept: anlegen (meldet selbst); sonst PUT gegen die Basis
    const status = await settleLink(
      isNew.value ? newMode.create(sending) : saveExisting(sending, answer),
    );
    if (!status) return false;
    await images.commit(uuid, changes, status);
    // Nur verwerfen, was gespeichert wurde (nicht spätere Eingaben)
    if (currentJson.value === json) discardDraft();
    if (status === "local") loadedSnapshot.value = json;
    // Gespeichert bzw. angelegt: Antwort-Revision wird Basis
    else {
      base.setLoaded(
        answer.revision ?? store.listRevisions[uuid] ?? null,
        json,
      );
    }
    return true;
  } finally {
    saving.value = false;
    // Konflikt: Rückfrage erst nach dem Speichern (aus dem Verlassen-Sheet
    // ist die Navigation dann abgebrochen, das Sheet übernimmt)
    if (answer.conflict) {
      void resolveConflict(answer.conflict, answer.unknownBase);
    }
  }
}

/** Ergebnis des PUT für `saveRecipe`: Revision bzw. Serverfassung bei 409. */
interface SaveAnswer {
  revision?: string | null;
  conflict?: RecipeDetail;
  /** Abweichung bei Basis ohne Revision (O17), kein 409 des Servers */
  unknownBase?: boolean;
}

/**
 * PUT eines vorhandenen Rezepts gegen die Basis, mit Meldung; `null` bei
 * `failed`. Ein Konflikt kommt in `answer.conflict` zurück.
 */
async function saveExisting(recipe: Recipe, answer: SaveAnswer) {
  const result = await base.save(recipe);
  if (result.status === "failed") {
    if (result.error instanceof ConflictError) {
      answer.conflict = result.error.current;
      answer.unknownBase = result.error.unknownBase;
    } else toast(saveFailedMessage(result.error), "danger");
    return null;
  }
  // Fremd abgelehnt: bleibt nur hier, wird nicht übertragen
  if (result.status === "saved") {
    answer.revision = result.detail?.revision ?? null;
    toast("Gespeichert.", "success");
  } else if (result.stillRejected) toast(LOCAL_REJECTED_TEXT, "warning");
  else toast(LOCAL_PENDING_TEXT, "warning");
  return result.status;
}

/**
 * Konflikt beim Speichern (12.4, Minimal-Sheet): „Meine übernehmen“ setzt
 * die Serverfassung als Basis und speichert erneut (überschreibt bewusst),
 * „Meine verwerfen“ zeigt sie und verwirft Entwurf und Fotos, Abbrechen
 * lässt Editor und Entwurf, wie sie sind (die Basis bleibt; erneutes
 * Speichern fragt wieder). Gespeicherter Stand und Basis gehören danach
 * zusammen, sonst gälte der Editor als geändert, wo er es nicht ist.
 */
async function resolveConflict(current: RecipeDetail, unknownBase = false) {
  const name = current_recipe.value?.recipe_name || current.recipe_name;
  const choice = await base.askConflict(name, { unknownBase });
  if (!choice || current_recipe.value?.recipe_uuid !== current.id) return;
  const theirs = editorRecipe(current);
  base.setLoaded(current.revision, JSON.stringify(theirs));
  if (choice === "mine") {
    await saveRecipe();
    return;
  }
  bannerFor.value = null;
  current_recipe.value = theirs;
  images.clear();
  discardDraft();
  toast("Änderungen verworfen, aktueller Stand geladen.", "info");
}

// „Bild nur verlinkt“ (E6): nur für Rezepte, die der Server schon hat
const linkedRecipeId = computed(() => {
  const recipe = current_recipe.value;
  if (!recipe || isNew.value || notLoadable.value) return undefined;
  const show = showLinkedImageHint(recipe, {
    canEdit: store.canEdit,
    local: !!store.localStatus(recipe.recipe_uuid),
  });
  return show ? recipe.recipe_uuid : undefined;
});

// Herkunft des Bilds eines KI-Imports per URL (W.65): Hinweis an der Vorschau,
// bis gespeichert, entfernt oder ersetzt wird; danach nicht wieder
const imageOrigin = ref(newMode.initialImageOrigin);
watch(
  [isNew, file, delete_image, () => current_recipe.value?.imageurl],
  ([fresh, chosen, removed, url]) => {
    const origin = imageOrigin.value;
    if (origin && (!fresh || chosen || removed || url !== origin.url)) {
      imageOrigin.value = null;
    }
  },
);
const imageOriginNote = computed(() =>
  imageOrigin.value ? imageOriginText(imageOrigin.value) : "",
);

/**
 * Bild auf dem Server übernommen: Bildfelder im Editor und im gespeicherten
 * Stand angleichen. Sonst gälte der Editor als geändert, und ein späteres
 * Speichern schickte die alte `imageurl` mit (der Server lüde sie erneut).
 * `revision` (nur nach Erfolg, 12.4): Revision nach der Übernahme; sie wird
 * Basis, sonst wäre das nächste Speichern ein Konflikt mit sich selbst. Nur
 * wenn die Basis der geladene Stand war (kein älterer Entwurf darüber),
 * sonst überginge sie fremde Änderungen dazwischen.
 */
function onImageAdopted(adopted: Recipe, revision?: string) {
  const recipe = current_recipe.value;
  if (!recipe || recipe.recipe_uuid !== adopted.recipe_uuid) return;
  const wasDirty = isDirty.value;
  const onLoadedBase =
    !!base.loadedRevision.value &&
    base.baseRevision.value === base.loadedRevision.value;
  applyAdoptedImage(recipe, adopted);
  // Unverändert: Stand neu fassen (gleiche Schlüsselreihenfolge wie der Editor)
  if (!wasDirty) loadedSnapshot.value = JSON.stringify(recipe);
  else if (loadedSnapshot.value) {
    const saved = JSON.parse(loadedSnapshot.value) as Recipe;
    applyAdoptedImage(saved, adopted);
    loadedSnapshot.value = JSON.stringify(saved);
  }
  if (revision && onLoadedBase) {
    base.setLoaded(revision, loadedSnapshot.value);
  }
}

/** Editor auf den gespeicherten Stand; der Verlauf (↶) behält den Schritt. */
function resetToSaved() {
  current_recipe.value = JSON.parse(loadedSnapshot.value) as Recipe;
  // Basis wieder die des gespeicherten Stands (nicht die eines Entwurfs)
  base.resetToLoaded();
  // Felder leeren löscht auch die Fotos im Entwurf
  images.clear();
}

// ⋮ „Änderungen verwerfen …“: Rückfrage, bleibt im Editor
async function revertRecipe() {
  if (!current_recipe.value || !hasChanges.value) return;
  const ok = await confirm({
    title: "Alle Änderungen verwerfen?",
    text: newMode.revertText(),
    confirmLabel: "Verwerfen",
    cancelLabel: "Weiter bearbeiten",
    danger: true,
  });
  if (!ok) return;
  bannerFor.value = null;
  const original = isNew.value ? null : store.recipes[selected.value];
  // loadRecipe: isLoaded false → true, der Verlauf beginnt neu
  if (original) {
    images.clear();
    await loadRecipe(original);
  } else resetToSaved();
  discardDraft();
  toast("Zurückgesetzt.", "info");
}

// Banner „Verwerfen“ (D11): sofort, mit Rückgängig samt Entwurf und Fotos
function discardFromBanner() {
  const entry: DraftEntry | null = peekDraft();
  const draftRecipe = current_recipe.value;
  const before = images.snapshot();
  const baseBefore = base.state();
  bannerFor.value = null;
  resetToSaved();
  discardDraft();
  toast("Entwurf verworfen.", "info", {
    action: {
      label: "Rückgängig",
      onClick: () => {
        current_recipe.value = draftRecipe;
        // Basis des Entwurfs zurück (vor `putDraft`: sichert sie mit)
        base.applyState(baseBefore);
        if (entry) putDraft(entry);
        images.apply(before);
      },
    },
  });
}

// --- Verlassen (D10): Sheet bei Änderungen, für alle Wege über den Router ---
useEditLeave({
  hasChanges: () => hasChanges.value,
  notLoadable: () => notLoadable.value,
  recipeDirty: () => isDirty.value,
  imageChanged: () => imageChanged.value,
  imageLost: () => images.lost.value,
  title: () => newMode.leaveTitle(current_recipe.value?.recipe_name?.trim()),
  text: () => images.leaveText(isDirty.value),
  save: saveRecipe,
  flushDraft,
  flushImages: images.flush,
  discard: () => {
    resetToSaved();
    discardDraft();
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
      :can-save="!listRowOnly && !saving && (hasChanges || isNew)"
      :can-revert="hasChanges"
      @close="close"
      @undo="undo()"
      @redo="redo()"
      @save="saveRecipe"
      @preview="showPreview = true"
      @revert="revertRecipe"
    />
    <h1 class="visually-hidden">
      {{ isNew ? "Neues Rezept" : "Rezept bearbeiten" }}
    </h1>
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
            :picture-src="pictureSrc"
            :recipe-name="current_recipe.recipe_name"
            :linked-recipe-id="linkedRecipeId"
            :origin-note="imageOriginNote"
            @adopted="onImageAdopted"
          />
          <!-- Vorlage des Foto-Imports zum Abgleich (nur sichtbar, wenn vorhanden) -->
          <SourceImages
            :recipe-id="isNew ? '' : current_recipe.recipe_uuid"
            :pages="sources"
          />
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

      <!-- Rezept-Inhalt: Listen bzw. Abschnitte (U.19) -->
      <h2 class="h3 mt-4 mb-3">Rezept-Inhalt</h2>

      <SectionList :recipe="current_recipe" />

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
        :image-src="pictureSrc"
        title-tag="h2"
        :with-nutrition="false"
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
