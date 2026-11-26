<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRecipeStore } from "@/store/recipeStore";
import { useDraftIndex } from "@/composables/useDraftIndex";
import { useSessionSub } from "@/composables/useSessionSub";
import { useRouter } from "vue-router";
import type { Recipe } from "@/types/recipe";
import LocalStatusBadge from "@/components/recipe/ui/LocalStatusBadge.vue";
import AppMenu from "@/components/common/AppMenu.vue";
import TagPicker from "@/components/common/TagPicker.vue";
import { recipeUrl, editUrl } from "@/js/slug";
import { canFavorite } from "@/auth/role";
import { useToast } from "@/composables/useToast";
import { saveFailedMessage, saveFailedVariant } from "@/js/appendFeedback";
import { ConflictError } from "@/api/client";
import { formatRecipeTime } from "@/js/formatRecipeTime";
import { needsDecision } from "@/js/localStatus";
import { useLocalChange } from "@/composables/useLocalChange";

/**
 * Rezeptkarte (H-05, H-06): Der Link umfasst nur Bild und Titel; Stern und
 * ⋮-Menü (`AppMenu`) liegen als Knöpfe daneben. Tags ändert das Menü über
 * den `TagPicker`, jede Änderung geht sofort per `setRecipeTags` raus.
 */
const props = defineProps<{
  recipe: Recipe;
  picture_src: string;
  index: number;
  highlight?: string;
  compact?: boolean;
}>();

const emit = defineEmits<{
  delete: [];
}>();

const store = useRecipeStore();
const { hasDraft } = useDraftIndex(useSessionSub());
const router = useRouter();
const { toast } = useToast();

// Stern ab Rolle `readonly`; Bearbeiten-Elemente nur mit Bearbeitungsrecht
const showStar = computed(
  () => !props.compact && canFavorite(store.settings.role),
);
const showMenu = computed(() => store.canEdit && !props.compact);
const mayDelete = computed(() => store.canDelete(props.recipe));

const isFavorite = computed(() => {
  return store.favorites.includes(props.recipe.recipe_uuid);
});

// Safe search highlighting without v-html (XSS protection)
const highlightedNameParts = computed(() => {
  if (!props.highlight || !props.recipe.recipe_name) {
    return [{ text: props.recipe.recipe_name, highlight: false }];
  }

  const parts: Array<{ text: string; highlight: boolean }> = [];
  const regex = new RegExp(`(${props.highlight})`, "gi");
  let lastIndex = 0;
  let match;

  const text = props.recipe.recipe_name;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({
        text: text.substring(lastIndex, match.index),
        highlight: false,
      });
    }
    parts.push({ text: match[0], highlight: true });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push({ text: text.substring(lastIndex), highlight: false });
  }

  return parts.length > 0 ? parts : [{ text: text, highlight: false }];
});

// Bild erst nach `load` sichtbar, bis dahin die Fläche aus Tokens (W.79)
const imageLoaded = ref(false);
watch(
  () => props.picture_src,
  () => (imageLoaded.value = false),
);

const recipeLink = computed(() =>
  recipeUrl(props.recipe.recipe_uuid, props.recipe.recipe_name),
);

const isDraft = computed(() => hasDraft(props.recipe.recipe_uuid));

// Minuten (U.20), Anzeige über formatRecipeTime („1 Std. 30 Min.“)
const displayTime = computed(() =>
  formatRecipeTime(
    props.recipe.total_time ?? props.recipe.cook_time ?? props.recipe.prep_time,
  ),
);

const toggleFavorite = () => {
  if (isFavorite.value) {
    store.removeFavorite(props.recipe.recipe_uuid);
  } else {
    store.addFavorite(props.recipe.recipe_uuid);
  }
};

const editRecipe = () => {
  router.push(editUrl(props.recipe.recipe_uuid, props.recipe.recipe_name));
};

// Ohne Rückfrage: Der Aufrufer löscht mit Rückgängig (useRecipeDelete)
const deleteRecipe = () => emit("delete");

// --- Tags ---------------------------------------------------------------
// Sofort anzeigen, erst nach der letzten Antwort gilt wieder die Liste
// (Erfolg: neuer Stand, Fehler: alter Stand). Änderungen während eines
// laufenden PUT werden gesammelt und danach als ein PUT nachgeschickt, damit
// sich Anfragen nicht überholen.
const shownTags = ref<string[] | null>(null);
const tags = computed(() => shownTags.value ?? props.recipe.tags ?? []);
let saving = false;
let queued: string[] | null = null;

async function saveTags(next: string[]) {
  shownTags.value = next;
  if (saving) {
    queued = next;
    return;
  }
  saving = true;
  let target: string[] | null = next;
  try {
    while (target) {
      queued = null;
      let result;
      try {
        result = await store.setRecipeTags(props.recipe.recipe_uuid, target);
      } catch (e) {
        // Unerwarteter Fehler (nicht als `failed` gemeldet): wie gescheitert
        result = { status: "failed" as const, error: e };
      }
      if (result.status === "failed") {
        toast(saveFailedMessage(result.error), saveFailedVariant(result.error));
      }
      // Inzwischen geändert (12.4): Die Karte zeigt den Stand des Servers,
      // eine gesammelte Änderung beruhte auf dem alten und entfällt
      target =
        result.status === "failed" && result.error instanceof ConflictError
          ? null
          : queued;
    }
  } finally {
    // Nie hängen bleiben: nächste Änderung startet wieder einen PUT
    saving = false;
    queued = null;
    shownTags.value = null;
  }
}

