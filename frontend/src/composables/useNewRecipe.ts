/**
 * Modus „neu“ im Editor (7.1, Konzept Editor 6.1 b): Ein neues Rezept
 * entsteht erst beim ersten Speichern. FAB, KI-Import und Duplizieren öffnen
 * den Editor mit einer frischen UUID unter `/edit/<uuid>?neu=1`; das Rezept
 * gibt es auf dem Server nicht, der Editor lädt nichts und meldet nicht
 * „nicht ladbar“.
 *
 * Vorlage: KI-Import und Duplizieren übergeben ihr Rezept vor der Navigation
 * per `stageNewRecipe` (im Speicher des Tabs). Der Editor nimmt beim Öffnen
 * zuerst einen Entwurf (Home „Entwürfe“), sonst die Vorlage, sonst ein leeres
 * Rezept (FAB, Neuladen vor dem ersten Sichern). Endet ein KI-Import bei
 * geschlossenem Dialog, legt `writeNewRecipeDraft` gleich einen Entwurf an
 * (W.66), den der Editor dann wie jeden anderen herstellt.
 *
 * Schutz für vorhandene Rezepte: Steht die ID in der Rezeptliste, gilt das
 * Kennzeichen nicht; kommt die Liste erst später (Kaltstart, Deep-Link),
 * wechselt der Editor dann in den normalen Modus, solange nichts geändert
 * ist. Angelegt wird mit `onlyNew`: Ein 409 überschreibt nie ein vorhandenes
 * Rezept. Ohne Kennzeichen bleibt eine unbekannte ID „nicht ladbar“.
 */

import { ref, watch, type Ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useRecipeStore } from "@/store/recipeStore";
import { useToast } from "@/composables/useToast";
import { editUrl } from "@/js/slug";
import { generateUUID } from "@/js/uuid";
import { normalizeForEditor } from "@/js/recipeSections";
import { deepCopyJSON } from "@/js/deepCopy";
import { deleteDraftImages, writeDraftImages } from "@/js/draftImages";
import { storeDraft } from "@/composables/useDraft";
import { notifyDraftsChanged } from "@/composables/useDraftIndex";
import type { ImageOrigin } from "@/js/linkedImage";
import {
  LOCAL_PENDING_TEXT,
  appendFailedMessage,
  appendToast,
} from "@/js/appendFeedback";
import type { Recipe } from "@/types/recipe";

/** Query-Parameter des Modus „neu“. */
export const NEW_QUERY = "neu";

export interface StagedRecipe {
  recipe: Recipe;
  sources: Blob[];
  /**
   * Schon die Vorlage ist eine Änderung (KI-Import: Ergebnis einer
   * Erkennung): Verlassen fragt, der Entwurf wird gesichert. Sonst (FAB,
   * Duplikat) gilt die Vorlage als Ausgangsstand, nur Öffnen verlässt still.
   */
  changed: boolean;
  /** Herkunft des Bilds (KI-Import per URL, W.65); nur für den Hinweis */
  imageOrigin: ImageOrigin | null;
}

const staged = new Map<string, StagedRecipe>();

/** URL des Editors im Modus „neu“. */
export function newRecipeUrl(uuid: string, name = ""): string {
  return `${editUrl(uuid, name)}?${NEW_QUERY}=1`;
}

/** Leeres neues Rezept: Titel leer, je eine leere Zutat- und Schrittzeile. */
export function blankRecipe(uuid: string = generateUUID()): Recipe {
  return {
    recipe_uuid: uuid,
    recipe_name: "",
    lastUpdated: new Date().toISOString(),
    sections: [{ section: "" }],
    ingredients: [
      { name: "", amounts: [{ amount: null, unit: "" }], section: "" },
    ],
    steps: [{ step: "", section: "" }],
    yields: [{ unit: "Portionen", value: 4 }],
    recalc_exp: 1,
  };
}

