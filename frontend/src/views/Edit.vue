<script setup lang="ts">
import { ref, computed, nextTick, onBeforeUnmount, watch } from "vue";
import { useRouter, useRoute, onBeforeRouteLeave } from "vue-router";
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
import { useConfirm, type SheetAction } from "@/composables/useConfirm";
import { useDraft, type DraftEntry } from "@/composables/useDraft";
import { useDraftImages } from "@/composables/useDraftImages";
import { useEditHistory } from "@/composables/useEditHistory";
import { NEW_QUERY, useNewRecipe } from "@/composables/useNewRecipe";
import { useRecipeStore } from "@/store/recipeStore";
import { uploadImages } from "@/store/imageUploads";
import { currentUserSub } from "@/auth/userManager";
import { editStatus } from "@/js/editStatus";
import { findInvalidQuantity } from "@/js/invalidQuantity";
import { normalizeForEditor } from "@/js/recipeSections";
import {
  isEmptyImages,
  queueImageUploads,
  type DraftImages,
} from "@/js/draftImages";
import { editUrl } from "@/js/slug";
import {
  EMPTY_RECIPE_TEXT,
  NEW_RECIPE_EMPTY_TEXT,
  TITLE_MISSING_TEXT,
  dropEmptyRows,
  hasRows,
  keepsRows,
} from "@/js/recipeRows";
import {
  LOCAL_PENDING_TEXT,
  LOCAL_REJECTED_TEXT,
  appendToast,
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

// Override do_recalc default
do_recalc.value = false;

// --- Nutzer: Entwürfe und Fotos gehören je einem Nutzer (`undefined`: noch nicht gelesen) ---
const userSub = ref<string | null | undefined>(store.userSub ?? undefined);
if (userSub.value === undefined) {
  void currentUserSub()
    .catch(() => null)
    .then((sub) => (userSub.value = sub ?? null));
}

// --- Modus „neu“ (7.1): Rezept gibt es erst nach dem ersten Speichern ---
const newMode = useNewRecipe({
  id: props.id,
  flagged: route.query?.[NEW_QUERY] !== undefined,
  known: store.recipes.some((r) => r.recipe_uuid === props.id),
  current: current_recipe,
  isLoaded,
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
const file = ref<File | null>(null);
const delete_image = ref(false);
/** Vorlagenseiten eines neuen Rezepts aus dem KI-Import (noch nicht hochgeladen) */
const sources = ref<Blob[]>(newMode.initialSources);
const imageChanged = computed(
  () => !!file.value || delete_image.value || sources.value.length > 0,
);
const hasChanges = computed(() => isDirty.value || imageChanged.value);
const saving = ref(false);
const editRoot = ref<HTMLElement>();
const showPreview = ref(false);

// Gespeichertes Foto bis zum Neuladen des Rezepts anzeigen (Upload im Hintergrund)
const committedPhoto = ref<string | null>(null);
const pictureSrc = computed(() =>
  committedPhoto.value === null ? own_picture_src.value : committedPhoto.value,
);
onBeforeUnmount(() => {
  if (committedPhoto.value) URL.revokeObjectURL(committedPhoto.value);
});

// --- Entwurf ---
const {
  draftState,
  restoredFrom,
  restoreDraft,
  discardDraft,
  peekDraft,
  putDraft,
  flushDraft,
} = useDraft(idRef, current_recipe, hasChanges, { sub: userSub, isNew });
const DRAFT_FAILED_TEXT =
  "Entwurf nicht gesichert: Speicher auf diesem Gerät nicht verfügbar. Bitte speichern oder weiter bearbeiten.";

// Fotos im Entwurf (IndexedDB); gesichert → Rezeptentwurf mitsichern, damit
// er auf Home erscheint
const draftImages = useDraftImages({
  uuid: idRef,
  sub: userSub,
  file,
  deleteImage: delete_image,
  sources,
  onSaved: () => void flushDraft(),
});
/** Foto-Änderung liegt (noch) nicht im Entwurf */
const imageUnsaved = computed(
  () => imageChanged.value && draftImages.state.value !== "saved",
);
const IMAGE_TOO_LARGE_TEXT =
  "Fotos zu groß für den Entwurf (höchstens 25 MB). Sie gelten nur mit Speichern.";
const IMAGE_DRAFT_FAILED_TEXT =
  "Foto nicht im Entwurf gesichert: Speicher auf diesem Gerät nicht verfügbar. Es gilt nur mit Speichern.";
const IMAGE_NOT_KEPT_TEXT =
  "Das Foto bleibt nicht im Entwurf, es gilt nur mit Speichern.";
let warnedState: string | null = null;
// Hinweis einmal je Fehlerart, nicht bei jeder Änderung
function warnImageState(state: string) {
  if (state === warnedState) return;
  warnedState = state === "tooLarge" || state === "failed" ? state : null;
  if (state === "tooLarge") toast(IMAGE_TOO_LARGE_TEXT, "warning");
  else if (state === "failed" && imageChanged.value) {
    toast(IMAGE_DRAFT_FAILED_TEXT, "warning");
  }
}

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

// Erst mit bekanntem Nutzer: Der Entwurf gehört ihm
const ready = computed(() => isLoaded.value && userSub.value !== undefined);

// --- Undo / Redo (inkl. Strg/Cmd+Z/Y) ---
const { undo, redo, canUndo, canRedo, reset } = useEditHistory(
  current_recipe,
  ready,
  {
    onLoaded() {
      // Regeln 1–2 vor dem Schnappschuss: Altrezepte gelten nicht als geändert
      if (normalize()) reset();
      // Neues Rezept: Ausgangsstand ist die Vorlage bzw. ein leeres Rezept
      loadedSnapshot.value = JSON.stringify(
        newMode.baseline() ?? current_recipe.value,
      );
      // Nur die Listenzeile: kein Editor, also auch keinen Entwurf darüber
      if (loadFailed.value) return;
      // Entwurf übernehmen, nicht rückgängig zu machen (normalisiert schon
      // parseDraft, damit er als unverändert gilt und seine Zeit behält)
      if (restoreDraft()) {
        reset();
        bannerFor.value = JSON.stringify(current_recipe.value);
      }
      void draftImages.restore();
      if (isNew.value && !current_recipe.value?.recipe_name) focusTitle();
      if (route.query?.draft) {
        router.replace({
          ...route,
          query: isNew.value ? { [NEW_QUERY]: "1" } : {},
        });
      }
    },
  },
);

const status = computed(() =>
  editStatus({
    saving: saving.value,
    dirty: hasChanges.value,
    imagePending: imageUnsaved.value,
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
const IMAGE_LATER_TEXT =
  "Foto noch nicht übertragen, es wird beim nächsten Online-Start erneut versucht.";
const IMAGE_FAILED_TEXT = "Foto konnte nicht hochgeladen werden.";
const IMAGE_LOST_TEXT =
  "Foto nicht gespeichert: Speicher auf diesem Gerät nicht verfügbar.";

/**
 * Fotos nach dem Speichern: aus dem Entwurf in die Upload-Vormerkung, dann
 * hochladen, sobald der Server das Rezept hat (`local`: nach der Übertragung,
 * `recipeStore.transferPending`). Ohne IndexedDB direkt hochladen bzw. bei
 * `local` ehrlich melden.
 */
async function commitImages(
  uuid: string,
  images: DraftImages,
  status: "saved" | "created" | "local",
) {
  if (isEmptyImages(images)) return;
  let queued = false;
  if (userSub.value) {
    try {
      await queueImageUploads(userSub.value, uuid, images);
      queued = true;
    } catch (e) {
      console.warn("Fotos nicht vorgemerkt", e);
    }
  }
  // Anzeige bis zum Neuladen; die Felder leeren löscht die Fotos im Entwurf
  if (images.photo !== undefined) {
    if (committedPhoto.value) URL.revokeObjectURL(committedPhoto.value);
    committedPhoto.value = images.photo
      ? URL.createObjectURL(images.photo)
      : "";
  }
  file.value = null;
  delete_image.value = false;
  sources.value = [];
  if (status === "local") {
    if (!queued) toast(IMAGE_LOST_TEXT, "warning");
    return;
  }
  if (queued) {
    void store.uploadQueuedImages().then((report) => {
      if (report.remaining > 0) toast(IMAGE_LATER_TEXT, "warning");
      else if (report.dropped > 0) toast(IMAGE_FAILED_TEXT, "danger");
    });
    return;
  }
  void uploadImages(uuid, images, {
    onPhoto: (id, imageId) => {
      const listed = store.recipes.find((r) => r.recipe_uuid === id);
      if (listed) listed.first_image_id = imageId;
    },
  }).catch(() => toast(IMAGE_FAILED_TEXT, "danger"));
}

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
  // Ohne Titel lehnte das Backend ab (422)
  if (!recipe.recipe_name?.trim()) {
    toast(TITLE_MISSING_TEXT, "warning");
    focusTitle();
    return false;
  }
  // Leere Zeilen fallen vorher weg (Konzept 4.2); bliebe nichts übrig, wo
  // vorher Inhalt war, lehnte das Backend ab (W.40): gar nicht erst senden.
  // Ein neues Rezept entsteht erst mit Inhalt (7.1, Konzept 4.2).
  const saved = JSON.parse(loadedSnapshot.value || "null") as Recipe | null;
  if (isNew.value && !keepsRows(recipe)) {
    toast(NEW_RECIPE_EMPTY_TEXT, "warning");
    return false;
  }
  if (!isNew.value && !keepsRows(recipe) && saved && hasRows(saved)) {
    toast(EMPTY_RECIPE_TEXT, "warning");
    return false;
  }
  dropEmptyRows(recipe);
  if (!hasChanges.value && !isNew.value) {
    toast("Unverändert.", "success");
    return true;
  }
  recipe.lastUpdated = new Date().toISOString();
  const uuid = recipe.recipe_uuid;
  const images = draftImages.current();
  const json = JSON.stringify(recipe);
  const creating = isNew.value;
  saving.value = true;
  try {
    if (creating) {
      const result = await store.appendRecipe(recipe);
      if (result.status === "failed") {
        toast(appendToast(result, "").message, "danger");
        return false;
      }
      await commitImages(uuid, images, result.status);
      if (currentJson.value === json) discardDraft();
      loadedSnapshot.value = json;
      // Ab jetzt ein normales Rezept: Route ohne Kennzeichen
      isNew.value = false;
      void router.replace(editUrl(uuid, recipe.recipe_name));
      if (result.status === "local") toast(LOCAL_PENDING_TEXT, "warning");
      else {
        const { message, variant } = appendToast(result, "Gespeichert.");
        toast(message, variant);
      }
      return true;
    }
    const result = await store.setRecipe(recipe);
    if (result.status === "failed") {
      toast(saveFailedMessage(result.error), "danger");
      return false;
    }
    await commitImages(uuid, images, result.status);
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
  // Felder leeren löscht auch die Fotos im Entwurf
  file.value = null;
  delete_image.value = false;
  sources.value = [];
}

// ⋮ „Änderungen verwerfen …“: Rückfrage, bleibt im Editor
async function revertRecipe() {
  if (!current_recipe.value || !hasChanges.value) return;
  const ok = await confirm({
    title: "Alle Änderungen verwerfen?",
    text: isNew.value
      ? "Das neue Rezept beginnt wieder leer."
      : "Das Rezept springt auf den gespeicherten Stand zurück.",
    confirmLabel: "Verwerfen",
    cancelLabel: "Weiter bearbeiten",
    danger: true,
  });
  if (!ok) return;
  bannerFor.value = null;
  if (isNew.value) {
    resetToSaved();
    discardDraft();
    toast("Zurückgesetzt.", "info");
    return;
  }
  const original = store.recipes[selected.value];
  if (original) {
    // loadRecipe sets isLoaded=false → history pauses, then isLoaded=true → history resets
    file.value = null;
    delete_image.value = false;
    sources.value = [];
    await loadRecipe(original);
    discardDraft();
    toast("Zurückgesetzt.", "info");
  }
}

// Banner „Verwerfen“ (D11): sofort, mit Rückgängig samt Entwurf und Fotos
function discardFromBanner() {
  const entry: DraftEntry | null = peekDraft();
  const draftRecipe = current_recipe.value;
  const images = {
    file: file.value,
    deleteImage: delete_image.value,
    sources: sources.value,
  };
  bannerFor.value = null;
  resetToSaved();
  discardDraft();
  toast("Entwurf verworfen.", "info", {
    action: {
      label: "Rückgängig",
      onClick: () => {
        current_recipe.value = draftRecipe;
        if (entry) putDraft(entry);
        file.value = images.file;
        delete_image.value = images.deleteImage;
        sources.value = images.sources;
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
  // Foto nicht im Entwurf (IndexedDB fehlt, zu groß): gilt nur mit Speichern
  const imageLost =
    imageChanged.value &&
    (draftImages.state.value === "failed" ||
      draftImages.state.value === "tooLarge");
  const actions: SheetAction[] = [
    { key: "save", label: "Speichern", variant: "primary" },
  ];
  // „Als Entwurf behalten“ nur, wenn etwas in den Entwurf geht
  if (isDirty.value || (imageChanged.value && !imageLost)) {
    actions.push({ key: "keep", label: "Als Entwurf behalten" });
  }
  actions.push({ key: "discard", label: "Verwerfen", variant: "danger" });
  const title = isNew.value
    ? name
      ? `Neues Rezept „${name}“ speichern?`
      : "Neues Rezept speichern?"
    : name
      ? `Änderungen an „${name}“ speichern?`
      : "Änderungen speichern?";
  const choice = await choose({
    title,
    text: !imageLost
      ? undefined
      : isDirty.value
        ? IMAGE_NOT_KEPT_TEXT
        : "Die Änderung am Foto gilt nur mit Speichern.",
    actions,
    cancelLabel: "Weiter bearbeiten",
  });
  switch (choice) {
    case "save":
      return await saveRecipe();
    case "keep": {
      // Sofort sichern: Scheitert es, bleibt der Editor offen
      if (!flushDraft()) {
        toast(DRAFT_FAILED_TEXT, "danger");
        return false;
      }
      // Fotos: laufendes Schreiben abwarten; neu gescheitert → melden, bleiben
      if (!(await draftImages.flush()) && !imageLost && imageChanged.value) {
        toast(IMAGE_DRAFT_FAILED_TEXT, "danger");
        return false;
      }
      return true;
    }
    case "discard":
      resetToSaved();
      discardDraft();
      // Löschen der Fotos im Entwurf abwarten: nichts bleibt zurück
      await draftImages.flush();
      return true;
    default:
      return false;
  }
}
// Schließen: zurück bzw. Home; die Rückfrage kommt aus dem Route-Guard
function close() {
  if (!window.history.state?.back) router.push("/");
  else router.back();
}

// Hinweis, sobald Fotos nicht in den Entwurf passen
watch(
  () => draftImages.state.value,
  (state) => warnImageState(state),
);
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
