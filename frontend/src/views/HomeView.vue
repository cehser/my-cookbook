<script setup lang="ts">
import {
  ref,
  computed,
  onMounted,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  watch,
} from "vue";
import { onBeforeRouteLeave, useRouter } from "vue-router";
import { useRecipeHelper } from "@/composables/useRecipeHelper";
import { useRecentRecipes } from "@/composables/useRecentRecipes";
import { useDraftIndex } from "@/composables/useDraftIndex";
import { useImportPages } from "@/composables/useImportPages";
import { useSessionSub } from "@/composables/useSessionSub";
import { useRecipeDelete } from "@/composables/useRecipeDelete";
import { toastsVisible } from "@/composables/toastStack";
import { useRecipeStore } from "@/store/recipeStore";
import { useUIStore } from "@/store/uiStore";
import RecipeCard from "@/components/recipe/ui/RecipeCard.vue";
import RecipeGrid from "@/components/recipe/ui/RecipeGrid.vue";
import AIRecipeImport from "@/components/features/AIRecipeImport.vue";
import AppSheet from "@/components/common/AppSheet.vue";
import { editUrl } from "@/js/slug";
import { generateUUID } from "@/js/uuid";
import { newRecipeUrl } from "@/composables/useNewRecipe";
import type { Recipe } from "@/types/recipe";

// Name für `KeepAlive` in App.vue (W.79), unabhängig vom Dateinamen
defineOptions({ name: "HomeView" });

const router = useRouter();
const store = useRecipeStore();
const uiStore = useUIStore();

const recipeId = ref("");
const { recipeThumbnailSrc } = useRecipeHelper({ recipeId });
const picture_src = recipeThumbnailSrc;

const { recentUuids } = useRecentRecipes();
const { drafts, refresh: refreshDrafts } = useDraftIndex(useSessionSub());

const sortBy = ref("name-asc");
// Offen/zu im Modulzustand: recognize entscheidet danach über Editor oder Entwurf (W.66)
const { dialogOpen: showAIImport } = useImportPages();
const fabOpen = ref(false);

// Computed
const settings = computed(() => store.settings);
const canEdit = computed(() => store.canEdit);
const recipes = computed(() => store.recipes);

const recentRecipes = computed(() => {
  return recentUuids.value
    .map((uuid) => store.recipes.find((r) => r.recipe_uuid === uuid))
    .filter((r): r is Recipe => !!r);
});

/**
 * Entwürfe des angemeldeten Nutzers: bearbeitete Rezepte aus der Liste und
 * neue, noch nie gespeicherte Rezepte (7.1, Titel bzw. „Neues Rezept“).
 */
const draftRecipes = computed(() =>
  drafts.value.flatMap((d) => {
    const listed = store.recipes.find((r) => r.recipe_uuid === d.uuid);
    if (listed) {
      return [
        {
          uuid: d.uuid,
          name: listed.recipe_name,
          to: editUrl(d.uuid, listed.recipe_name) + "?draft=1",
        },
      ];
    }
    if (!d.isNew) return [];
    const name = d.name || "Neues Rezept";
    return [{ uuid: d.uuid, name, to: newRecipeUrl(d.uuid, d.name) }];
  }),
);

const sortedRecipes = computed(() => {
  const recipesWithIndex = store.recipes.map((recipe, index) => ({
    ...recipe,
    originalIndex: index,
  }));

  const sorted = [...recipesWithIndex];
  const favorites = store.favorites;

  sorted.sort((a, b) => {
    switch (sortBy.value) {
      case "name-asc":
        return a.recipe_name.localeCompare(b.recipe_name);
      case "name-desc":
        return b.recipe_name.localeCompare(a.recipe_name);
      case "date-new":
        return (
          new Date(b.lastUpdated).getTime() - new Date(a.lastUpdated).getTime()
        );
      case "date-old":
        return (
          new Date(a.lastUpdated).getTime() - new Date(b.lastUpdated).getTime()
        );
      case "favorites": {
        const aIsFav = favorites.includes(a.recipe_uuid);
        const bIsFav = favorites.includes(b.recipe_uuid);
        if (aIsFav && !bIsFav) return -1;
        if (!aIsFav && bIsFav) return 1;
        return a.recipe_name.localeCompare(b.recipe_name);
      }
      default:
        return 0;
    }
  });

  return sorted;
});

// Lifecycle
// Die Startseite bleibt beim Wechsel erhalten (`KeepAlive` in App.vue, W.79):
// Betreten heißt `onActivated` (auch nach dem ersten Mount), Verlassen
// `onDeactivated`. `onMounted`/`onBeforeUnmount` decken den Fall ohne
// KeepAlive ab (Specs, Abbau); doppelt aufgerufen schadet beides nicht.
onMounted(() => {
  try {
    uiStore.restoreUIState();
    sortBy.value = uiStore.gallerySortBy || "name-asc";
  } catch (e) {
    console.error("Failed to restore UI state:", e);
  }
  enter();
});
onActivated(enter);
onDeactivated(leave);
onBeforeUnmount(leave);