/**
 * Rezept für den Editor im Modus „neu“ bereitlegen; liefert die URL. Die
 * Vorlage gilt nur für das nächste Öffnen in diesem Tab.
 */
export function stageNewRecipe(
  recipe: Recipe,
  {
    sources = [],
    changed = false,
    imageOrigin = null,
  }: {
    sources?: Blob[];
    changed?: boolean;
    imageOrigin?: ImageOrigin | null;
  } = {},
): string {
  const copy = deepCopyJSON(recipe);
  copy.recipe_uuid ||= generateUUID();
  staged.set(copy.recipe_uuid, {
    recipe: copy,
    sources: [...sources],
    changed,
    imageOrigin,
  });
  return newRecipeUrl(copy.recipe_uuid, copy.recipe_name);
}

/**
 * Neues Rezept gleich als Entwurf ablegen, ohne den Editor (KI-Import bei
 * geschlossenem Dialog, W.66): so, wie ihn der Editor im Modus „neu“ schreibt
 * (`storeDraft` mit `isNew`, Vorlage per `writeDraftImages`). Home zeigt ihn
 * unter „Entwürfe“, der Link öffnet ihn im Modus „neu“; Ausgangsstand ist
 * dort ein leeres Rezept, Verlassen fragt also wie bei `changed`.
 *
 * Erst die Fotos, dann der Rezeptentwurf: Das Aufräumen beim Start
 * (`idbCleanup`) lässt Fotos ohne Entwurf 10 min stehen. Scheitert der
 * Rezeptentwurf, werden die Fotos wieder entfernt. Liefert die UUID bzw.
 * `null`, wenn nichts geschrieben wurde.
 */
export async function writeNewRecipeDraft(
  sub: string,
  recipe: Recipe,
  sources: Blob[] = [],
): Promise<string | null> {
  const copy = deepCopyJSON(recipe);
  const uuid = (copy.recipe_uuid ||= generateUUID());
  try {
    if (sources.length) await writeDraftImages(sub, uuid, { sources });
  } catch (e) {
    console.warn("Vorlage nicht im Entwurf gesichert", e);
    return null;
  }
  try {
    storeDraft(uuid, sub, {
      savedAt: new Date().toISOString(),
      recipe: copy,
      isNew: true,
    });
  } catch (e) {
    console.warn("Entwurf konnte nicht gesichert werden", e);
    // Das Ergebnis meldet der Aufrufer; ein Fehler beim Aufräumen darf das
    // nicht verhindern (verwaiste Fotos entfernt idbCleanup nach 10 min)
    if (sources.length) {
      await deleteDraftImages(sub, uuid).catch((err: unknown) =>
        console.warn("Vorlage nicht entfernt", err),
      );
    }
    return null;
  }
  notifyDraftsChanged();
  return uuid;
}

/** Bereitgelegte Vorlage übernehmen (einmalig). */
export function consumeStaged(id: string): StagedRecipe | null {
  const seed = staged.get(id) ?? null;
  staged.delete(id);
  return seed;
}

/** Nur Tests: bereitgelegte Vorlagen verwerfen. */
export function resetStagedRecipes() {
  staged.clear();
}

/**
 * Prüft das Kennzeichen und setzt im Modus „neu“ das Rezept des Editors
 * (`current`, `isLoaded`). Den Entwurf stellt `Edit.vue` danach wie gewohnt
 * über `useDraft` her. Liefert dazu das erste Speichern (`create`) und die
 * Texte, die sich im Modus „neu“ unterscheiden.
 */
