<script setup lang="ts">
import { computed } from "vue";
import { useRecipeDelete } from "@/composables/useRecipeDelete";
import { useRecipeStore } from "@/store/recipeStore";
import RecipeGrid from "@/components/recipe/ui/RecipeGrid.vue";

const store = useRecipeStore();

const favoriteRecipes = computed(() => {
  return store.recipes
    .map((recipe, index) => ({ ...recipe, originalIndex: index }))
    .filter((r) => store.favorites.includes(r.recipe_uuid))
    .sort((a, b) => a.recipe_name.localeCompare(b.recipe_name));
});

// Löschen meldet ein Scheitern selbst (Toast)
const { deleteRecipe: handleDeleteRecipe } = useRecipeDelete();
</script>

<template>
  <div id="favorites-view">
    <h1 class="visually-hidden">Favoriten</h1>
    <BContainer fluid>
      <template v-if="favoriteRecipes.length">
        <h2 class="section-label mt-3 mb-2">
          <i class="bi bi-star-fill favorite-icon" aria-hidden="true"></i>
          {{ favoriteRecipes.length }} Favorit{{
            favoriteRecipes.length !== 1 ? "en" : ""
          }}
        </h2>
        <RecipeGrid :recipes="favoriteRecipes" @delete="handleDeleteRecipe" />
      </template>

      <!-- Empty state -->
      <div v-else class="text-center text-muted mt-5">
        <i class="bi bi-star" style="font-size: 3rem; opacity: 0.3"></i>
        <p class="mt-2">Noch keine Favoriten</p>
        <p class="small">
          Tippe auf den Stern bei einem Rezept, um es als Favorit zu speichern.
        </p>
      </div>
    </BContainer>
  </div>
</template>

<style scoped>
/* section-label is global in App.vue */
</style>
