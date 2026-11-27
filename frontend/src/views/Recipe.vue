<script setup lang="ts">
import { ref, computed, watch, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useRecipeHelper } from "@/composables/useRecipeHelper";
import { useRecentRecipes } from "@/composables/useRecentRecipes";
import { useRecipeStore } from "@/store/recipeStore";
import { useUIStore } from "@/store/uiStore";
import RecipeDisplay from "@/components/recipe/display/RecipeDisplay.vue";
import ShareManager from "@/components/recipe/ui/ShareManager.vue";
import RecipePdfSheet from "@/components/recipe/ui/RecipePdfSheet.vue";
import SourceImages from "@/components/recipe/display/SourceImages.vue";
import * as jsyaml from "js-yaml";
import { useToast } from "@/composables/useToast";
import { useWakeLock } from "@/composables/useWakeLock";
import { saveBlob } from "@/js/download";
import { editUrl } from "@/js/slug";
import { duplicateRecipe } from "@/js/recipes";
import { stageNewRecipe } from "@/composables/useNewRecipe";
import { canFavorite } from "@/auth/role";
import { useRecipeDelete } from "@/composables/useRecipeDelete";
import AppMenu from "@/components/common/AppMenu.vue";
import { recipeLookupState } from "@/js/recipeLookup";
import LinkedImageHint from "@/components/recipe/ui/LinkedImageHint.vue";
import { applyAdoptedImage, showLinkedImageHint } from "@/js/linkedImage";
import { useNutritionEstimate } from "@/composables/useNutritionEstimate";
import { useLocalChange } from "@/composables/useLocalChange";
import { isChangeStatus } from "@/js/localStatus";
import { RECIPE_UPDATED_TEXT } from "@/js/appendFeedback";
import type { Recipe } from "@/types/recipe";

const props = defineProps<{ id: string }>();

const router = useRouter();
const store = useRecipeStore();
const uiStore = useUIStore();
const { toast: showToast } = useToast();
const { trackRecipe, forgetRecipe } = useRecentRecipes();
const { deleteRecipe: removeRecipe } = useRecipeDelete();

const idRef = computed(() => props.id);
const { current_recipe, own_picture_src, loadRecipe, isLoaded } =
  useRecipeHelper({
    recipeId: idRef,
    // Neuere Fassung vom Server ersetzt die Ansicht (W.87): ohne Animation,
    // Scrollposition bleibt, neutraler Hinweis
    onUpdated: () => showToast(RECIPE_UPDATED_TEXT, "info"),
  });

// Nur die Listenzeile, vollständige Fassung lädt noch (W.87): Kopf sofort,
// Zutaten und Schritte als Skelett (verzögert) statt leerer Abschnitte
const loadingDetail = computed(
  () => !isLoaded.value && current_recipe.value?.listOnly === true,
);

// Vorgemerkte Änderung (12.6): Kennzeichen im Kopf, Sheet bei Konflikt,
// gelöscht, abgelehnt. Ändert sich der Stand (übertragen, entschieden),
// zeigt die Ansicht die nun gültige Fassung (lokal bzw. Server).
const localStatus = computed(() =>
  current_recipe.value
    ? store.localStatus(current_recipe.value.recipe_uuid)
    : null,
);
const { decide } = useLocalChange();
async function decideLocal() {
  if (current_recipe.value) await decide(current_recipe.value.recipe_uuid);
}
watch(localStatus, (now, before) => {
  if (!isChangeStatus(now) && !isChangeStatus(before)) return;
  const row = store.recipes.find((r) => r.recipe_uuid === props.id);
  if (row) void loadRecipe(row);
});

const showShareManager = ref(false);
const showPdf = ref(false);
const display = ref<InstanceType<typeof RecipeDisplay> | null>(null);
// Ohne Ansicht (noch nicht gemountet): Grundmenge
const pdfScaling = computed(
  () => display.value?.scaling ?? { portions: null, unit: null, factor: 1 },
);

// Unbekanntes Rezept (R-09): erst nach verbindlich geladener Liste
const lookup = computed(() =>
  recipeLookupState({
    id: props.id,
    recipeIds: store.recipes.map((r) => r.recipe_uuid),
    pendingIds: store.pendingIds,
    listSource: store.recipeListSource,
  }),
);
const missing = computed(
  () => lookup.value === "not-found" || lookup.value === "unavailable",
);

