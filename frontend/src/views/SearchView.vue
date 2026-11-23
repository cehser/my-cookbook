<script setup lang="ts">
import { ref, computed, onMounted, nextTick } from "vue";
import { useRecipeDelete } from "@/composables/useRecipeDelete";
import { useRecipeStore } from "@/store/recipeStore";
import RecipeGrid from "@/components/recipe/ui/RecipeGrid.vue";
import { collectTags } from "@/js/tags";

const store = useRecipeStore();

const searchInput = ref<HTMLInputElement | null>(null);
const filter = ref("");
const selectedTags = ref<string[]>([]);
const selectedAuthor = ref<string | null>(null);
const selectedDifficulty = ref<string | null>(null);

const allTags = computed(() => collectTags(store.recipes));

const allAuthors = computed(() => {
  const authors = new Set<string>();
  store.recipes.forEach((recipe) => {
    if (recipe.author) {
      authors.add(recipe.author);
    }
  });
  return Array.from(authors).sort();
});

const hasActiveFilters = computed(() => {
  return (
    filter.value ||
    selectedTags.value.length > 0 ||
    selectedAuthor.value ||
    selectedDifficulty.value
  );
});

const filteredRecipes = computed(() => {
  const recipesWithIndex = store.recipes.map((recipe, index) => ({
    ...recipe,
    originalIndex: index,
  }));

  const q = filter.value.toLowerCase();

  return recipesWithIndex.filter((recipe) => {
    const matchesText =
      !q ||
      recipe.recipe_name.toLowerCase().includes(q) ||
      recipe.ingredients?.some((ing) => ing.name.toLowerCase().includes(q)) ||
      recipe.steps?.some((s) => s.step.toLowerCase().includes(q));

    const matchesTags =
      selectedTags.value.length === 0 ||
      (recipe.tags &&
        selectedTags.value.some((tag) => recipe.tags!.includes(tag)));

    const matchesAuthor =
      !selectedAuthor.value || recipe.author === selectedAuthor.value;

    const matchesDifficulty =
      !selectedDifficulty.value ||
      recipe.difficulty === selectedDifficulty.value;

    return matchesText && matchesTags && matchesAuthor && matchesDifficulty;
  });
});

// Methods
function toggleTag(tag: string) {
  const index = selectedTags.value.indexOf(tag);
  if (index > -1) {
    selectedTags.value.splice(index, 1);
  } else {
    selectedTags.value.push(tag);
  }
}

function clearAllFilters() {
  filter.value = "";
  selectedTags.value = [];
  selectedAuthor.value = null;
  selectedDifficulty.value = null;
}

// Löschen meldet ein Scheitern selbst (Toast)
const { deleteRecipe: handleDeleteRecipe } = useRecipeDelete();

// Auto-focus search on mount
onMounted(() => {
  nextTick(() => {
    searchInput.value?.focus();
  });
});
</script>

<template>
  <div id="search-view">
    <h1 class="visually-hidden">Suche</h1>
    <BContainer fluid>
      <!-- Search input -->
      <div class="search-bar mt-3 mb-2">
        <div class="position-relative">
          <i class="bi bi-search search-icon"></i>
          <input
            ref="searchInput"
            v-model="filter"
            type="text"
            aria-label="Rezepte suchen"
            class="form-control form-control-lg search-input"
            placeholder="Rezepte, Zutaten, Schritte..."
          />
          <button
            v-if="filter"
            class="btn-clear"
            @click="filter = ''"
            title="Suche leeren"
          >
            <i class="bi bi-x-lg"></i>
          </button>
        </div>
      </div>

      <!-- Filters -->
      <div class="d-flex flex-wrap gap-2 align-items-center mb-2">
        <!-- Author -->
        <BFormSelect
          v-model="selectedAuthor"
          size="sm"
          style="width: auto; max-width: 150px"
        >
          <option :value="null">Alle Autoren</option>
          <option v-for="author in allAuthors" :key="author" :value="author">
            {{ author }}
          </option>
        </BFormSelect>

        <!-- Difficulty -->
        <BFormSelect
          v-model="selectedDifficulty"
          size="sm"
          style="width: auto; max-width: 140px"
        >
          <option :value="null">Schwierigkeit</option>
          <option value="easy">Einfach</option>
          <option value="medium">Mittel</option>
          <option value="hard">Schwer</option>
        </BFormSelect>

        <!-- Clear -->
        <BButton
          v-if="hasActiveFilters"
          @click="clearAllFilters"
          size="sm"
          variant="outline-secondary"
          title="Alle Filter zurücksetzen"
        >
          <i class="bi bi-x-circle"></i>
        </BButton>
      </div>

      <!-- Tags -->
      <div v-if="allTags.length" class="mb-3">
        <div class="d-flex flex-wrap gap-1" role="group" aria-label="Tags">
          <button
            v-for="tag in allTags"
            :key="tag"
            type="button"
            class="badge tag-chip"
            :class="
              selectedTags.includes(tag)
                ? 'bg-primary text-white'
                : 'bg-light text-dark border'
            "
            :aria-pressed="selectedTags.includes(tag)"
            @click="toggleTag(tag)"
          >
            {{ tag }}
          </button>
        </div>
      </div>

      <!-- Results -->
      <template v-if="hasActiveFilters">
        <h2 class="section-label mb-2">
          {{ filteredRecipes.length }} Ergebnis{{
            filteredRecipes.length !== 1 ? "se" : ""
          }}
        </h2>
        <RecipeGrid
          :recipes="filteredRecipes"
          :highlight="filter"
          @delete="handleDeleteRecipe"
        />
      </template>

      <!-- Empty state -->
      <div v-else class="text-center text-muted mt-5">
        <i class="bi bi-search" style="font-size: 3rem; opacity: 0.3"></i>
        <p class="mt-2">
          Suche nach Rezepten, Zutaten oder Zubereitungsschritten
        </p>
      </div>
    </BContainer>
  </div>
</template>

<style scoped>
.search-bar {
  position: relative;
}

.search-icon {
  position: absolute;
  left: 14px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--color-text-muted);
  font-size: 1.1rem;
  z-index: 1;
  pointer-events: none;
}

.search-input {
  padding-left: 42px;
  padding-right: 42px;
  border-radius: var(--radius-md);
  border: 2px solid var(--color-border);
  transition: border-color var(--transition-fast);
}

.search-input:focus {
  border-color: var(--color-primary);
  box-shadow: none;
}

.btn-clear {
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  padding: var(--space-2);
  cursor: pointer;
  font-size: var(--font-size-base);
}

/* Tag-Filter als Knöpfe mit 44 pt Höhe (H-06) */
.tag-chip {
  display: inline-flex;
  align-items: center;
  min-height: var(--action-btn-size);
  font-size: var(--font-size-sm);
  padding: var(--space-1) var(--space-3);
  cursor: pointer;
  transition: all var(--transition-fast);
  font-weight: var(--font-weight-normal);
}

.tag-chip:hover {
  transform: translateY(-1px);
  box-shadow: var(--shadow-xs);
}
</style>