// Scrollposition vor dem Verlassen (W.88): `onDeactivated` läuft erst nach
// dem Einhängen der neuen Seite. Dann ist die Startseite aus dem Dokument,
// der Browser hat die Position auf die neue Seite gekürzt bzw. das Rezept
// sie auf 0 gesetzt (W.91: ohne Leave-Guard Rückkehr bei 0)
let leftAt: number | null = null;
onBeforeRouteLeave(() => {
  leftAt = window.scrollY;
});

/** Betreten: Entwürfe neu lesen (Editor meldet sie nicht), Scrollposition */
function enter() {
  refreshDrafts();
  // `window.scrollY` gehört dem Dokument, nicht der Komponente: auch mit
  // KeepAlive wiederherstellen. Sofort, ohne Animation (W.81). Ohne
  // Überblendung (W.91) steht die Startseite hier schon im Dokument, die
  // Position gilt vor dem ersten Bild. Ohne gemerkte Position: Bei neuer
  // Navigation hat der Router schon auf 0 gesetzt (`startsAtTop`, W.102),
  // beim Start und bei Zurück/Vor stellt der Browser her.
  const scrollPos = uiStore.galleryScrollPosition || 0;
  if (scrollPos > 0) window.scrollTo({ top: scrollPos, behavior: "instant" });
}

/** Verlassen: Dialog gilt als zu (Ergebnis wird dann Entwurf, W.66) */
function leave() {
  showAIImport.value = false;
  fabOpen.value = false;
  uiStore.setGalleryScrollPosition(leftAt ?? window.scrollY);
  leftAt = null;
}

// Persist sort selection
watch(sortBy, (val) => {
  uiStore.setGallerySortBy(val);
});

// Methods
// Löschen meldet ein Scheitern selbst (Toast)
const { deleteRecipe: handleDeleteRecipe } = useRecipeDelete();

/** Editor im Modus „neu“: angelegt wird erst beim Speichern (7.1, H-03). */
function newRecipe() {
  void router.push(newRecipeUrl(generateUUID()));
}

/** Meldungen und Navigation in den Editor kommen aus `useRecipeImport`. */
function onAIImport() {
  showAIImport.value = false;
}
</script>

<template>
  <div id="home-view" :class="{ 'with-fab': canEdit }">
    <h1 class="visually-hidden">Rezepte</h1>
    <BContainer fluid>
      <!-- KI-Import: Zustand in useImportPages, überdauert das Schließen -->
      <AppSheet
        v-if="canEdit"
        v-model:open="showAIImport"
        title="KI-Import"
        icon="bi-robot"
      >
        <AIRecipeImport @imported="onAIImport" />
      </AppSheet>

      <!-- Pending User Alert -->
      <div
        v-if="settings.role === 'pending'"
        class="alert alert-info mt-4 text-center"
      >
        <i class="bi bi-hourglass-split fs-1 d-block mb-2"></i>
        <h2 class="h5">Dein Account wartet auf Freigabe</h2>
        <p class="mb-0">
          Jemand mit der Rolle „Verwalten“ muss deinen Zugang erst freischalten,
          bevor du Rezepte sehen kannst.
        </p>
      </div>

      <template v-if="settings.role !== 'pending'">
        <!-- Recent Recipes -->
        <section v-if="recentRecipes.length" class="mt-3 mb-3">
          <h2 class="section-label">
            <i class="bi bi-clock-history"></i> Zuletzt geöffnet
          </h2>
          <div class="recent-scroll">
            <div
              v-for="recipe in recentRecipes"
              :key="'recent-' + recipe.recipe_uuid"
              class="recent-card"
            >
              <RecipeCard
                :recipe="recipe"
                :picture_src="picture_src(recipe)"
                :index="
                  store.recipes.findIndex(
                    (r) => r.recipe_uuid === recipe.recipe_uuid,
                  )
                "
                compact
                @delete="handleDeleteRecipe(recipe.recipe_uuid)"
              />
            </div>
          </div>
        </section>

        <!-- Drafts -->
        <section v-if="draftRecipes.length" class="mb-3">
          <h2 class="section-label">
            <i class="bi bi-pencil-square"></i>
            {{ draftRecipes.length }}
            {{ draftRecipes.length === 1 ? "Entwurf" : "Entwürfe" }}
          </h2>
          <div class="draft-scroll">
            <router-link
              v-for="draft in draftRecipes"
              :key="'draft-' + draft.uuid"
              :to="draft.to"
              class="draft-chip"
            >
              <i class="bi bi-pencil"></i>
              {{ draft.name }}
            </router-link>
          </div>
        </section>

        <!-- All Recipes -->
        <section>
          <div
            class="d-flex justify-content-between align-items-center mb-2 mt-2"
          >
            <h2 class="section-label mb-0">
              Alle Rezepte
              <span class="text-muted fw-normal">({{ recipes.length }})</span>
            </h2>
            <BFormSelect v-model="sortBy" size="sm" style="width: auto">
              <option value="name-asc">Name (A-Z)</option>
              <option value="name-desc">Name (Z-A)</option>
              <option value="date-new">Neueste zuerst</option>
              <option value="date-old">Älteste zuerst</option>
              <option value="favorites">Favoriten zuerst</option>
            </BFormSelect>
          </div>

          <RecipeGrid :recipes="sortedRecipes" @delete="handleDeleteRecipe" />
        </section>
      </template>
    </BContainer>

    <!-- FAB -->
    <!-- Weicht sichtbaren Toasts nach oben aus (W.80) -->
    <div
      v-if="canEdit"
      class="fab-container"
      :class="{ 'fab-evade': toastsVisible }"
      @click.stop
    >
      <transition name="fab-items">
        <div v-if="fabOpen" class="fab-menu">
          <button
            class="fab-menu-item"
            @click="
              newRecipe();
              fabOpen = false;
            "
          >
            <i class="bi bi-file-earmark-plus"></i> Neues Rezept
          </button>
          <button
            class="fab-menu-item"
            @click="
              showAIImport = true;
              fabOpen = false;
            "
          >
            <i class="bi bi-robot"></i> KI-Import
          </button>
        </div>
      </transition>
      <button
        class="fab-button"
        :class="{ open: fabOpen }"
        @click="fabOpen = !fabOpen"
        :title="fabOpen ? 'Schließen' : 'Neues Rezept'"
      >
        <i class="bi" :class="fabOpen ? 'bi-x-lg' : 'bi-plus-lg'"></i>
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Horizontal scroll for recent recipes */
.recent-scroll {
  display: flex;
  gap: var(--space-3);
  overflow-x: auto;
  padding-bottom: var(--space-2);
  scroll-snap-type: x mandatory;
  -webkit-overflow-scrolling: touch;
}

