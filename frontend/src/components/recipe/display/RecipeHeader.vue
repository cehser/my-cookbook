<script setup lang="ts">
import LocalStatusBadge from "@/components/recipe/ui/LocalStatusBadge.vue";
import RecipeInfoLine from "./RecipeInfoLine.vue";
import type { LocalStatus } from "@/js/localStatus";
import type { Recipe } from "@/types/recipe";

/**
 * Kopf der Rezeptansicht: Titel, Untertitel, Tags und Infozeile.
 * Mit Bild liegt der Titel über dem Bild; ohne Bild (`imageSrc` leer) ein
 * kompakter Titelblock ohne Bildfläche (R-14, U.17).
 */
withDefaults(
  defineProps<{
    recipe: Recipe;
    /** Bild-URL; leer = Rezept ohne Bild */
    imageSrc: string;
    localStatus: LocalStatus | null;
    /** Grund einer abgelehnten Änderung (12.6) */
    localReason?: string;
    /** Kennzeichen als Knopf (Entscheidung, 12.6) */
    localActionable?: boolean;
    portions: number | null;
    unit: string | null;
    /** Rezeptname als `h1` der Seite (X-09); in der Vorschau `h2` */
    titleTag?: "h1" | "h2";
  }>(),
  { titleTag: "h1", localReason: "", localActionable: false },
);
const emit = defineEmits<{ decide: [] }>();
</script>

<template>
  <div
    id="recipe_title_container"
    class="recipe-header"
    :class="imageSrc ? 'with-image' : 'without-image'"
  >
    <img
      v-if="imageSrc"
      class="card-img-top rounded-0"
      id="recipe_img"
      :src="imageSrc"
      alt="Rezeptbild"
    />

    <div class="card-body" id="recipe_title">
      <LocalStatusBadge
        v-if="localStatus"
        class="title-local-badge"
        :status="localStatus"
        :reason="localReason"
        :actionable="localActionable"
        @decide="emit('decide')"
      />
      <component :is="titleTag" class="card-title h2">{{
        recipe.recipe_name
      }}</component>
      <p v-if="recipe.subtitle" class="card-text">{{ recipe.subtitle }}</p>
      <RecipeInfoLine :recipe="recipe" :portions="portions" :unit="unit" />
      <div v-if="recipe.tags && recipe.tags.length" class="mt-2">
        <span
          v-for="(tag, idx) in recipe.tags"
          :key="idx"
          class="badge tag-badge me-1"
          >{{ tag }}</span
        >
      </div>
    </div>
  </div>
</template>

<style scoped>
.recipe-header {
  position: relative;
}

#recipe_img {
  max-height: 60vh;
  object-fit: cover;
  object-position: center;
  width: 100%;
  margin: auto;
}

/* Mit Bild: Titel halbtransparent über dem unteren Bildrand */
.with-image #recipe_title {
  width: 100%;
  position: absolute;
  bottom: 0;
  background-color: var(--color-image-scrim);
}

/* Ohne Bild: Titelblock im Fluss */
.without-image #recipe_title {
  border-bottom: 1px solid var(--color-divider);
}

.without-image .card-title {
  margin-bottom: var(--space-1);
}

.without-image .card-text {
  margin-bottom: 0;
}

.title-local-badge {
  margin-bottom: var(--space-1);
}
</style>
