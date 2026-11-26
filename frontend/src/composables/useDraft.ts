import { ref, watch, onBeforeUnmount, type Ref, type ComputedRef } from "vue";
import { watchDebounced, useEventListener } from "@vueuse/core";
import type { Recipe } from "@/types/recipe";
import { normalizeRecipeTimes } from "@/js/recipeTime";
import { normalizeForEditor } from "@/js/recipeSections";
import { sameUser } from "@/auth/userId";

/**
 * Stand des Entwurfs für den Speicherstand im Editor (Konzept 4.4):
 * - `none`: kein Entwurf dieser Sitzung (oder verworfen)
 * - `pending`: Änderung noch nicht im Entwurf (2 s Verzögerung, oder
 *   `localStorage.setItem` scheiterte)
 * - `saved`: die letzte Änderung steht im Entwurf
 */
export type DraftState = "none" | "pending" | "saved";

/**
 * Entwurf in localStorage, je Nutzer `draft:<sub>:<uuid>` (seit 7.1), ohne
 * angemeldeten Nutzer bzw. Altbestand `draft:<uuid>`; Altformat: nur das
 * Rezept.
 */
export interface DraftEntry {
  /** ISO-Zeitpunkt des Schreibens; `null` bei Entwürfen im Altformat */
  savedAt: string | null;
  recipe: Recipe;
  /** Nutzer, dem der Entwurf gehört; fehlt bei Altbestand (gilt für alle) */
  sub?: string | null;
  /** Neues, noch nie gespeichertes Rezept (7.1): öffnet im Modus „neu“ */
  isNew?: boolean;
  /**
   * Revision, auf der der Entwurf beruht (12.4, E-B); die Fassung dazu liegt
   * in `draftBase:` (`js/draftBase.ts`). Fehlt bei neuen Rezepten und bei
   * Altentwürfen (dann „Basis ohne Revision“, O17).
   */
  baseRevision?: string;
}

export interface DraftOptions {
  /** `sub` der Sitzung; `undefined`, solange er noch nicht gelesen ist */
  sub?: Ref<string | null | undefined>;
  /** Neues Rezept: so im Entwurf vermerken */
  isNew?: Ref<boolean>;
  /** Basis des Editors für neue Schreibvorgänge (12.4); `null`: keine */
  baseRevision?: () => string | null;
  /** Nach jedem erfolgreichen Schreiben (Basis in `draftBase:` sichern) */
  onWrite?: () => void;
  /** Nach dem Verwerfen (Basis mit löschen) */
  onDiscard?: () => void;
}

interface UseDraftReturn {
  hasDraft: Ref<boolean>;
  draftState: Ref<DraftState>;
  /** Zeitpunkt des letzten Schreibens in dieser Sitzung bzw. des wiederhergestellten Entwurfs */
  draftSavedAt: Ref<string | null>;
  /** Zeitpunkt des beim Öffnen wiederhergestellten Entwurfs (`null`: keiner oder ohne Zeit) */
  restoredFrom: Ref<string | null>;
  /** Basis des wiederhergestellten Entwurfs (`null`: ohne Revision, O17) */
  restoredBaseRevision: Ref<string | null>;
  /** Entwurf in den Editor übernehmen; `true`, wenn einer übernommen wurde */
  restoreDraft: () => boolean;
  discardDraft: () => void;
  /** Gespeicherten Entwurf lesen, ohne ihn zu übernehmen (für Rückgängig) */
  peekDraft: () => DraftEntry | null;
  /** Entwurf wieder ablegen (Rückgängig nach Verwerfen), mit seinem Zeitpunkt */
  putDraft: (entry: DraftEntry) => boolean;
  /**
   * Sofort sichern (z. B. „Als Entwurf behalten“). `true`, wenn der aktuelle
   * Stand im Entwurf steht oder nichts zu sichern ist; `false`, wenn
   * `localStorage.setItem` scheiterte.
   */
  flushDraft: () => boolean;
}

export const DRAFT_PREFIX = "draft:";

/** Schlüssel des Entwurfs: je Nutzer, ohne `sub` der Altschlüssel. */
export function draftKey(uuid: string, sub?: string | null): string {
  return sub ? `${DRAFT_PREFIX}${sub}:${uuid}` : DRAFT_PREFIX + uuid;
}

/** UUID aus einem Entwurfsschlüssel (die UUID enthält keinen Doppelpunkt). */
export function draftUuidOf(key: string): string | null {
  if (!key.startsWith(DRAFT_PREFIX)) return null;
  return key.slice(key.lastIndexOf(":") + 1) || null;
}