// Computed
const settings = computed(() => store.settings);
// Stern ab Rolle `readonly`; ⋮-Menü für alle, Bearbeiten-Einträge nach Recht
const showStar = computed(() => canFavorite(settings.value.role));
const mayEdit = computed(() => store.canEdit);
// Ersteller aus der Liste (frisch aus der API); ältere Detail-Caches kennen
// `created_by` noch nicht
const mayDelete = computed(() => {
  const current = current_recipe.value;
  if (!current) return false;
  const listed = store.recipes.find(
    (r) => r.recipe_uuid === current.recipe_uuid,
  );
  return store.canDelete(listed ?? current);
});

// „Bild nur verlinkt“ (E6): Bearbeiter, Rezept auf dem Server, ohne eigenes Foto
const linkedImageHint = computed(() =>
  showLinkedImageHint(current_recipe.value, {
    canEdit: mayEdit.value,
    local:
      !!current_recipe.value?.recipe_uuid &&
      !!store.localStatus(current_recipe.value.recipe_uuid),
  }),
);

// Nährwerte schätzen (13.2): Bearbeiter, Rezept auf dem Server, vollständig
const nutrition = useNutritionEstimate(current_recipe, mayEdit);

function onImageAdopted(adopted: Recipe) {
  if (current_recipe.value?.recipe_uuid !== adopted.recipe_uuid) return;
  applyAdoptedImage(current_recipe.value, adopted);
}

const isFavorite = computed(() => {
  if (!current_recipe.value?.recipe_uuid) return false;
  return store.favorites.includes(current_recipe.value.recipe_uuid);
});

/**
 * Rezept beginnt oben (W.83), sofort, ohne Animation (W.81). Beim Öffnen
 * (`onMounted`) und beim Wechsel des Rezepts in derselben Ansicht. Ohne
 * Überblendung (W.91) behielte das Rezept sonst die Position der Startseite,
 * sobald es beim ersten Bild schon lang genug ist (etwa vollständig aus dem
 * Speicher); `onMounted` läuft vor dem ersten Bild. Hier statt `scrollBehavior`
 * im Router: Der setzte `history.scrollRestoration` auf `manual` (W.99) und
 * gälte für alle Routen; die Startseite stellt sich selbst her, Suche,
 * Favoriten und Profil regelt der Router ohne `scrollBehavior` (W.95).
 */
const scrollToTop = () => window.scrollTo({ top: 0, behavior: "instant" });

// Watch
watch(() => props.id, scrollToTop);

// Lifecycle
onMounted(() => {
  scrollToTop();
  uiStore.restoreUIState();
  if (!props.id) return;
  if (lookup.value === "not-found") forgetRecipe(props.id);
  else trackRecipe(props.id);
});

// Nicht (mehr) vorhanden: aus „Zuletzt“ entfernen
watch(lookup, (state) => {
  if (state === "not-found" && props.id) forgetRecipe(props.id);
});

// Bildschirm anlassen (R-02). Nach dem onMounted oben aufrufen: Die Hooks
// laufen in Reihenfolge, die Einstellung ist dann schon geladen.
const keepAwake = computed(() => uiStore.recipe.keepAwake);
const { isSupported: wakeLockSupported } = useWakeLock(keepAwake);

// Methods
function toggleFavorite() {
  if (!current_recipe.value?.recipe_uuid) return;
  if (isFavorite.value) {
    store.removeFavorite(current_recipe.value.recipe_uuid);
  } else {
    store.addFavorite(current_recipe.value.recipe_uuid);
  }
}

function goToEdit() {
  if (!current_recipe.value) return;
  router.push(
    editUrl(current_recipe.value.recipe_uuid, current_recipe.value.recipe_name),
  );
}

/**
 * Duplizieren (R-15, 7.1): Die Kopie öffnet im Editor im Modus „neu“ und wird
 * erst beim Speichern angelegt. Bilder des Originals gehen nicht mit (siehe
 * `duplicateRecipe`), im Editor lässt sich ein Foto wählen.
 */
async function copyRecipe() {
  const shown = current_recipe.value;
  // Vollständige Fassung: Eine Listenzeile wäre ein leeres Rezept
  const complete = shown ? await store.loadCompleteRecipe(shown) : null;
  if (!complete) {
    showToast(
      "Rezept konnte nicht dupliziert werden: nicht vollständig geladen.",
      "danger",
    );
    return;
  }
  void router.push(stageNewRecipe(duplicateRecipe(complete)));
}

