<script setup lang="ts">
import {
  ref,
  computed,
  onMounted,
  onBeforeUnmount,
  nextTick,
  toRef,
  watch,
} from "vue";
import { useViewport } from "@/composables/useViewport";
import { usePortions } from "@/composables/usePortions";
import { useDebounceFn } from "@vueuse/core";
import PortionControl from "@/components/recipe/display/PortionControl.vue";
import IngredientsSection from "@/components/recipe/display/IngredientsSection.vue";
import IngredientFilterToggle from "@/components/recipe/display/IngredientFilterToggle.vue";
import MobileIngredientsBar from "@/components/recipe/display/MobileIngredientsBar.vue";
import StepSection from "@/components/recipe/display/StepSection.vue";
import RecipeHeader from "@/components/recipe/display/RecipeHeader.vue";
import RecipeNotes from "@/components/recipe/display/RecipeNotes.vue";
import RecipeNutrition from "@/components/recipe/display/RecipeNutrition.vue";
import RecipeSource from "@/components/recipe/display/RecipeSource.vue";
import RecipeSkeleton from "@/components/recipe/display/RecipeSkeleton.vue";
import { effectiveSections } from "@/js/recipeSections";
import type { LocalStatus } from "@/js/localStatus";
import type { Recipe } from "@/types/recipe";

const props = withDefaults(
  defineProps<{
    recipe: Recipe;
    /** Bild-URL; leer = Rezept ohne Bild (kompakter Kopf, R-14) */
    imageSrc: string;
    editMode?: boolean;
    /** Kennzeichnung im Kopf (`store.localStatus`), wie an der Karte */
    localStatus?: LocalStatus | null;
    /** Grund einer abgelehnten Änderung (12.6) */
    localReason?: string;
    /** Kennzeichen als Knopf, wenn eine Entscheidung nötig ist (12.6) */
    localActionable?: boolean;
    /** Rezeptname als `h1` der Seite; in der Vorschau des Editors `h2` */
    titleTag?: "h1" | "h2";
    /** Knopf „Neu schätzen“ an veralteten Nährwerten (13.2), `null` = keiner */
    nutritionAction?: { busy: boolean; disabled: boolean } | null;
    /** Nährwerte zeigen; die Vorschau im Editor nicht (`stale` kennt erst der Server) */
    withNutrition?: boolean;
    /**
     * Vollständige Fassung lädt noch (W.87): Kopf aus der Listenzeile, Zutaten
     * und Schritte als Skelett (verzögert) statt leerer Abschnitte
     */
    loading?: boolean;
  }>(),
  {
    editMode: false,
    localStatus: null,
    localReason: "",
    localActionable: false,
    titleTag: "h1",
    nutritionAction: null,
    withNutrition: true,
    loading: false,
  },
);
const emit = defineEmits<{ "estimate-nutrition": []; "decide-local": [] }>();

// Portionen: nur Anzeige, das Rezept bleibt unverändert
const { portions, unit, factor, hasYields, setPortions } = usePortions(
  toRef(props, "recipe"),
);

const { isDesktopOrTablet } = useViewport();

// Kopf (Titel, Infozeile) für beide Layouts
const headerProps = computed(() => ({
  recipe: props.recipe,
  imageSrc: props.imageSrc,
  localStatus: props.localStatus,
  localReason: props.localReason,
  localActionable: props.localActionable,
  portions: hasYields.value ? portions.value : null,
  unit: hasYields.value ? unit.value : null,
}));

// UI state
const onlyCurrentDesktop = ref(false);
const onlyCurrentMobile = ref(true);
const ingredientsExpanded = ref(false);

// Aktiver Abschnitt: Ein markierter Schritt hat Vorrang vor der
// Scroll-Erkennung (R-05).
const scrolledSection = ref<string | null>(null);
const activeStep = ref<number | null>(null);
const activeSection = computed<string | null>(() => {
  if (activeStep.value !== null) {
    const step = props.recipe.steps[activeStep.value];
    if (step) return step.section ?? "";
  }
  return scrolledSection.value;
});

