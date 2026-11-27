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
import { useEditBase } from "@/composables/useEditBase";
import { useEditImages } from "@/composables/useEditImages";
import { NOT_LOADABLE_TEXT, useEditSave } from "@/composables/useEditSave";
import { useEditHistory } from "@/composables/useEditHistory";
import { useNewRecipe } from "@/composables/useNewRecipe";
import { useSessionSub } from "@/composables/useSessionSub";
import { useRecipeStore } from "@/store/recipeStore";
import { editStatus } from "@/js/editStatus";
import { isChangeStatus, needsDecision } from "@/js/localStatus";
import { useLocalChange } from "@/composables/useLocalChange";
import { normalizeForEditor } from "@/js/recipeSections";
import {
  applyAdoptedImage,
  imageOriginText,
  showLinkedImageHint,
} from "@/js/linkedImage";
import { recipeUrl } from "@/js/slug";
import { RECIPE_UPDATED_TEXT } from "@/js/appendFeedback";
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
} = useRecipeHelper({
  recipeId: idRef,
  // Neuere Serverfassung nach dem Detail-Cache (W.87): nur ohne Änderungen
  // (auch kein übernommener Entwurf), sonst fragt das Speichern (12.4)
  canReplace: () => !hasChanges.value,
  onUpdated: () => toast(RECIPE_UPDATED_TEXT, "info"),
});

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
      // Konflikt bzw. auf dem Server gelöscht (12.6): gleich entscheiden
      if (!isNew.value && opensDecision()) void decideOnOpen();
      if (isNew.value && !current_recipe.value?.recipe_name) focusTitle();
      if (route.query?.draft) {
        router.replace({ ...route, query: newMode.queryAfterDraft() });
      }
    },
  },
);

// Detail nicht ladbar: Die Listenzeile hat keine Zutaten und Schritte, ein
// Speichern ersetzte das Rezept auf dem Server (der Store lehnt es zusätzlich ab)
const listRowOnly = computed(() => current_recipe.value?.listOnly === true);
const notLoadable = computed(
  () => isLoaded.value && (loadFailed.value || listRowOnly.value),
);

// --- Speichern (Prüfungen, PUT gegen die Basis, Konflikt-Sheet) ---
const { saving, saveRecipe } = useEditSave({
  current: current_recipe,
  loadedSnapshot,
  currentJson,
  hasChanges,
  isNew,
  notLoadable: () => listRowOnly.value || notLoadable.value,
  editRoot,
  focusTitle,
  base,
  images,
  create: newMode.create,
  discardDraft,
  onTheirs: () => {
    bannerFor.value = null;
  },
});

// Kennzeichen des Rezepts (vorgemerkte Anlage bzw. Änderung, 12.6)
const localStatus = computed(() =>
  current_recipe.value?.recipe_uuid && !isNew.value
    ? store.localStatus(current_recipe.value.recipe_uuid)
    : null,
);

const status = computed(() =>
  editStatus({
    saving: saving.value,
    dirty: hasChanges.value,
    imagePending: images.unsaved.value,
    draftState: draftState.value,
    isNew: isNew.value,
    local: localStatus.value === "pending" || localStatus.value === "rejected",
    changed: isChangeStatus(localStatus.value),
  }),
);

onKeyStroke("s", (e) => {
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    void saveRecipe();
  }
});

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
// --- Vorgemerkte Änderung mit Konflikt bzw. gelöscht (12.6) ---
const { decide } = useLocalChange();
const opensDecision = () =>
  needsDecision(localStatus.value) && localStatus.value !== "updateRejected";

/**
 * Minimal-Sheet beim Öffnen. Danach zeigt der Editor den nun gültigen
 * Stand: verworfen → Serverstand (bzw. Übersicht, wenn das Rezept weg ist),
 * Kopie → Ansicht der Kopie (Entwurf und Fotos gingen mit; dieselbe
 * Editor-Instanz für eine andere ID wäre nicht vorgesehen), übernommen bzw.
 * wieder angelegt → neu laden, sofern nichts ungesichert offen ist.
 */
async function decideOnOpen() {
  const uuid = props.id;
  deciding = true;
  const outcome = await decide(uuid).finally(() => {
    deciding = false;
  });
  if (!outcome || current_recipe.value?.recipe_uuid !== uuid) return;
  const row = store.recipes.find((r) => r.recipe_uuid === uuid);
  const leave = outcome.choice === "theirs" || outcome.choice === "copy";
  if (!leave && hasChanges.value) return;
  // Verworfen bzw. an die Kopie: Editor ohne Änderungen, sonst fragte das
  // Verlassen nach (der Entwurf ist schon weg bzw. bei der Kopie)
  bannerFor.value = null;
  resetToSaved();
  discardDraft();
  if (outcome.copy) {
    await router.replace(
      recipeUrl(outcome.copy.recipe_uuid, outcome.copy.recipe_name),
    );
  } else if (!row) await router.replace("/");
  else await loadRecipe(row);
}

/** Sheet aus dem Editor offen: dessen Folge regelt `decideOnOpen` */
let deciding = false;

/**
 * Stand der vorgemerkten Änderung hat sich von außen geändert (Nacharbeit
 * 1): übertragen, oder über „Ansehen“ im Toast bzw. in einem anderen Weg
 * entschieden. Ohne ungesicherte Änderungen lädt der Editor den nun gültigen
 * Stand (sonst bliebe seine Basis die alte `changeId`, das nächste Speichern
 * wäre ein 409); ist das Rezept weg, geht es zur Übersicht. Mit
 * ungesicherten Änderungen bleibt alles: Das Speichern trifft dann auf den
 * neuen Stand und fragt über das Konflikt-Sheet aus 12.4, nichts wird still
 * überschrieben. Ein neuer Konflikt aus der Übertragung öffnet hier kein
 * Sheet (die Übertragung öffnet nie eins); der Toast bietet „Ansehen“.
 */
watch(localStatus, (now, before) => {
  if (deciding || isNew.value || !isChangeStatus(before)) return;
  if (now === "conflict" || now === "gone" || hasChanges.value) return;
  const row = store.recipes.find((r) => r.recipe_uuid === props.id);
  if (!row) void router.replace("/");
  else void loadRecipe(row);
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