export function useNewRecipe({
  id,
  current,
  isLoaded,
  hasChanges,
  onKnown,
}: {
  id: string;
  current: Ref<Recipe | null>;
  isLoaded: Ref<boolean>;
  /** Editor weicht vom Ausgangsstand ab (dann kein Wechsel in den normalen Modus) */
  hasChanges: () => boolean;
  /** Die ID steht nachträglich in der Liste: als vorhandenes Rezept laden */
  onKnown: (listed: Recipe) => void;
}) {
  const route = useRoute();
  const router = useRouter();
  const store = useRecipeStore();
  const { toast } = useToast();
  const listed = () => store.recipes.find((r) => r.recipe_uuid === id);

  const isNew = ref(route.query?.[NEW_QUERY] !== undefined && !listed());
  let initialSources: Blob[] = [];
  let initialImageOrigin: ImageOrigin | null = null;
  let base: Recipe | null = null;
  let creating = false;
  if (isNew.value) {
    const seed = consumeStaged(id);
    const recipe = seed ? seed.recipe : blankRecipe(id);
    recipe.recipe_uuid = id;
    initialSources = seed?.sources ?? [];
    initialImageOrigin = seed?.imageOrigin ?? null;
    base = seed?.changed ? blankRecipe(id) : deepCopyJSON(recipe);
    base.lastUpdated = recipe.lastUpdated;
    normalizeForEditor(base);
    current.value = recipe;
    isLoaded.value = true;
  }

  // Liste kommt nach (Kaltstart, Deep-Link): vorhandenes Rezept nie als neu
  // behandeln. Mit Änderungen bleibt der Modus, das Anlegen scheitert dann
  // sicher am 409 (`onlyNew`).
  // Auf den Treffer selbst achten: Die Liste wird auch per push/splice
  // geändert (insertCreated, Vormerkung), nicht nur ersetzt
  watch(listed, (hit) => {
    if (!isNew.value || creating || !hit || hasChanges()) return;
    isNew.value = false;
    void router.replace(editUrl(id, hit.recipe_name));
    onKnown(hit);
  });

  /**
   * Erstes Speichern: anlegen (`appendRecipe` mit `onlyNew`), melden, Route
   * ohne Kennzeichen. Liefert `created`/`local` bzw. `null` bei `failed`.
   */
  async function create(recipe: Recipe): Promise<"created" | "local" | null> {
    creating = true;
    try {
      const result = await store.appendRecipe(recipe, { onlyNew: true });
      if (result.status === "failed") {
        toast(appendFailedMessage(result.error), "danger");
        return null;
      }
      // Ab jetzt ein normales Rezept
      isNew.value = false;
      void router.replace(editUrl(id, recipe.recipe_name));
      if (result.status === "local") toast(LOCAL_PENDING_TEXT, "warning");
      else {
        const { message, variant } = appendToast(result, "Gespeichert.");
        toast(message, variant);
      }
      return result.status;
    } finally {
      creating = false;
    }
  }

  return {
    isNew,
    initialSources,
    /** Herkunft des Bilds der Vorlage (W.65), sonst `null` */
    initialImageOrigin,
    /**
     * Ausgangsstand für „geändert“ (normalisiert): die Vorlage bzw. bei
     * `changed` ein leeres Rezept. `null` außerhalb des Modus, auch nach dem
     * Anlegen (dann gilt der gespeicherte Stand).
     */
    baseline: (): Recipe | null =>
      isNew.value && base ? deepCopyJSON(base) : null,
    create,
    /** Titel des Verlassen-Sheets */
    leaveTitle: (name?: string): string =>
      isNew.value
        ? name
          ? `Neues Rezept „${name}“ speichern?`
          : "Neues Rezept speichern?"
        : name
          ? `Änderungen an „${name}“ speichern?`
          : "Änderungen speichern?",
    /** Text der Rückfrage „Alle Änderungen verwerfen?“ */
    revertText: (): string =>
      isNew.value
        ? "Das neue Rezept beginnt wieder leer."
        : "Das Rezept springt auf den gespeicherten Stand zurück.",
    /** Query nach dem Öffnen über einen Entwurf (`?draft=1` entfernen) */
    queryAfterDraft: () => (isNew.value ? { [NEW_QUERY]: "1" } : {}),
  };
}