function selectStep(index: number) {
  activeStep.value = activeStep.value === index ? null : index;
}

const hasSeveralIngredientSections = computed(
  () =>
    effectiveSections(props.recipe.sections, props.recipe.ingredients).length >
    1,
);

// Tablet: aktiven Zutatenblock in der Sticky-Spalte sichtbar halten (R-06)
const stickyEl = ref<HTMLElement | null>(null);

function revealActiveIngredients() {
  const container = stickyEl.value;
  const el = container?.querySelector<HTMLElement>(
    ".ingredients-section.active",
  );
  if (!container || !el) return;
  const c = container.getBoundingClientRect();
  const e = el.getBoundingClientRect();
  const pad = 8;
  let delta = 0;
  if (e.top < c.top) {
    delta = e.top - c.top - pad;
  } else if (e.bottom > c.bottom) {
    // so weit, dass das Blockende sichtbar ist, höchstens bis zum Blockanfang
    delta = Math.min(e.bottom - c.bottom + pad, e.top - c.top - pad);
  }
  if (delta === 0) return;
  const reduce = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  container.scrollBy({ top: delta, behavior: reduce ? "auto" : "smooth" });
}

watch(activeSection, () => {
  if (isDesktopOrTablet.value) nextTick(revealActiveIngredients);
});

// Intersection Observer for active section tracking
let observer: IntersectionObserver | null = null;

const updateActiveSection = useDebounceFn(() => {
  const all = document.querySelectorAll("[data-step-section]");
  let maxVis = 0;
  let best: string | null = null;
  all.forEach((el) => {
    const rect = el.getBoundingClientRect();
    const h = window.innerHeight;
    const visTop = Math.max(0, rect.top);
    const visBot = Math.min(h, rect.bottom);
    const vis = Math.max(0, visBot - visTop);
    const centerOffset = Math.abs(rect.top + rect.height / 2 - h / 3);
    const score = vis - centerOffset * 0.5;
    if (score > maxVis && vis > 50) {
      maxVis = score;
      best = (el as HTMLElement).dataset.stepSection || null;
    }
  });
  if (best) scrolledSection.value = best;
}, 100);

// Erneuter Versuch, solange noch keine Abschnitte gerendert sind. Höchstens
// einer zur Zeit und nicht nach dem Abbau: Ohne Schritte gäbe es nie welche,
// die Schleife liefe sonst endlos weiter (W.82)
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let unmounted = false;

function observeStepSections() {
  clearTimeout(retryTimer);
  if (unmounted) return;
  if (observer) observer.disconnect();
  const els = document.querySelectorAll("[data-step-section]");
  if (!els.length) {
    retryTimer = setTimeout(observeStepSections, 100);
    return;
  }
  observer = new IntersectionObserver(() => updateActiveSection(), {
    threshold: [0, 0.25, 0.5, 0.75, 1],
  });
  els.forEach((el) => observer!.observe(el));
}

// Public method for parent to re-trigger observer (e.g. on route change)
function reinitObserver() {
  nextTick(() => observeStepSections());
}

onMounted(() => {
  nextTick(() => observeStepSections());
});

onBeforeUnmount(() => {
  unmounted = true;
  clearTimeout(retryTimer);
  if (observer) observer.disconnect();
});

// Watch recipe changes to re-init observer
watch(
  () => props.recipe.recipe_uuid,
  () => {
    activeStep.value = null;
    scrolledSection.value = null;
    reinitObserver();
  },
);

// Eingestellte Portionen für das PDF (10.1): `null` ohne `yields`
const scaling = computed(() => ({
  portions: hasYields.value ? portions.value : null,
  unit: hasYields.value ? unit.value : null,
  factor: factor.value,
}));

defineExpose({ reinitObserver, scaling });
</script>

