/**
 * Basis im Editor und bedingtes Speichern online (12.4, Konzept 12 3.2).
 *
 * Der Editor merkt sich, auf welcher Serverfassung seine Änderungen beruhen:
 * Revision (`baseRevision`) und Fassung (für `draftBase:`), neben dem Rezept,
 * nie daran (O16). Beim Laden ist das die geladene Fassung (`loadedSnapshot`
 * mit `loadedRevision`), bei einem wiederhergestellten Entwurf dessen Basis.
 * Gespeichert wird gegen diese Basis; hat inzwischen jemand anders
 * gespeichert, liefert der Store `failed` mit `ConflictError`, und der Editor
 * fragt nach (`askConflict`, Minimal-Sheet bis 12.7).
 *
 * **Verlorene Antwort:** Jede gesendete `revision` steht in `sent`, bis die
 * Basis wechselt. Meldet der Server als aktuelle Revision eine eigene (ein
 * früherer PUT kam an, seine Antwort nicht), ist das kein Konflikt: Diese
 * Fassung wird Basis, und der aktuelle Stand geht sofort erneut raus. Die
 * Liste lebt im Speicher des Editors; geht ein PUT verloren (Ausfall), merkt
 * der Store den Stand vor und übernimmt sie in `sentChangeIds` (12.6). Nach
 * `local` gilt der Eintrag: Basis des Editors ist dann dessen `changeId`.
 */

import { ref, type Ref } from "vue";
import { ConflictError } from "@/api/client";
import type { RecipeDetail } from "@/api/recipes";
import { useConfirm } from "@/composables/useConfirm";
import { deleteDraftBase, readDraftBase, writeDraftBase } from "@/js/draftBase";
import { detailToRecipe } from "@/js/recipeMapping";
import { normalizeForEditor } from "@/js/recipeSections";
import { generateUUID } from "@/js/uuid";
import { useRecipeStore } from "@/store/recipeStore";
import { LostAnswerError, type SaveResult } from "@/store/saveRecipe";
import type { Recipe } from "@/types/recipe";

/** Höchstens so viele PUTs je Speichern (eigene Revision im 409). */
const MAX_ATTEMPTS = 3;

export interface EditBaseOptions {
  uuid: Ref<string>;
  /** `sub` der Sitzung (`undefined` bis gelesen) */
  sub: Ref<string | null | undefined>;
  /** Gespeicherter Stand des Editors (JSON), gehört zu `loadedRevision` */
  loadedSnapshot: Ref<string>;
  /**
   * Basis-Revision hat gewechselt (Nacharbeit 1): Ein noch vorhandener
   * Entwurf muss sie nachziehen, sonst fragt er nach dem Neuladen gegen die
   * eigene Fassung.
   */
  onBaseChanged?: () => void;
}

/** Zustand der Basis, für Rückgängig nach „Entwurf verworfen“. */
export interface BaseState {
  revision: string | null;
  json: string | null;
}

export type ConflictChoice = "mine" | "theirs";

/** Serverfassung so, wie der Editor sie lädt (normalisiert, Regel 1). */
export function editorRecipe(detail: RecipeDetail): Recipe {
  const recipe = detailToRecipe(detail);
  normalizeForEditor(recipe);
  return recipe;
}

