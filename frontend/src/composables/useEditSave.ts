/**
 * Speichern im Editor (W.73 aus `Edit.vue` herausgelöst): Prüfungen vor dem
 * Senden, Anlegen bzw. bedingtes Speichern gegen die Basis (`useEditBase`),
 * Fotos nach dem Speichern (`useEditImages`) und das Konflikt-Sheet (12.4).
 * `Edit.vue` hält nur die Aufrufe (Kopfleiste, Strg+S, Verlassen-Sheet).
 */

import { nextTick, ref, type Ref } from "vue";
import { ConflictError } from "@/api/client";
import type { RecipeDetail } from "@/api/recipes";
import { editorRecipe, type useEditBase } from "@/composables/useEditBase";
import type { useEditImages } from "@/composables/useEditImages";
import { useToast } from "@/composables/useToast";
import {
  LOCAL_DECISION_TEXT,
  LOCAL_PENDING_TEXT,
  LOCAL_REJECTED_TEXT,
  LOCAL_SENDING_TEXT,
  saveFailedMessage,
} from "@/js/appendFeedback";
import { deepCopyJSON } from "@/js/deepCopy";
import { findInvalidQuantity } from "@/js/invalidQuantity";
import {
  TITLE_MISSING_TEXT,
  dropEmptyRows,
  saveBlockedText,
} from "@/js/recipeRows";
import { useRecipeStore } from "@/store/recipeStore";
import type { Recipe } from "@/types/recipe";

export const NOT_LOADABLE_TEXT =
  "Rezept konnte nicht geladen werden. Bearbeiten ist erst wieder möglich, wenn der Server erreichbar ist.";

export interface EditSaveOptions {
  /** Rezept im Editor */
  current: Ref<Recipe | null>;
  /** Gespeicherter Stand (JSON), gehört zur Basis */
  loadedSnapshot: Ref<string>;
  /** `JSON.stringify(current)` */
  currentJson: Readonly<Ref<string>>;
  /** Rezept oder Fotos geändert */
  hasChanges: Readonly<Ref<boolean>>;
  /** Modus „neu“ (7.1) */
  isNew: Readonly<Ref<boolean>>;
  /** Listenzeile bzw. nicht ladbar: nicht speichern */
  notLoadable: () => boolean;
  /** Wurzel des Editors (rote Mengenfelder) */
  editRoot: Readonly<Ref<HTMLElement | undefined>>;
  focusTitle: () => void;
  base: ReturnType<typeof useEditBase>;
  images: ReturnType<typeof useEditImages>;
  /** Neues Rezept anlegen (`useNewRecipe.create`, meldet selbst) */
  create: (recipe: Recipe) => Promise<"created" | "local" | null>;
  discardDraft: () => void;
  /** „Meine verwerfen“: Serverfassung wird angezeigt (Banner ausblenden) */
  onTheirs: () => void;
}

/** Ergebnis des PUT für `saveRecipe`: Revision bzw. Serverfassung bei 409. */
interface SaveAnswer {
  revision?: string | null;
  /**
   * Vorgemerkte Änderung (12.6): `changeId` des Eintrags, die Revision des
   * Servers nach der Übertragung; wird Basis des Editors
   */
  localRevision?: string;
  conflict?: RecipeDetail;
  /** Abweichung bei Basis ohne Revision (O17), kein 409 des Servers */
  unknownBase?: boolean;
}