<template>
  <!-- Desktop/Tablet: Split-View Layout -->
  <div v-if="isDesktopOrTablet" class="recipe-container split-view">
    <div class="split-layout">
      <!-- Left Column: Sticky Ingredients -->
      <aside class="ingredients-column">
        <div ref="stickyEl" class="sticky-wrapper">
          <div class="card rounded-0">
            <div class="card-header">
              <h2 class="card-title h3 mb-0">Zutaten</h2>

              <PortionControl
                v-if="!editMode && !loading"
                :portions="portions"
                :unit="unit"
                variant="desktop"
                @update:portions="setPortions"
              />

              <IngredientFilterToggle
                v-if="!editMode && hasSeveralIngredientSections"
                class="mt-3"
                :only-current="onlyCurrentDesktop"
                @update:only-current="onlyCurrentDesktop = $event"
              />
            </div>
            <div class="card-body" :aria-busy="loading || undefined">
              <RecipeSkeleton v-if="loading" :lines="6" />
              <IngredientsSection
                v-else
                :sections="recipe.sections"
                :active-section="activeSection"
                :ingredients="recipe.ingredients"
                :only-current="
                  onlyCurrentDesktop && hasSeveralIngredientSections
                "
                :factor="factor"
              />
            </div>
          </div>
        </div>
      </aside>

      <!-- Right Column: Recipe Content -->
      <div class="steps-column">
        <div class="card rounded-0">
          <RecipeHeader
            v-bind="headerProps"
            :title-tag="titleTag"
            @decide="emit('decide-local')"
          />

          <div class="card-body" :aria-busy="loading || undefined">
            <RecipeNutrition
              v-if="withNutrition && !editMode && !loading"
              :recipe="recipe"
              :action="nutritionAction"
              @estimate="emit('estimate-nutrition')"
            />
            <RecipeNotes :notes="recipe.notes" />
            <h2 class="h3">Zubereitung</h2>
            <RecipeSkeleton v-if="loading" :lines="5" status="Rezept lädt …" />
            <StepSection
              v-else
              :sections="recipe.sections"
              :steps="recipe.steps"
              :edit-mode="editMode"
              :active-step="activeStep"
              key-prefix="desktop-"
              @select-step="selectStep"
            />
            <RecipeSource v-if="!loading" :recipe="recipe" />
            <!-- Slot unter der Zubereitung (z. B. Vorlage des Imports) -->
            <slot name="after-steps" />
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Mobile: Bottom Bar Layout -->
  <div v-else class="recipe-container mobile-view">
    <div class="recipe-content">
      <div class="card rounded-0">
        <RecipeHeader
          v-bind="headerProps"
          :title-tag="titleTag"
          @decide="emit('decide-local')"
        />
        <div class="card-body" :aria-busy="loading || undefined">
          <RecipeNutrition
            v-if="withNutrition && !editMode && !loading"
            :recipe="recipe"
            :action="nutritionAction"
            @estimate="emit('estimate-nutrition')"
          />
          <RecipeNotes :notes="recipe.notes" />
          <h2 class="h3">Zubereitung</h2>
          <RecipeSkeleton v-if="loading" :lines="5" status="Rezept lädt …" />
          <StepSection
            v-else
            :sections="recipe.sections"
            :steps="recipe.steps"
            :edit-mode="editMode"
            :active-step="activeStep"
            key-prefix="mobile-"
            @select-step="selectStep"
          />
          <RecipeSource v-if="!loading" :recipe="recipe" />
          <slot name="after-steps" />
        </div>
      </div>
    </div>

    <!-- Mobile Bottom Bar -->
    <MobileIngredientsBar
      :is-expanded="ingredientsExpanded"
      :portions="portions"
      :unit="unit"
      :factor="factor"
      :only-current="onlyCurrentMobile"
      :sections="recipe.sections"
      :active-section="activeSection"
      :ingredients="recipe.ingredients"
      :loading="loading"
      @open="ingredientsExpanded = true"
      @close="ingredientsExpanded = false"
      @update:portions="setPortions"
      @update:only-current="onlyCurrentMobile = $event"
    />
  </div>

  <!-- Slot for extra content (FAB, ShareManager, etc.) -->
  <slot name="after-content" />
</template>

<style scoped>
@import "@/assets/recipe-layout.css";
</style>