async function deleteRecipe() {
  if (!current_recipe.value) {
    showToast("Rezept konnte nicht gelöscht werden", "danger");
    return;
  }
  const { recipe_uuid } = current_recipe.value;
  // Erst zur Übersicht, dann löschen: Sonst meldete diese Ansicht kurz
  // „Rezept nicht gefunden“. Toast mit Rückgängig erscheint dort.
  // Navigation abgebrochen: nichts löschen
  if (await router.push("/")) return;
  await removeRecipe(recipe_uuid);
}

function shareRecipe() {
  if (!current_recipe.value) return;
  showShareManager.value = true;
}

function openPdf() {
  if (!current_recipe.value) return;
  // Listenzeile: PDF wäre ohne Zutaten und Schritte
  if (current_recipe.value.listOnly) {
    showToast("Kein PDF: Rezept nicht vollständig geladen.", "danger");
    return;
  }
  showPdf.value = true;
}

function exportRecipe() {
  if (!current_recipe.value) return;
  // Listenzeile (Detail nicht geladen): Export wäre ohne Zutaten und Schritte
  if (current_recipe.value.listOnly) {
    showToast("Rezept nicht exportiert: nicht vollständig geladen.", "danger");
    return;
  }
  const yaml = jsyaml.dump(current_recipe.value);
  saveBlob(
    new Blob([yaml], { type: "text/yaml" }),
    `${current_recipe.value.recipe_name || "recipe"}.yaml`,
  );
}
function goBack() {
  // If opened via direct link (no previous route), go to gallery
  if (!window.history.state?.back) {
    router.push("/");
  } else {
    router.back();
  }
}
</script>

