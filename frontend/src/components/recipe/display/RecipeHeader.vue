<script setup lang="ts">
import LocalStatusBadge from "@/components/recipe/ui/LocalStatusBadge.vue";
import RecipeInfoLine from "./RecipeInfoLine.vue";
import type { Recipe } from "@/types/recipe";

/**
 * Kopf der Rezeptansicht: Titel, Untertitel, Tags, Infozeile und ⓘ.
 * Mit Bild liegt der Titel über dem Bild; ohne Bild (`imageSrc` leer) ein
 * kompakter Titelblock ohne Bildfläche (R-14, U.17).
 */
withDefaults(
  defineProps<{
    recipe: Recipe;
    /** Bild-URL; leer = Rezept ohne Bild */
    imageSrc: string;
    localStatus: "pending" | "rejected" | null;
    portions: number | null;
    unit: string | null;
    /** Rezeptname als `h1` der Seite (X-09); in der Vorschau `h2` */
    titleTag?: "h1" | "h2";
  }>(),
  { titleTag: "h1" },
);

defineEmits<{ info: [] }>();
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

    <button
      type="button"
      class="metadata-toggle-icon"
      aria-label="Informationen"
      title="Informationen"
      aria-haspopup="dialog"
      @click.prevent.stop="$emit('info')"
    >
      <i class="bi bi-info-circle" aria-hidden="true"></i>
    </button>

    <div class="card-body" id="recipe_title">
      <LocalStatusBadge
        v-if="localStatus"
        class="title-local-badge"
        :status="localStatus"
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
          class="badge bg-light text-dark me-1"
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
  background-color: rgba(230, 230, 230, 0.6);
}

[data-bs-theme="dark"] .with-image #recipe_title {
  background-color: rgba(30, 28, 26, 0.75);
}

/* Ohne Bild: Titelblock im Fluss, Platz rechts für ⓘ */
.without-image #recipe_title {
  padding-right: calc(var(--action-btn-size) + var(--space-5));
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

.metadata-toggle-icon {
  position: absolute;
  top: 1rem;
  right: 1rem;
  z-index: var(--z-actions);
  cursor: pointer;
  width: var(--action-btn-size);
  height: var(--action-btn-size);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: var(--radius-circle);
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(8px);
  transition:
    var(--transition-transform),
    box-shadow var(--transition-fast);
  box-shadow: var(--shadow-sm);
}

/* Ohne Bild: kein Glas-Knopf auf hellem Grund, Farben des Themes */
.without-image .metadata-toggle-icon {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  box-shadow: none;
  backdrop-filter: none;
}

.metadata-toggle-icon i {
  font-size: 1.3rem;
  color: var(--color-text-muted);
}

.metadata-toggle-icon:hover {
  transform: scale(1.1);
  box-shadow: var(--shadow-md);
}

@media (max-width: 767px) {
  .metadata-toggle-icon {
    width: var(--fab-size-small);
    height: var(--fab-size-small);
  }

  .metadata-toggle-icon i {
    font-size: 1.4rem;
  }
}
</style>