export function useEditSave(o: EditSaveOptions) {
  const store = useRecipeStore();
  const { toast } = useToast();
  const { base, images } = o;
  const saving = ref(false);

  /**
   * Speichern. `true`, wenn nichts offen bleibt (gespeichert, vorgemerkt oder
   * unverändert); bei `failed` bleiben Entwurf und Änderungen, der Grund kommt
   * als Toast. Ein neues Rezept wird dabei angelegt (`appendRecipe`).
   */
  async function saveRecipe(): Promise<boolean> {
    const recipe = o.current.value;
    if (!recipe || saving.value) return false;
    if (o.notLoadable()) {
      toast(NOT_LOADABLE_TEXT, "danger");
      return false;
    }
    // Rotes Mengenfeld: Das Rezept hält noch den alten Wert, nicht speichern
    const invalid = findInvalidQuantity(o.editRoot.value);
    if (invalid) {
      toast(invalid.message, "warning");
      // Zugeklappte „Weitere Angaben“ (Zeiten) öffnen, sonst kein Fokus möglich
      const details = invalid.field.closest("details");
      if (details) details.open = true;
      // nach dem Schließen eines Sheets (Verlassen), das den Fokus zurückgibt
      void nextTick(() => invalid.field.focus());
      return false;
    }
    // Ohne Titel bzw. Inhalt nicht senden (422, W.40; neues Rezept: 7.1)
    const saved = JSON.parse(o.loadedSnapshot.value || "null") as Recipe | null;
    const blocked = saveBlockedText(recipe, saved, o.isNew.value);
    if (blocked) {
      toast(blocked, "warning");
      if (blocked === TITLE_MISSING_TEXT) o.focusTitle();
      return false;
    }
    dropEmptyRows(recipe);
    if (!o.hasChanges.value && !o.isNew.value) {
      toast("Unverändert.", "success");
      return true;
    }
    const uuid = recipe.recipe_uuid;
    const changes = images.current();
    const settleLink = images.dropLinkedImage(recipe, changes);
    const json = JSON.stringify(recipe);
    // Zeitstempel nur an der gesendeten Kopie: Aus dem lebenden Rezept
    // schreibt der Entwurf, nach `failed` stünde dort sonst „jetzt“ (12.4)
    const sending: Recipe = {
      ...deepCopyJSON(recipe),
      lastUpdated: new Date().toISOString(),
    };
    saving.value = true;
    const answer: SaveAnswer = {};
    try {
      // Neues Rezept: anlegen (meldet selbst); sonst PUT gegen die Basis
      const status = await settleLink(
        o.isNew.value ? o.create(sending) : saveExisting(sending, answer),
      );
      if (!status) return false;
      await images.commit(uuid, changes, status);
      // Nur verwerfen, was gespeichert wurde (nicht spätere Eingaben)
      if (o.currentJson.value === json) o.discardDraft();
      // Vorgemerkte Änderung: Ihre `changeId` wird Basis (12.6)
      if (status === "local" && answer.localRevision) {
        base.setLoaded(answer.localRevision, json);
      } else if (status === "local") o.loadedSnapshot.value = json;
      // Gespeichert bzw. angelegt: Antwort-Revision wird Basis
      else {
        base.setLoaded(
          answer.revision ?? store.listRevisions[uuid] ?? null,
          json,
        );
      }
      return true;
    } finally {
      saving.value = false;
      // Konflikt: Rückfrage erst nach dem Speichern (aus dem Verlassen-Sheet
      // ist die Navigation dann abgebrochen, das Sheet übernimmt)
      if (answer.conflict) {
        void resolveConflict(answer.conflict, answer.unknownBase);
      }
    }
  }

  /**
   * PUT eines vorhandenen Rezepts gegen die Basis, mit Meldung; `null` bei
   * `failed`. Ein Konflikt kommt in `answer.conflict` zurück.
   */
  async function saveExisting(recipe: Recipe, answer: SaveAnswer) {
    const result = await base.save(recipe);
    if (result.status === "failed") {
      if (result.error instanceof ConflictError) {
        answer.conflict = result.error.current;
        answer.unknownBase = result.error.unknownBase;
      } else toast(saveFailedMessage(result.error), "danger");
      return null;
    }
    // Fremd abgelehnt: bleibt nur hier, wird nicht übertragen
    if (result.status === "saved") {
      answer.revision = result.detail?.revision ?? null;
      toast("Gespeichert.", "success");
    } else if (result.stillRejected) toast(LOCAL_REJECTED_TEXT, "warning");
    else if (result.update?.state) {
      answer.localRevision = result.update.changeId;
      toast(LOCAL_DECISION_TEXT, "warning");
    } else if (result.update?.sending) {
      answer.localRevision = result.update.changeId;
      toast(LOCAL_SENDING_TEXT, "info");
    } else {
      answer.localRevision = result.update?.changeId;
      toast(LOCAL_PENDING_TEXT, "warning");
    }
    return result.status;
  }

  /**
   * Konflikt beim Speichern (12.4, Minimal-Sheet): „Meine übernehmen“ setzt
   * die Serverfassung als Basis und speichert erneut (überschreibt bewusst),
   * „Meine verwerfen“ zeigt sie und verwirft Entwurf und Fotos, Abbrechen
   * lässt Editor und Entwurf, wie sie sind (die Basis bleibt; erneutes
   * Speichern fragt wieder). Gespeicherter Stand und Basis gehören danach
   * zusammen, sonst gälte der Editor als geändert, wo er es nicht ist.
   */
  async function resolveConflict(current: RecipeDetail, unknownBase = false) {
    const name = o.current.value?.recipe_name || current.recipe_name;
    const choice = await base.askConflict(name, { unknownBase });
    if (!choice || o.current.value?.recipe_uuid !== current.id) return;
    const theirs = editorRecipe(current);
    base.setLoaded(current.revision, JSON.stringify(theirs));
    if (choice === "mine") {
      await saveRecipe();
      return;
    }
    o.onTheirs();
    o.current.value = theirs;
    images.clear();
    o.discardDraft();
    toast("Änderungen verworfen, aktueller Stand geladen.", "info");
  }

  return { saving, saveRecipe };
}
