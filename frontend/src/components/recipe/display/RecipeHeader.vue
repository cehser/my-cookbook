<script setup lang="ts">
import { computed, ref, watch } from "vue";
import LocalStatusBadge from "@/components/recipe/ui/LocalStatusBadge.vue";
import RecipeInfoLine from "./RecipeInfoLine.vue";
import type { LocalStatus } from "@/js/localStatus";
import type { Recipe } from "@/types/recipe";

/**
 * Kopf der Rezeptansicht: Titel, Untertitel, Tags und Infozeile.
 * Mit Bild liegt der Titel über dem Bild; ohne Bild (`imageSrc` leer) ein
 * kompakter Titelblock ohne Bildfläche (R-14, U.17).
 *
 * Die Bildfläche steht ab dem ersten Bild in fester Höhe (W.94): Rahmen mit
 * `aspect-ratio` (Vorgabe 4:3, PO 2026-11-27), bis zum `load` eine ruhige
 * Fläche aus Tokens, das Bild füllt den Rahmen per `object-fit: cover`.
 */
const props = withDefaults(
  defineProps<{
    recipe: Recipe;
    /** Bild-URL; leer = Rezept ohne Bild */
    imageSrc: string;
    /**
     * Seitenverhältnis der Bildfläche als CSS-Wert; Anschluss für das echte
     * Verhältnis aus der DB (W.96)
     */
    imageAspectRatio?: string;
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
  {
    titleTag: "h1",
    localReason: "",
    localActionable: false,
    imageAspectRatio: "4 / 3",
  },
);
const emit = defineEmits<{ decide: [] }>();

// Bild erst nach `load` sichtbar (wie die Karten, W.79); scheitert es, gilt
// der Kopf als „ohne Bild“ (W.94). Neue URL beginnt wieder von vorn.
const imageLoaded = ref(false);
const imageFailed = ref(false);
watch(
  () => props.imageSrc,
  () => {
    imageLoaded.value = false;
    imageFailed.value = false;
  },
);
const withImage = computed(() => !!props.imageSrc && !imageFailed.value);
</script>

<template>
  <div
    id="recipe_title_container"
    class="recipe-header"
    :class="withImage ? 'with-image' : 'without-image'"
  >
    <div
      v-if="withImage"
      class="recipe-image-frame"
      :class="{ loaded: imageLoaded }"
      :style="{ aspectRatio: imageAspectRatio }"
    >
      <img
        id="recipe_img"
        :src="imageSrc"
        alt="Rezeptbild"
        @load="imageLoaded = true"
        @error="imageFailed = true"
      />
    </div>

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

/* Bildfläche (W.94): Höhe steht vor dem Laden fest. Breite wie bisher (ganze
   Spalte), Höhe aus dem Seitenverhältnis, höchstens 60vh wie vorher: Auf
   breiten Fenstern füllte 4:3 sonst den Bildschirm, der Rahmen wird dort
   breiter als 4:3 und das Bild mittig beschnitten. */
.recipe-image-frame {
  position: relative;
  width: 100%;
  max-height: 60vh;
  overflow: hidden;
  background: var(--color-placeholder-bg);
}

#recipe_img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  opacity: 0;
  transition: opacity var(--transition-normal);
}

.recipe-image-frame.loaded #recipe_img {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  #recipe_img {
    transition: none;
  }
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
