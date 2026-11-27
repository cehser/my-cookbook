<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import PortionControl from "./PortionControl.vue";
import IngredientsSection from "./IngredientsSection.vue";
import IngredientFilterToggle from "./IngredientFilterToggle.vue";
import RecipeSkeleton from "./RecipeSkeleton.vue";
import AppSheet from "@/components/common/AppSheet.vue";
import type { Ingredient, Section } from "@/types/recipe";
import { effectiveSections } from "@/js/recipeSections";
import { useToastClearance } from "@/composables/useToastClearance";

const props = defineProps<{
  isExpanded: boolean;
  portions: number;
  unit: string;
  factor: number;
  onlyCurrent: boolean;
  sections: Section[];
  activeSection?: string | null;
  ingredients: Ingredient[];
  /** Vollständige Fassung lädt noch (W.87): Skelett statt leerer Liste */
  loading?: boolean;
}>();

defineEmits<{
  open: [];
  close: [];
  "update:portions": [value: number];
  "update:onlyCurrent": [value: boolean];
}>();

// Toasts liegen über der Leiste, solange sie da ist (W.80)
useToastClearance("bar", true);

// Abschnitte, die Zutaten haben: Filter und Chips nur, wenn es mehrere gibt
const ingredientSections = computed(() =>
  effectiveSections(props.sections, props.ingredients),
);
const hasSeveralSections = computed(() => ingredientSections.value.length > 1);
const filterActive = computed(
  () => props.onlyCurrent && hasSeveralSections.value,
);

const contentEl = ref<HTMLElement | null>(null);

function scrollToSection(name: string, smooth = true) {
  const container = contentEl.value;
  if (!container) return;
  const el = container.querySelector<HTMLElement>(
    `.ingredients-section[data-section="${CSS.escape(name)}"]`,
  );
  if (!el) return;
  container.scrollTo({
    top: el.offsetTop - container.offsetTop,
    behavior: smooth ? "smooth" : "auto",
  });
}

// Beim Öffnen mit „Alle“ und beim Wechsel auf „Alle“ zum aktiven Abschnitt
watch(
  () => props.isExpanded && !filterActive.value,
  (showAll) => {
    if (!showAll || props.activeSection == null) return;
    const name = props.activeSection;
    nextTick(() => scrollToSection(name, false));
  },
);
</script>

<template>
  <!-- Leiste unten: ein einziges Ziel (R-07), öffnet das Sheet -->
  <div class="ingredients-bottom-bar">
    <button
      type="button"
      class="bottom-bar-collapsed"
      aria-haspopup="dialog"
      :aria-expanded="isExpanded"
      @click="$emit('open')"
    >
      <i class="bi bi-list-ul" aria-hidden="true"></i>
      <span class="bar-title">Zutaten</span>
      <span v-if="!loading" class="bar-portions"
        >{{ portions }} {{ unit }}</span
      >
      <i class="bi bi-chevron-up" aria-hidden="true"></i>
    </button>
  </div>

  <AppSheet
    :open="isExpanded"
    title="Zutaten"
    icon="bi-list-ul"
    @update:open="!$event && $emit('close')"
  >
    <PortionControl
      v-if="!loading"
      :portions="portions"
      :unit="unit"
      variant="sheet"
      class="sheet-portions"
      @update:portions="$emit('update:portions', $event)"
    />

    <IngredientFilterToggle
      v-if="hasSeveralSections"
      class="sheet-filter"
      :only-current="onlyCurrent"
      @update:only-current="$emit('update:onlyCurrent', $event)"
    />

    <div
      ref="contentEl"
      class="ingredients-content"
      :aria-busy="loading || undefined"
    >
      <RecipeSkeleton v-if="loading" :lines="6" status="Zutaten laden …" />
      <IngredientsSection
        v-else
        :sections="sections"
        :active-section="activeSection ?? null"
        :ingredients="ingredients"
        :only-current="filterActive"
        :factor="factor"
      />
    </div>

    <!-- Sprung zu Abschnitten -->
    <template v-if="!filterActive && hasSeveralSections" #footer>
      <div class="section-chips">
        <button
          v-for="section in ingredientSections"
          :key="'chip-' + section.section"
          type="button"
          class="section-chip"
          :aria-current="section.section === activeSection ? 'true' : undefined"
          @click="scrollToSection(section.section)"
        >
          {{ section.section || "Ohne Abschnitt" }}
        </button>
      </div>
    </template>
  </AppSheet>
</template>

<style scoped>
/* ============================================
   MOBILE: BOTTOM BAR LAYOUT
   ============================================ */
.ingredients-bottom-bar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: var(--z-mobile-bar);
  background: var(--color-surface-raised);
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  box-shadow: 0 -2px 12px rgba(60, 50, 40, 0.15);
  padding-bottom: env(safe-area-inset-bottom, 0);
}

/* Collapsed State */
.bottom-bar-collapsed {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  /* Toast-Abstand nutzt dieselbe Höhe (App.vue, `toasts-clear-bar`) */
  min-height: var(--mobile-bar-height);
  padding: var(--space-3) var(--space-5);
  cursor: pointer;
  font-weight: var(--font-weight-semibold);
  font-size: var(--font-size-md);
  color: var(--color-primary);
  background: none;
  border: none;
  width: 100%;
  text-align: left;
  touch-action: manipulation;
}

.bottom-bar-collapsed .bar-title {
  flex: 1;
}

.bottom-bar-collapsed .bar-portions {
  color: var(--color-text);
  font-weight: var(--font-weight-medium);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.sheet-portions {
  flex-shrink: 0;
}

.sheet-filter {
  margin-top: var(--space-3);
  flex-shrink: 0;
}

/* Ingredients Content: schrumpft, Kopf und Chips nicht (R-11) */
.ingredients-content {
  position: relative;
  overflow-y: auto;
  flex: 1 1 auto;
  min-height: 0;
  padding: var(--space-3) 0;
  border-top: 1px solid var(--color-border);
  margin-top: var(--space-3);
}

/* Section Quick-Jump Chips */
.section-chips {
  display: flex;
  flex-shrink: 0;
  gap: var(--space-2);
  overflow-x: auto;
  flex-wrap: nowrap;
  scrollbar-width: none;
}

.section-chips::-webkit-scrollbar {
  display: none;
}

.section-chip {
  flex-shrink: 0;
  min-height: var(--action-btn-size);
  padding: 0 var(--space-4);
  white-space: nowrap;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-pill);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: var(--font-size-md);
  touch-action: manipulation;
}

.section-chip[aria-current="true"] {
  border-color: var(--color-primary);
  background: var(--color-primary-subtle);
  color: var(--color-primary);
  font-weight: var(--font-weight-semibold);
}

.section-chip:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
</style>