<template>
  <div id="recipe">
    <div class="view-header">
      <button class="btn-icon" @click="goBack" title="Zurück">
        <i class="bi bi-arrow-left"></i>
      </button>
      <span class="view-header-title">{{
        current_recipe?.recipe_name || "Rezept"
      }}</span>
      <div v-if="current_recipe" class="view-header-actions">
        <button
          v-if="showStar"
          class="btn-icon"
          @click="toggleFavorite"
          :title="
            isFavorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'
          "
        >
          <i
            class="bi"
            :class="
              isFavorite
                ? 'bi-star-fill favorite-icon favorite-on-dark'
                : 'bi-star'
            "
          ></i>
        </button>
        <AppMenu label="Menü">
          <template v-if="mayEdit">
            <button type="button" role="menuitem" @click="goToEdit">
              <i class="bi bi-pencil-square" aria-hidden="true"></i> Bearbeiten
            </button>
            <button type="button" role="menuitem" @click="copyRecipe">
              <i class="bi bi-files" aria-hidden="true"></i> Duplizieren
            </button>
            <!-- Links anlegen und widerrufen erst ab `editor` (Backend) -->
            <button type="button" role="menuitem" @click="shareRecipe">
              <i class="bi bi-share" aria-hidden="true"></i> Teilen
            </button>
            <button type="button" role="menuitem" @click="exportRecipe">
              <i class="bi bi-download" aria-hidden="true"></i> Als Datei
              exportieren
            </button>
            <template v-if="nutrition.available.value">
              <div
                v-if="nutrition.busy.value"
                role="menuitem"
                aria-disabled="true"
              >
                <span
                  class="spinner-border spinner-border-sm"
                  aria-hidden="true"
                ></span>
                Nährwerte werden geschätzt …
              </div>
              <div
                v-else-if="!nutrition.online.value"
                role="menuitem"
                aria-disabled="true"
              >
                <i class="bi bi-fire" aria-hidden="true"></i> Nährwerte schätzen
                geht nur mit Verbindung
              </div>
              <button
                v-else
                type="button"
                role="menuitem"
                @click="nutrition.estimate"
              >
                <i class="bi bi-fire" aria-hidden="true"></i>
                {{
                  nutrition.hasEstimate.value
                    ? "Nährwerte neu schätzen"
                    : "Nährwerte schätzen"
                }}
              </button>
            </template>
            <hr role="separator" class="dropdown-divider" />
          </template>
          <!-- Lesen genügt (10.1) -->
          <button type="button" role="menuitem" @click="openPdf">
            <i class="bi bi-file-earmark-pdf" aria-hidden="true"></i> Als PDF
            teilen
          </button>
          <button
            v-if="wakeLockSupported"
            type="button"
            role="menuitemcheckbox"
            :aria-checked="keepAwake"
            @click="uiStore.setRecipeKeepAwake(!keepAwake)"
          >
            <i class="bi bi-brightness-high" aria-hidden="true"></i> Bildschirm
            anlassen
            <i
              class="bi ms-auto"
              :class="keepAwake ? 'bi-toggle-on' : 'bi-toggle-off'"
              aria-hidden="true"
            ></i>
          </button>
          <div v-else role="menuitem" aria-disabled="true">
            <i class="bi bi-brightness-high" aria-hidden="true"></i> Bildschirm
            anlassen: von diesem Gerät nicht unterstützt
          </div>
          <template v-if="mayDelete">
            <hr role="separator" class="dropdown-divider" />
            <button
              type="button"
              role="menuitem"
              class="text-danger"
              @click="deleteRecipe"
            >
              <i class="bi bi-trash" aria-hidden="true"></i> Löschen
            </button>
          </template>
        </AppMenu>
      </div>
    </div>

    <!-- Pending user hint -->
    <BContainer v-if="settings.role === 'pending'" class="mt-5">
      <h1 class="visually-hidden">Rezept</h1>
      <div class="alert alert-info text-center">
        <i class="bi bi-hourglass-split"></i>
        Dein Account wartet auf Freigabe.
      </div>
    </BContainer>

    <!-- Unbekanntes Rezept (R-09) -->
    <div v-else-if="missing" class="recipe-missing" role="status">
      <i
        class="bi"
        :class="lookup === 'not-found' ? 'bi-question-circle' : 'bi-wifi-off'"
        aria-hidden="true"
      ></i>
      <template v-if="lookup === 'not-found'">
        <h1>Rezept nicht gefunden</h1>
        <p>Es wurde gelöscht, oder der Link ist veraltet.</p>
      </template>
      <template v-else>
        <h1>Rezept nicht verfügbar</h1>
        <p>
          Es ist auf diesem Gerät nicht gespeichert und kann gerade nicht vom
          Server geladen werden. Mit Verbindung erneut öffnen.
        </p>
      </template>
      <button type="button" class="btn btn-primary" @click="router.push('/')">
        Zur Übersicht
      </button>
    </div>

    <!-- Loading state -->
    <div v-else-if="!current_recipe" class="text-center mt-5">
      <h1 class="visually-hidden">Rezept</h1>
      <div class="spinner-border" role="status">
        <span class="visually-hidden">Laden...</span>
      </div>
    </div>

    <template v-else>
      <RecipeDisplay
        ref="display"
        :recipe="current_recipe"
        :image-src="own_picture_src"
        :loading="loadingDetail"
        :local-status="localStatus"
        :local-reason="store.updateReason(current_recipe.recipe_uuid)"
        :local-actionable="mayEdit"
        :nutrition-action="nutrition.action.value"
        @estimate-nutrition="nutrition.estimate"
        @decide-local="void decideLocal()"
      >
        <template #after-steps>
          <!-- Nur für Bearbeiter, die Leseansicht bleibt ruhig (E6) -->
          <LinkedImageHint
            v-if="linkedImageHint"
            class="mt-4"
            :recipe-id="current_recipe.recipe_uuid"
            @adopted="onImageAdopted"
          />
          <SourceImages :recipe-id="current_recipe.recipe_uuid" />
        </template>
        <template #after-content>
          <!-- Share Manager Overlay -->
          <ShareManager
            :show="showShareManager"
            :recipe-id="current_recipe.recipe_uuid"
            :recipe-name="current_recipe.recipe_name"
            @close="showShareManager = false"
          />
          <RecipePdfSheet
            :show="showPdf"
            :recipe="current_recipe"
            :scaling="pdfScaling"
            :image-src="own_picture_src"
            @close="showPdf = false"
          />
        </template>
      </RecipeDisplay>
    </template>
  </div>
</template>

<style scoped>
#recipe {
  padding-top: 0;
}

.recipe-missing {
  max-width: 28rem;
  margin: var(--space-7) auto 0;
  padding: 0 var(--space-4);
  text-align: center;
}

.recipe-missing > i {
  font-size: 2.5rem;
  color: var(--color-text-muted);
}

.recipe-missing h1 {
  margin: var(--space-3) 0 var(--space-2);
  font-size: var(--font-size-xl);
}

.recipe-missing p {
  color: var(--color-text-muted);
}

/* Umschalter „Bildschirm anlassen“ im ⋮-Menü */
.bi-toggle-on,
.bi-toggle-off {
  font-size: 1.5rem;
  line-height: 1;
  color: var(--color-text-muted);
}

.bi-toggle-on {
  color: var(--color-primary);
}
</style>