const selectedTags = computed({
  get: () => tags.value,
  set: (next: string[]) => void saveTags(next),
});

// Sheet erst beim ersten Öffnen mounten (nicht je Karte vorab)
const pickerOpen = ref(false);
const pickerUsed = ref(false);
function openTags() {
  pickerUsed.value = true;
  pickerOpen.value = true;
}

const localStatus = computed(() => store.localStatus(props.recipe.recipe_uuid));
const localReason = computed(() =>
  localStatus.value === "updateRejected"
    ? store.updateReason(props.recipe.recipe_uuid)
    : "",
);
// Konflikt, gelöscht, abgelehnt: Kennzeichen öffnet das Sheet (Bearbeiter)
const decidable = computed(
  () => store.canEdit && needsDecision(localStatus.value),
);
const { decide } = useLocalChange();
const menu = ref<InstanceType<typeof AppMenu> | null>(null);
</script>

<template>
  <div class="card recipe_card_container" :class="{ 'no-image': !picture_src }">
    <router-link :to="recipeLink" class="recipe-card-link">
      <img
        v-if="picture_src"
        :src="picture_src"
        alt=""
        :class="{ loaded: imageLoaded }"
        @load="imageLoaded = true"
      />
      <!-- Ohne Bild: gedämpfter Platzhalter aus Tokens (H-07) -->
      <div v-else class="card-img-placeholder" aria-hidden="true">
        <i class="bi bi-image"></i>
      </div>

      <div class="card-bottom" :class="{ 'card-body-compact': compact }">
        <LocalStatusBadge
          v-if="localStatus && !decidable"
          class="card-local-badge"
          :status="localStatus"
          :reason="localReason"
          short
        />
        <!-- Nur Anzeige; geändert wird über das Menü -->
        <div v-if="!compact && tags.length" class="recipe-tags-floating">
          <span v-for="tag in tags" :key="tag" class="badge tag-badge">{{
            tag
          }}</span>
        </div>
        <div class="recipe_title">
          <h3
            class="card-title d-flex flex-row justify-content-between align-items-center"
          >
            <span class="card-title-text">
              <template v-for="(part, idx) in highlightedNameParts" :key="idx">
                <mark v-if="part.highlight" class="search-highlight">{{
                  part.text
                }}</mark>
                <span v-else>{{ part.text }}</span>
              </template>
            </span>
            <i
              v-if="isDraft && !compact"
              class="bi bi-pencil draft-icon"
              title="Entwurf"
              aria-label="Entwurf"
            ></i>
          </h3>
          <template v-if="!compact">
            <p class="card-text recipe-subtitle">
              {{ recipe.subtitle || "\u00A0" }}
            </p>
            <div v-if="displayTime" class="recipe-badges mt-1 mb-1">
              <span class="badge info-badge me-1">
                <i class="bi bi-clock" aria-hidden="true"></i>
                {{ displayTime }}
              </span>
            </div>
          </template>
        </div>
      </div>
    </router-link>

    <!-- Kennzeichen mit Entscheidung (12.6): Knopf, deshalb außerhalb des
         Links (kein Knopf im Link), oben unter dem Stern -->
    <div v-if="localStatus && decidable" class="card-decide">
      <LocalStatusBadge
        class="card-local-badge"
        :status="localStatus"
        :reason="localReason"
        short
        actionable
        @decide="void decide(recipe.recipe_uuid)"
      />
    </div>

    <!-- Stern und Menü außerhalb des Links (H-06) -->
    <button
      v-if="showStar"
      type="button"
      class="favorite-star"
      :aria-label="
        isFavorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'
      "
      :title="
        isFavorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'
      "
      @click="toggleFavorite"
    >
      <i
        class="bi"
        :class="
          isFavorite
            ? [
                'bi-star-fill',
                'favorite-icon',
                { 'favorite-on-dark': picture_src },
              ]
            : 'bi-star'
        "
        aria-hidden="true"
      ></i>
    </button>

    <AppMenu
      v-if="showMenu"
      ref="menu"
      class="card-menu"
      :class="{ 'is-open': menu?.open }"
      :label="`Aktionen für ${recipe.recipe_name}`"
      toggle-class="card-menu-toggle"
    >
      <button type="button" role="menuitem" @click="openTags">
        <i class="bi bi-tags" aria-hidden="true"></i> Tags
      </button>
      <button type="button" role="menuitem" @click="editRecipe">
        <i class="bi bi-pencil" aria-hidden="true"></i> Bearbeiten
      </button>
      <template v-if="mayDelete">
        <hr role="separator" />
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

    <TagPicker
      v-if="showMenu && pickerUsed"
      v-model:open="pickerOpen"
      v-model:selected="selectedTags"
    />
  </div>