/** Gehört der Entwurf diesem Nutzer? Altbestand ohne `sub` gilt für alle. */
export function draftVisibleTo(
  entry: Pick<DraftEntry, "sub">,
  sub: string | null | undefined,
): boolean {
  return !entry.sub || (!!sub && sameUser(entry.sub, sub));
}

/**
 * Rezept eines Entwurfs wie beim Laden in den Editor: Zeiten älterer
 * Entwürfe als Text (vor U.20) in Minuten, Abschnitte nach Regel 1–2 (U.19).
 * So gleicht der Editor nach dem Wiederherstellen dem gelesenen Entwurf; die
 * Normalisierung zählt nicht als Änderung, der Zeitpunkt bleibt.
 */
function draftRecipe(raw: Recipe): Recipe {
  const recipe = normalizeRecipeTimes(raw);
  normalizeForEditor(recipe);
  return recipe;
}

/** Neues Format `{ savedAt, recipe }` oder Altformat (Rezept direkt). */
export function parseDraft(stored: string): DraftEntry | null {
  try {
    const parsed = JSON.parse(stored) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Record<string, unknown>;
    if (obj.recipe && typeof obj.recipe === "object") {
      const entry: DraftEntry = {
        savedAt: typeof obj.savedAt === "string" ? obj.savedAt : null,
        recipe: draftRecipe(obj.recipe as Recipe),
      };
      if (typeof obj.sub === "string") entry.sub = obj.sub;
      if (obj.isNew === true) entry.isNew = true;
      if (typeof obj.baseRevision === "string" && obj.baseRevision) {
        entry.baseRevision = obj.baseRevision;
      }
      return entry;
    }
    return { savedAt: null, recipe: draftRecipe(obj as unknown as Recipe) };
  } catch {
    return null;
  }
}

function readItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function removeItem(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // nicht erreichbar: nichts zu entfernen
  }
}

/**
 * Entwurf des Nutzers für ein Rezept: unter seinem Schlüssel, sonst der
 * Altschlüssel ohne Nutzer (Entwürfe vor 7.1 bzw. ohne Sitzung). Fremde
 * Entwürfe bleiben unsichtbar.
 */
export function findDraft(
  uuid: string,
  sub: string | null | undefined,
): { key: string; entry: DraftEntry | null } | null {
  const keys = sub ? [draftKey(uuid, sub), draftKey(uuid)] : [draftKey(uuid)];
  for (const key of keys) {
    const stored = readItem(key);
    if (stored === null) continue;
    const entry = parseDraft(stored);
    if (entry && !draftVisibleTo(entry, sub)) continue;
    return { key, entry };
  }
  return null;
}

/**
 * Entwurf ablegen, wie ihn der Editor schreibt: unter dem Schlüssel des
 * Nutzers (ohne `sub` der Altschlüssel),
 * `{ savedAt, recipe, sub?, isNew?, baseRevision? }`. Ein Altschlüssel ohne
 * Nutzer geht im Schlüssel des Nutzers auf. Wirft, wenn
 * `localStorage.setItem` scheitert (voll, privater Modus).
 */
export function storeDraft(
  uuid: string,
  sub: string | null | undefined,
  { savedAt, recipe, isNew, baseRevision }: Omit<DraftEntry, "sub">,
): void {
  const stored: DraftEntry = { savedAt, recipe };
  if (sub) stored.sub = sub;
  if (isNew) stored.isNew = true;
  if (baseRevision) stored.baseRevision = baseRevision;
  const target = draftKey(uuid, sub);
  localStorage.setItem(target, JSON.stringify(stored));
  const legacy = draftKey(uuid);
  if (target !== legacy) removeItem(legacy);
}

/**
 * Entwurf eines Rezepts ohne Editor entfernen (12.6, Entscheidung zu einer
 * vorgemerkten Änderung): eigener Schlüssel und Altschlüssel, sofern
 * sichtbar. Liefert den entfernten Entwurf.
 */
export function removeDraft(
  uuid: string,
  sub: string | null | undefined,
): DraftEntry | null {
  const found = findDraft(uuid, sub);
  if (!found) return null;
  removeItem(found.key);
  return found.entry;
}