export function useEditBase(o: EditBaseOptions) {
  const store = useRecipeStore();
  const { choose } = useConfirm();

  /** Revision zu `loadedSnapshot`; `null`: unbekannt bzw. neues Rezept */
  const loadedRevision = ref<string | null>(null);
  /** Revision, auf der die Änderungen beruhen; `null`: unbekannt (O17) */
  const baseRevision = ref<string | null>(null);
  /** Fassung zur Basis (JSON); `null`, solange unbekannt */
  let baseJson: string | null = null;
  /** Für diese Revision liegt die Basis in `draftBase:` */
  let storedFor: string | null = null;
  /** Seit der Basis gesendete Revisionen (verlorene Antwort) */
  let sent: string[] = [];

  /** Geladen bzw. gespeichert: Fassung und Revision werden Basis. */
  function setLoaded(revision: string | null, json: string) {
    o.loadedSnapshot.value = json;
    loadedRevision.value = revision;
    setBase(revision, json);
  }

  function setBase(revision: string | null, json: string | null) {
    const changed = revision !== baseRevision.value;
    if (changed) sent = [];
    baseRevision.value = revision;
    baseJson = json;
    if (changed) o.onBaseChanged?.();
  }

  /**
   * Wiederhergestellter Entwurf: Er speichert gegen seine Basis, nicht gegen
   * die eben geladene Fassung. Ohne Revision (Altentwurf) gilt O17.
   */
  function restoreFromDraft(revision: string | null) {
    setBase(revision, null);
    storedFor = revision;
    const sub = o.sub.value;
    if (!revision || !sub) return;
    const uuid = o.uuid.value;
    void readDraftBase(sub, uuid).then((stored) => {
      if (stored?.revision === revision && baseRevision.value === revision) {
        baseJson = JSON.stringify(stored.recipe);
      }
    });
  }

  /** Editor zurück auf den geladenen Stand (Verwerfen): dessen Basis. */
  function resetToLoaded() {
    setBase(loadedRevision.value, o.loadedSnapshot.value || null);
  }

  function state(): BaseState {
    return { revision: baseRevision.value, json: baseJson };
  }

  function applyState(s: BaseState) {
    setBase(s.revision, s.json);
  }

  /** Nach jedem Schreiben des Entwurfs: Basis einmal je Revision sichern. */
  function onDraftWritten() {
    const sub = o.sub.value;
    const revision = baseRevision.value;
    if (!sub || !revision || !baseJson || storedFor === revision) return;
    storedFor = revision;
    void writeDraftBase(sub, o.uuid.value, {
      revision,
      recipe: JSON.parse(baseJson) as Recipe,
    });
  }

  /** Entwurf verworfen bzw. gespeichert: Basis mit löschen. */
  function onDraftDiscarded() {
    storedFor = null;
    const sub = o.sub.value;
    if (sub) void deleteDraftBase(sub, o.uuid.value);
  }

  /**
   * Speichern gegen die Basis (`store.setRecipe` mit Bedingung). Eigene
   * Revision im 409 → Basis = `current`, sofort erneut (höchstens
   * `MAX_ATTEMPTS` PUTs). Ergebnis wie `setRecipe`; ein echter Konflikt ist
   * `failed` mit `ConflictError`. Nach `saved` setzt der Aufrufer die neue
   * Basis (`setLoaded`), weil nur er den gesendeten Stand kennt.
   */
  async function save(recipe: Recipe): Promise<SaveResult> {
    for (let attempt = 1; ; attempt++) {
      const revision = generateUUID();
      sent.push(revision);
      // Ging der PUT verloren (Ausfall), merkt der Store den Stand samt
      // gesendeten Revisionen und Basis vor (12.6)
      const result = await store.setRecipe(recipe, {
        baseRevision: baseRevision.value,
        revision,
        sent: [...sent],
        baseRecipe: baseJson ? (JSON.parse(baseJson) as Recipe) : null,
      });
      if (
        result.status === "failed" &&
        result.error instanceof ConflictError &&
        sent.includes(result.error.current.revision)
      ) {
        // Eigener früherer Stand: kein Konflikt, er wird Basis
        const current = result.error.current;
        setLoaded(current.revision, JSON.stringify(editorRecipe(current)));
        if (attempt < MAX_ATTEMPTS) continue;
        // Grenze erreicht: kein Sheet (es gibt keine fremde Änderung); die
        // Basis steht schon richtig, erneutes Speichern gelingt normal
        return { status: "failed", error: new LostAnswerError() };
      }
      return result;
    }
  }

  /**
   * Minimal-Sheet (bis 12.7): „Meine übernehmen“ (überschreibt bewusst),
   * „Meine verwerfen“, Abbrechen (`null`). Läuft über die Reihe von
   * `useConfirm`: keine zwei Rückfragen übereinander. `unknownBase`
   * (Altentwurf ohne Revision, O17): Ob jemand anders gespeichert hat, ist
   * nicht bekannt, der Text behauptet es deshalb nicht.
   */
  function askConflict(
    name: string,
    { unknownBase = false } = {},
  ): Promise<ConflictChoice | null> {
    const quoted = name.trim() ? `„${name.trim()}“` : "Rezept";
    const title = unknownBase
      ? `${quoted}: Stand auf dem Server weicht ab`
      : `${quoted} wurde inzwischen geändert`;
    const text = unknownBase
      ? "Der Stand auf dem Server weicht von deinem Entwurf ab. Der Entwurf " +
        "ist älter und weiß nicht, auf welchem Stand er beruht; ob jemand " +
        "anders gespeichert hat, ist nicht erkennbar. „Meine übernehmen“ " +
        "überschreibt den Stand auf dem Server mit deinem Entwurf. „Meine " +
        "verwerfen“ lädt den Stand vom Server; deine Änderungen und der " +
        "Entwurf gehen verloren."
      : "Seit du es geöffnet hast, wurde es anderswo gespeichert (anderes " +
        "Gerät, Tab oder Person). „Meine übernehmen“ überschreibt den " +
        "neueren Stand mit deinen Änderungen. „Meine verwerfen“ lädt den " +
        "neueren Stand; deine Änderungen und der Entwurf gehen verloren.";
    return choose<ConflictChoice>({
      title,
      text,
      actions: [
        { key: "mine", label: "Meine übernehmen", variant: "primary" },
        { key: "theirs", label: "Meine verwerfen", variant: "danger" },
      ],
      cancelLabel: "Abbrechen",
    });
  }

  return {
    loadedRevision,
    baseRevision,
    setLoaded,
    restoreFromDraft,
    resetToLoaded,
    state,
    applyState,
    onDraftWritten,
    onDraftDiscarded,
    save,
    askConflict,
  };
}
