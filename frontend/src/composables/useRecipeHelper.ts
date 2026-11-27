import {
  ref,
  computed,
  nextTick,
  watch,
  type Ref,
  type ComputedRef,
} from "vue";
import { useRecipeStore } from "@/store/recipeStore";
import { deepCopyJSON } from "@/js/deepCopy";
import { isEqualPlain } from "@/js/isEqualPlain";
import { sameRecipeContent } from "@/js/recipeCompare";
import { imageApi } from "@/api/images";
import type { CompleteEntry } from "@/store/recipeDetails";
import type { Recipe } from "@/types/recipe";

interface RecipeHelperOptions {
  recipeId: Ref<string>;
  /**
   * Darf eine im Hintergrund aufgefrischte Serverfassung die geladene
   * ersetzen (W.87)? Vorgabe ja (Ansicht); der Editor nur ohne Änderungen.
   */
  canReplace?: () => boolean;
  /**
   * Eine aufgefrischte Fassung hat die geladene ersetzt und weicht im Inhalt
   * ab (W.87 Nacharbeit 1: Hinweis „Rezept wurde aktualisiert.“). Nicht bei
   * nur neuer Revision mit gleichem Inhalt.
   */
  onUpdated?: () => void;
}

interface RecipeHelperReturn {
  current_recipe: Ref<Recipe | null>;
  isLoaded: Ref<boolean>;
  /** Nur die Listenzeile verfügbar (Detail weder von der API noch im Cache) */
  loadFailed: Ref<boolean>;
  /**
   * Revision der geladenen Fassung (12.4, Basis des Editors); `null`, solange
   * geladen wird, und wenn unbekannt (Detail-Cache vor 12.3, O17). Liegt
   * neben dem Rezept, nie daran (O16).
   */
  loadedRevision: Ref<string | null>;
  do_recalc: Ref<boolean>;
  selected: ComputedRef<number>;
  recipes_list: ComputedRef<Array<{ value: string; text: string }>>;
  picture_src: ComputedRef<string>;
  /** Bild des Rezepts ohne Platzhalter, leer ohne Bild (Rezeptansicht, R-14) */
  own_picture_src: ComputedRef<string>;
  yields_unit: ComputedRef<string>;
  yields_value: ComputedRef<number>;
  section_names: ComputedRef<string[]>;
  recipeThumbnailSrc: (recipe: Recipe) => string;
  recipePictureSrc: (recipe: Recipe) => string;
  loadRecipe: (recipe: Recipe) => Promise<void>;
  swapElements: <T>(array: T[], index1: number, index2: number) => void;
  calcNewAmounts: (oldYield: number) => void;
  setYieldsUnit: (newUnit: string) => void;
  setYieldsValue: (val: number | null, unit?: string) => void;
}

/**
 * Composable for recipe helper functionality
 * Provides recipe loading, picture handling, and yield calculation
 */