export function useDraft(
  recipeUuid: Ref<string> | ComputedRef<string>,
  recipe: Ref<Recipe | null>,
  isDirty: Ref<boolean> | ComputedRef<boolean>,
  options: DraftOptions = {},
): UseDraftReturn {
  const sub = () => options.sub?.value ?? null;
  const found = () => findDraft(recipeUuid.value, sub());

  const hasDraft = ref(found() !== null);
  const draftState = ref<DraftState>("none");
  const draftSavedAt = ref<string | null>(null);
  const restoredFrom = ref<string | null>(null);
  const restoredBaseRevision = ref<string | null>(null);
  /**
   * Rezept (JSON) im gespeicherten Entwurf dieser Sitzung. Gleicht der Editor
   * ihm, wird nicht neu geschrieben: Der Zeitpunkt des Entwurfs bleibt, etwa
   * nach dem Wiederherstellen oder wenn eine Änderung zurückgenommen wurde.
   */
  let storedJson: string | null = null;
  /** `baseRevision` im gespeicherten Entwurf dieser Sitzung */
  let storedBase: string | null = null;

  /** Schreiben; scheitert es (Speicher voll, privater Modus), bleibt `pending`. */
  function write(entry: DraftEntry): boolean {
    const json = JSON.stringify(entry.recipe);
    try {
      storeDraft(recipeUuid.value, sub(), {
        savedAt: entry.savedAt,
        recipe: entry.recipe,
        isNew: options.isNew?.value,
        baseRevision: entry.baseRevision,
      });
    } catch (e) {
      console.warn("Entwurf konnte nicht gesichert werden", e);
      draftState.value = "pending";
      return false;
    }
    storedJson = json;
    storedBase = entry.baseRevision ?? null;
    hasDraft.value = true;
    draftState.value = "saved";
    draftSavedAt.value = entry.savedAt;
    options.onWrite?.();
    return true;
  }

  function writeCurrent(): boolean {
    if (!recipe.value || !isDirty.value) return true;
    const baseRevision = options.baseRevision?.() ?? null;
    // Gleicher Stand auf gleicher Basis: Zeitpunkt bleibt
    if (
      JSON.stringify(recipe.value) === storedJson &&
      baseRevision === storedBase
    ) {
      draftState.value = "saved";
      return true;
    }
    const entry: DraftEntry = {
      savedAt: new Date().toISOString(),
      recipe: recipe.value,
    };
    if (baseRevision) entry.baseRevision = baseRevision;
    return write(entry);
  }

  // Jede Änderung mit Unterschied zum Gespeicherten: sofort `pending`
  const stopPending = watch(
    recipe,
    () => {
      if (recipe.value && isDirty.value) draftState.value = "pending";
    },
    { deep: true, flush: "sync" },
  );

  // Verzögertes Sichern, nur wenn tatsächlich geändert. `stop()` beendet nur
  // den Watcher, nicht den ausstehenden Timer von `watchDebounced`; ohne
  // `active` schriebe er nach dem Abbau noch (W.82).
  let active = true;
  const { stop: stopWatch } = watchDebounced(
    recipe,
    () => {
      if (active) writeCurrent();
    },
    { deep: true, debounce: 2000 },
  );

  onBeforeUnmount(() => {
    writeCurrent();
    active = false;
    stopWatch();
    stopPending();
  });

  useEventListener(window, "beforeunload", writeCurrent);

  // Anderes Rezept geöffnet
  watch(
    () => recipeUuid.value,
    () => {
      hasDraft.value = found() !== null;
      draftState.value = "none";
      draftSavedAt.value = null;
      restoredFrom.value = null;
      restoredBaseRevision.value = null;
      storedJson = null;
      storedBase = null;
    },
  );

  function peekDraft(): DraftEntry | null {
    return found()?.entry ?? null;
  }

  function restoreDraft(): boolean {
    if (!recipe.value || found() === null) return false;
    const entry = peekDraft();
    if (!entry) {
      discardDraft();
      return false;
    }
    recipe.value = entry.recipe;
    storedJson = JSON.stringify(entry.recipe);
    storedBase = entry.baseRevision ?? null;
    draftState.value = "saved";
    draftSavedAt.value = entry.savedAt;
    restoredFrom.value = entry.savedAt;
    restoredBaseRevision.value = entry.baseRevision ?? null;
    return true;
  }

  function discardDraft() {
    // Eigener Schlüssel und ein sichtbarer Altschlüssel
    let hit = found();
    while (hit) {
      removeItem(hit.key);
      const next = found();
      if (next?.key === hit.key) break;
      hit = next;
    }
    storedJson = null;
    storedBase = null;
    hasDraft.value = false;
    draftState.value = "none";
    draftSavedAt.value = null;
    options.onDiscard?.();
  }

  function putDraft(entry: DraftEntry): boolean {
    return write(entry);
  }

  return {
    hasDraft,
    draftState,
    draftSavedAt,
    restoredFrom,
    restoredBaseRevision,
    restoreDraft,
    discardDraft,
    peekDraft,
    putDraft,
    flushDraft: writeCurrent,
  };
}