</template>

<style scoped>
/* Fläche hinter dem Bild, bis es geladen ist (W.79): kein „Loch“ */
.recipe-card-link {
  text-decoration: none;
  color: inherit;
  display: block;
  position: absolute;
  inset: 0;
  border-radius: var(--radius-sm);
  background: var(--color-placeholder-bg);
}

.recipe_card_container img {
  position: absolute;
  border-radius: var(--radius-sm);
  object-fit: cover;
  object-position: center;
  width: 100%;
  height: 100%;
  margin: auto;
  opacity: 0;
  transition: opacity var(--transition-normal);
}

.recipe_card_container img.loaded {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .recipe_card_container img {
    transition: none;
  }
}

/* Platzhalter ohne Bild (H-07): Fläche und Symbol aus Tokens */
.card-img-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  background: var(--color-placeholder-bg);
  color: var(--color-placeholder-icon);
  font-size: 2.5rem;
}

/* Card bottom area: tags float on image, title has overlay */
.card-bottom {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.recipe-tags-floating {
  padding: var(--space-1) var(--space-2);
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
}

/* Nur auf diesem Gerät bzw. abgelehnt (LocalStatusBadge) */
.card-local-badge {
  margin: 0 var(--space-2) var(--space-1);
}

/* Kennzeichen als Knopf (Konflikt, gelöscht, abgelehnt; 12.6): unter dem
   Stern, über dem Bild; schmale Karten kürzen den Text (title zeigt ihn) */
.card-decide {
  position: absolute;
  top: calc(var(--space-1) + var(--action-btn-size));
  left: 0;
  right: 0;
  z-index: var(--z-actions);
  pointer-events: none;
}

.card-decide .card-local-badge {
  pointer-events: auto;
  max-width: calc(100% - 2 * var(--space-2));
}

.recipe_title {
  width: 100%;
  background-color: var(--color-image-scrim);
  padding: var(--space-1) var(--space-2);
}

.card-title {
  font-size: var(--font-size-base);
  margin-bottom: 0;
  line-height: var(--line-height-tight);
}

.card-text {
  font-size: var(--font-size-sm);
}

.recipe-badges {
  font-size: var(--font-size-xs);
}

/* Hide subtitle, badges and tags on mobile (2-col) */
@media (max-width: 575px) {
  .recipe-subtitle,
  .recipe-badges,
  .recipe-tags-floating {
    display: none !important;
  }
}

/* Stern links oben, ⋮ rechts oben: 44 × 44 (H-06) */
.favorite-star,
.card-menu :deep(.card-menu-toggle) {
  width: var(--action-btn-size);
  height: var(--action-btn-size);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: var(--radius-circle);
  background: transparent;
  color: var(--color-text-on-image);
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.85));
  cursor: pointer;
  transition: background-color var(--transition-fast);
}

.favorite-star {
  position: absolute;
  top: var(--space-1);
  left: var(--space-1);
  z-index: var(--z-actions);
  font-size: var(--font-size-xl);
}

/* Spezifischer als `.app-menu { position: relative }` in AppMenu */
.recipe_card_container > .card-menu {
  position: absolute;
  top: var(--space-1);
  right: var(--space-1);
  z-index: var(--z-actions);
}

/* Offenes Menü über allen Karten, dem FAB und der Bottom Nav (H-05); die
   Fläche des Menüs deckt beide ab und fängt Tipps daneben ab. Unter den
   Sheets (ab 1050). */
.recipe_card_container > .card-menu.is-open {
  z-index: calc(var(--z-bottom-nav) + 1);
}

.card-menu :deep(.card-menu-toggle) {
  font-size: 1.2rem;
}

.favorite-star:hover,
.card-menu :deep(.card-menu-toggle:hover),
.card-menu :deep(.card-menu-toggle[aria-expanded="true"]) {
  background: var(--color-image-hover);
}

/* Ohne Bild: Symbole auf dem hellen bzw. dunklen Platzhalter in Textfarbe
   statt Weiß mit Schatten (Weiß auf dem Platzhalter hell: 1,27:1) */
.no-image .favorite-star,
.no-image .card-menu :deep(.card-menu-toggle) {
  color: var(--color-text);
  filter: none;
}

.no-image .favorite-star:hover,
.no-image .card-menu :deep(.card-menu-toggle:hover),
.no-image .card-menu :deep(.card-menu-toggle[aria-expanded="true"]) {
  background: var(--color-neutral-hover);
}

.recipe_title p {
  -webkit-line-clamp: 1;
  line-clamp: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-box-orient: vertical;
}

.card-title-text {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  line-height: 1.3;
  min-width: 0;
}

.draft-icon {
  flex-shrink: 0;
  font-size: var(--font-size-sm);
  color: var(--color-warning-text);
  margin-left: var(--space-1);
}

/* Search highlighting without v-html (XSS-safe) */
.search-highlight {
  padding: 0 !important;
  background-color: var(--color-highlight);
  border-radius: 2px;
}
</style>