.recent-scroll::-webkit-scrollbar {
  height: 4px;
}

.recent-scroll::-webkit-scrollbar-thumb {
  background: var(--color-border);
  border-radius: 2px;
}

.recent-card {
  flex: 0 0 calc(50% - var(--space-3) / 2);
  max-width: 220px;
  scroll-snap-align: start;
}

.recent-card :deep(.card) {
  aspect-ratio: 3 / 2;
  overflow: hidden;
}

@media (min-width: 768px) {
  .recent-card {
    flex: 0 0 220px;
  }
}

/* Horizontal scroll for drafts */
.draft-scroll {
  display: flex;
  gap: var(--space-2);
  overflow-x: auto;
  padding-bottom: var(--space-1);
  -webkit-overflow-scrolling: touch;
}

.draft-scroll::-webkit-scrollbar {
  height: 4px;
}

.draft-scroll::-webkit-scrollbar-thumb {
  background: var(--color-border);
  border-radius: 2px;
}

.draft-chip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--color-warning-bg);
  color: var(--color-warning-text);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-medium);
  white-space: nowrap;
  text-decoration: none;
  transition: background var(--transition-fast);
}

.draft-chip:hover {
  filter: brightness(0.95);
  text-decoration: none;
}

/* Platz unter dem Raster, damit das FAB keine Kartenaktion verdeckt (H-05):
   `.has-bottom-nav` (App.vue) hält schon Bottom Nav samt Safe-Area +
   space-4 frei, dazu FAB + space-4 (W.71) */
.with-fab {
  padding-bottom: calc(var(--fab-size) + var(--space-4));
}

/* FAB über der Bottom Nav samt Safe-Area (W.71) */
.fab-container {
  position: fixed;
  bottom: calc(var(--bottom-nav-total) + var(--space-4));
  right: calc(var(--space-4) + env(safe-area-inset-right, 0px));
  z-index: var(--z-fab);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--space-2);
  transition: transform var(--transition-normal);
}

/* Toast sichtbar (W.80): um den Stapel nach oben, der Container von
   bootstrap-vue-next hat oben und unten `p-3` (1rem); FAB und Toast stehen
   unten auf gleicher Höhe, darüber bleibt space-4 Luft */
.fab-container.fab-evade {
  transform: translateY(
    calc(-1 * max(0px, var(--toast-stack-height, 0px) - 1rem))
  );
}

@media (prefers-reduced-motion: reduce) {
  .fab-container {
    transition: none;
  }
}

.fab-button {
  width: var(--fab-size);
  height: var(--fab-size);
  border-radius: var(--radius-circle);
  border: none;
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-size: var(--font-size-xl);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: var(--shadow-fab);
  cursor: pointer;
  transition:
    transform var(--transition-fast),
    box-shadow var(--transition-fast);
}

.fab-button:hover {
  box-shadow: var(--shadow-fab-hover);
  transform: scale(1.05);
}

.fab-button.open {
  background: var(--color-text-muted);
  transform: rotate(90deg);
}

.fab-menu {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  align-items: flex-end;
}

.fab-menu-item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: none;
  background: var(--color-chrome);
  color: var(--color-chrome-text);
  font-size: var(--font-size-sm);
  white-space: nowrap;
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  transition: background var(--transition-fast);
}

.fab-menu-item:hover {
  background: var(--color-chrome-hover);
}

.fab-items-enter-active,
.fab-items-leave-active {
  transition: all 0.2s ease;
}

.fab-items-enter-from,
.fab-items-leave-to {
  opacity: 0;
  transform: translateY(10px);
}
</style>
