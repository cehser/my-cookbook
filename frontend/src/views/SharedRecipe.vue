<script setup lang="ts">
import { computed, ref, onMounted } from "vue";
import RecipeDisplay from "@/components/recipe/display/RecipeDisplay.vue";
import RecipePdfSheet from "@/components/recipe/ui/RecipePdfSheet.vue";
import type { Recipe } from "@/types/recipe";
import { formatDate } from "@/js/formatDate";
import { normalizeRecipeTimes } from "@/js/recipeTime";
import { useWakeLock } from "@/composables/useWakeLock";

const props = defineProps<{ token: string }>();

const loading = ref(true);
const error = ref<string | null>(null);
const current_recipe = ref<Recipe | null>(null);
const sharedBy = ref("");
const sharedAt = ref("");
const imageSrc = ref<string | null>(null);

// PDF (U.23): dasselbe Sheet wie die Rezeptansicht, ohne Store und Sitzung.
// Portionen aus der Ansicht (`usePortions` in `RecipeDisplay`), das Bild
// über die öffentliche Bild-URL (gleiche Origin, ohne Anmeldung).
const showPdf = ref(false);
const display = ref<InstanceType<typeof RecipeDisplay> | null>(null);
const pdfScaling = computed(
  () => display.value?.scaling ?? { portions: null, unit: null, factor: 1 },
);

// Geteilte Rezepte: Bildschirm immer an, ohne Schalter (U.16, C1).
// Ohne API passiert nichts, ohne Hinweis (kein Menü).
const loaded = computed(
  () => !loading.value && !error.value && current_recipe.value !== null,
);
useWakeLock(loaded);

onMounted(async () => {
  try {
    const response = await fetch(
      `/api/v1/shared/${encodeURIComponent(props.token)}`,
    );
    if (!response.ok) {
      if (response.status === 404) {
        error.value = "Dieser Link ist ungültig oder abgelaufen.";
      } else if (response.status === 410) {
        error.value = "Dieser Link ist abgelaufen.";
      } else {
        error.value = "Fehler beim Laden des Rezepts.";
      }
      return;
    }
    const json = await response.json();
    const data = json.data || {};
    current_recipe.value = normalizeRecipeTimes({
      recipe_uuid: "",
      recipe_name: json.recipe_name,
      subtitle: data.subtitle,
      author: data.author,
      source_url: data.source_url,
      source_book: data.source_book,
      prep_time: data.prep_time,
      cook_time: data.cook_time,
      bake_time: data.bake_time,
      total_time: data.total_time,
      servings: data.servings,
      difficulty: data.difficulty,
      notes: data.notes,
      yields: data.yields || [],
      ingredients: data.ingredients || [],
      steps: data.steps || [],
      sections: data.sections || [{ section: "" }],
      recalc_exp: data.recalc_exp,
      tags: json.tags || [],
      imageurl: null,
      lastUpdated: json.shared_at,
      first_image_id: json.first_image_id,
    });
    if (json.first_image_id) {
      imageSrc.value = `/api/v1/images/${json.first_image_id}`;
    }
    sharedBy.value = json.shared_by;
    sharedAt.value = formatDate(json.shared_at);
  } catch {
    error.value = "Netzwerkfehler — bitte versuche es später erneut.";
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div id="recipe" :class="{ 'shared-mode': true }">
    <!-- Minimale Navbar -->
    <nav class="shared-navbar sticky-top">
      <div class="container-fluid">
        <span class="navbar-brand">Kochbuch</span>
        <div class="shared-navbar-end">
          <span class="badge info-badge"
            ><i class="bi bi-share"></i> Geteiltes Rezept</span
          >
          <!-- Kopfzeile statt Fußzeile: ohne Scrollen erreichbar, an der
               Stelle des ⋮ der Rezeptansicht -->
          <button
            v-if="loaded"
            type="button"
            class="shared-pdf-btn"
            aria-label="Als PDF teilen"
            title="Als PDF teilen"
            @click="showPdf = true"
          >
            <i class="bi bi-file-earmark-pdf" aria-hidden="true"></i>
            <span>PDF</span>
          </button>
        </div>
      </div>
    </nav>

    <!-- Loading -->
    <h1 v-if="loading || error || !current_recipe" class="visually-hidden">
      Geteiltes Rezept
    </h1>
    <div v-if="loading" class="text-center mt-5">
      <div class="spinner-border" role="status">
        <span class="visually-hidden">Laden...</span>
      </div>
    </div>

    <!-- Error -->
    <div v-else-if="error" class="container mt-5">
      <div class="alert alert-warning text-center">
        <i class="bi bi-exclamation-triangle me-2"></i>{{ error }}
      </div>
    </div>

    <template v-else-if="current_recipe">
      <RecipeDisplay
        ref="display"
        :recipe="current_recipe"
        :image-src="imageSrc || ''"
      />
      <RecipePdfSheet
        :show="showPdf"
        :recipe="current_recipe"
        :scaling="pdfScaling"
        :image-src="imageSrc || ''"
        @close="showPdf = false"
      />
    </template>

    <!-- Footer -->
    <div v-if="!loading && !error && current_recipe" class="container">
      <hr />
      <p class="text-muted small pb-3">
        Geteilt von <strong>{{ sharedBy }}</strong> am {{ sharedAt }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.shared-navbar {
  display: flex;
  align-items: center;
  height: var(--view-header-height);
  padding: 0 var(--space-3);
  background: var(--color-chrome);
  color: var(--color-chrome-text);
}

.shared-navbar .container-fluid {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.shared-navbar-end {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.shared-pdf-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-width: var(--action-btn-size);
  min-height: var(--action-btn-size);
  padding: 0 var(--space-2);
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--color-chrome-text);
  font-size: var(--font-size-md);
  white-space: nowrap;
  cursor: pointer;
  transition: background var(--transition-fast);
}

.shared-pdf-btn:hover {
  background: var(--color-chrome-hover);
}

.shared-navbar .navbar-brand {
  font-weight: var(--font-weight-semibold);
  font-size: var(--font-size-lg);
  color: var(--color-chrome-text);
}
</style>