export function useRecipeHelper(
  options: RecipeHelperOptions,
): RecipeHelperReturn {
  const store = useRecipeStore();
  const current_recipe = ref<Recipe | null>(null);
  const isLoaded = ref(false);
  const loadFailed = ref(false);
  const loadedRevision = ref<string | null>(null);
  let loadSeq = 0;
  const do_recalc = ref(true); // enable amounts recalculation

  // Computed properties from Pinia store
  const recipes = computed(() => store.recipes);

  // Cache of API image IDs per recipe UUID (loaded on demand)
  const apiImageCache = ref<Record<string, string | null>>({});

  // Computed: index of current recipe in store (for backwards compat)
  const selected = computed(() => {
    const id = options.recipeId.value;
    if (!id) return -1;
    return recipes.value.findIndex((r) => r.recipe_uuid === id);
  });

  // Initialize recipe on mount
  const initIdx = selected.value;
  if (initIdx >= 0 && recipes.value[initIdx]) {
    loadRecipe(recipes.value[initIdx]);
  }

  // Watch for recipeId changes (e.g. navigation)
  watch(
    () => options.recipeId.value,
    () => {
      const idx = selected.value;
      if (idx >= 0 && recipes.value[idx]) {
        loadRecipe(recipes.value[idx]);
      }
    },
  );

  // Watch for recipes becoming available (e.g. async API load on direct URL)
  watch(recipes, () => {
    if (!current_recipe.value && options.recipeId.value) {
      const idx = selected.value;
      if (idx >= 0 && recipes.value[idx]) {
        loadRecipe(recipes.value[idx]);
      }
    }
  });

  // Computed: List of recipes for dropdown (value = UUID)
  const recipes_list = computed(() => {
    return recipes.value.map((val) => ({
      value: val.recipe_uuid,
      text: val.recipe_name,
    }));
  });

  // Computed: Picture source for current recipe (full resolution)
  const picture_src = computed(() => {
    if (!current_recipe.value) return "";
    return recipePictureSrc(current_recipe.value);
  });

  const own_picture_src = computed(() => {
    if (!current_recipe.value) return "";
    return ownImageSrc(withListedPhoto(current_recipe.value), "full");
  });

  /**
   * Geöffnetes Rezept (Kopie) mit der Bild-ID der Listenzeile: Der Upload
   * eines vorgemerkten Fotos setzt sie nur dort (`uploadQueuedImages`).
   * Sonst zeigten Ansicht und Editor nach dem Upload das alte Serverfoto
   * (12.8, ersetzt `committedPhoto`).
   */
  function withListedPhoto(recipe: Recipe): Recipe {
    const listed = recipes.value.find(
      (r) => r.recipe_uuid === recipe.recipe_uuid,
    );
    return listed && listed.first_image_id !== recipe.first_image_id
      ? { ...recipe, first_image_id: listed.first_image_id }
      : recipe;
  }

  // Computed: Yields unit (getter only, setter via setYieldsUnit)
  const yields_unit = computed(() => {
    if (
      current_recipe.value?.yields &&
      current_recipe.value.yields.length > 0
    ) {
      return current_recipe.value.yields[0].unit;
    }
    return "Portionen";
  });

  // Computed: Yields value (getter only, setter via setYieldsValue)
  const yields_value = computed(() => {
    if (
      current_recipe.value?.yields &&
      current_recipe.value.yields.length > 0
    ) {
      return current_recipe.value.yields[0].value;
    }
    return 1;
  });

  // Computed: Section names
  const section_names = computed(() => {
    if (!current_recipe.value) return [];
    return current_recipe.value.sections.map((x) => x.section);
  });

  /**
   * Vorschaubild für Karten, leer ohne Bild: Die Karte zeigt dann ihren
   * Platzhalter aus Tokens (H-07) statt `placeholder-image.png`.
   */
  function recipeThumbnailSrc(recipe: Recipe): string {
    return ownImageSrc(recipe, "thumbnail");
  }

  /**
   * Get the full-resolution image URL for a recipe (for detail view).
   */
  function recipePictureSrc(recipe: Recipe): string {
    return recipeImageSrc(recipe, "full");
  }

  function recipeImageSrc(recipe: Recipe, size: "thumbnail" | "full"): string {
    return (
      ownImageSrc(recipe, size) ||
      new URL("/placeholder-image.png", location.toString()).href
    );
  }

  /**
   * Bild-URL des Rezepts, leer ohne Bild. Vorrang (12.8): vorgemerktes Foto
   * (Upload steht aus; vorgemerktes Entfernen → leer) vor Serverfoto vor
   * verlinktem Bild (`imageurl`).
   */
  function ownImageSrc(recipe: Recipe, size: "thumbnail" | "full"): string {
    const queued = store.queuedPhotos[recipe.recipe_uuid];
    if (queued !== undefined) return queued;

    const urlFn =
      size === "thumbnail" ? imageApi.thumbnailUrl : imageApi.imageUrl;

    // 1. Check first_image_id from API list (fastest path)
    if (recipe.first_image_id) {
      return urlFn(recipe.first_image_id);
    }

    // 2. Check API image cache (lazy-loaded)
    const cachedImageId = apiImageCache.value[recipe.recipe_uuid];
    if (cachedImageId) {
      return urlFn(cachedImageId);
    }

    // 3. External URL
    if (recipe.imageurl && recipe.imageurl.localeCompare("") !== 0) {
      return new URL(recipe.imageurl, location.toString()).href;
    }

    return "";
  }

  /**
   * Rezept laden (tiefe Kopie). Eine Listenzeile wird über
   * `store.loadCompleteEntry` vervollständigt (Detail-Cache bei gleicher
   * Revision wie die Liste, sonst API, sonst Detail-Cache, jeweils mit
   * Revision; ohne Listen-Revision Cache samt Auffrischen, W.87);
   * gelingt das nicht, bleibt die Listenzeile mit `listOnly` stehen und
   * `loadFailed` ist gesetzt (Edit sperrt dann das Speichern).
   */
  async function loadRecipe(recipe: Recipe): Promise<void> {
    const seq = ++loadSeq;
    isLoaded.value = false;
    loadFailed.value = false;
    loadedRevision.value = null;

    // Set immediately with safe defaults so the template never sees null
    const safeCopy = deepCopyJSON(recipe);
    safeCopy.ingredients = safeCopy.ingredients || [];
    safeCopy.steps = safeCopy.steps || [];
    safeCopy.sections = safeCopy.sections || [{ section: "" }];
    current_recipe.value = safeCopy;

    const entry = await store.loadCompleteEntry(recipe);
    // Inzwischen ein anderes Rezept geöffnet: dessen Laden gilt
    if (seq !== loadSeq) return;
    const complete = entry?.recipe ?? null;
    loadedRevision.value = entry?.revision ?? null;
    if (!complete) loadFailed.value = true;
    else if (complete !== recipe) current_recipe.value = deepCopyJSON(complete);

    isLoaded.value = true;
    if (entry?.refresh) void applyRefresh(seq, entry.recipe, entry.refresh);
  }

  /**
   * Fassung aus dem Detail-Cache, im Hintergrund von der API aufgefrischt
   * (W.87): Eine neuere Serverfassung ersetzt die geladene samt Revision,
   * solange dasselbe Laden gilt (`loadSeq`) und `canReplace` zustimmt
   * (Editor: nichts geändert). `isLoaded` geht dafür kurz auf `false`, damit
   * der Editor den Stand neu fasst (Schnappschuss, Basis, Verlauf).
   */
  async function applyRefresh(
    seq: number,
    loaded: Recipe,
    refresh: Promise<CompleteEntry | null>,
  ): Promise<void> {
    const fresh = await refresh;
    const allowed = () => seq === loadSeq && (options.canReplace?.() ?? true);
    if (!fresh || !allowed()) return;
    isLoaded.value = false;
    await nextTick();
    if (!allowed()) {
      if (seq === loadSeq) isLoaded.value = true;
      return;
    }
    current_recipe.value = deepCopyJSON(fresh.recipe);
    loadedRevision.value = fresh.revision;
    isLoaded.value = true;
    if (!sameShownContent(loaded, fresh.recipe)) options.onUpdated?.();
  }

  /**
   * Gleicher sichtbarer Inhalt: Nutzlast wie beim Speichern
   * (`sameRecipeContent`), dazu Nährwerte und Foto, die nur der Server setzt.
   */
  function sameShownContent(a: Recipe, b: Recipe): boolean {
    return (
      sameRecipeContent(a, b) &&
      isEqualPlain(a.nutrition ?? null, b.nutrition ?? null) &&
      (a.first_image_id ?? null) === (b.first_image_id ?? null)
    );
  }

  /**
   * Swap two elements in an array
   */
  function swapElements<T>(array: T[], index1: number, index2: number): void {
    const el1 = array.splice(index1, 1, array[index2]);
    array.splice(index2, 1, el1[0]);
  }

  /**
   * Calculate new ingredient amounts based on yield change
   */
  function calcNewAmounts(oldYield: number): void {
    if (!current_recipe.value) return;

    const newYield = yields_value.value;
    let exp = 1;
    if (current_recipe.value.recalc_exp) {
      exp = current_recipe.value.recalc_exp;
    }

    current_recipe.value.ingredients.forEach((ingredient) => {
      if (
        ingredient.amounts &&
        ingredient.amounts[0] &&
        typeof ingredient.amounts[0].amount === "number"
      ) {
        ingredient.amounts[0].amount =
          (ingredient.amounts[0].amount * Math.pow(newYield, exp)) /
          Math.pow(oldYield, exp);
      }
    });
  }

  /**
   * Set the yields unit
   */
  function setYieldsUnit(newUnit: string): void {
    if (
      current_recipe.value?.yields &&
      current_recipe.value.yields.length > 0
    ) {
      current_recipe.value.yields[0].unit = newUnit;
    }
  }

  /**
   * Anzahl „Ergibt“ setzen. `null` entfernt die Angabe; ohne Angabe legt
   * eine Zahl sie mit `unit` (Vorgabe „Portionen“) an, ohne umzurechnen.
   * Werte ≤ 0 werden ignoriert.
   */
  function setYieldsValue(val: number | null, unit = ""): void {
    if (!current_recipe.value) return;
    if (val === null) {
      current_recipe.value.yields = undefined;
      return;
    }
    if (!(val > 0)) return;
    if (!current_recipe.value.yields?.length) {
      current_recipe.value.yields = [
        { unit: unit.trim() || "Portionen", value: val },
      ];
      return;
    }
    const oldVal = current_recipe.value.yields[0].value;
    current_recipe.value.yields[0].value = val;
    if (do_recalc.value) calcNewAmounts(oldVal);
  }

  return {
    current_recipe,
    isLoaded,
    loadFailed,
    loadedRevision,
    do_recalc,
    selected,
    recipes_list,
    picture_src,
    own_picture_src,
    yields_unit,
    yields_value,
    section_names,
    recipeThumbnailSrc,
    recipePictureSrc,
    loadRecipe,
    swapElements,
    calcNewAmounts,
    setYieldsUnit,
    setYieldsValue,
  };
}
