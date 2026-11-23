/**
 * Ablauf der verzögerten Löschung (Löschen mit Rückgängig, U.18) im Tab.
 *
 * Löschen nimmt das Rezept sofort aus der Liste und merkt es dauerhaft vor
 * (`store/pendingDeletes.ts`, Frist `dueAt`). Timer, Toast und Rückgängig
 * hängen an demselben `dueAt`: Nach Ablauf sendet der Timer
 * (`host.commitDelete` → `commitDelete` → `host.deleteRecipe`), ein
 * Rückgängig danach liefert `too-late`. Ausfall: bleibt vorgemerkt und
 * ausgeblendet, die nächste Übertragung sendet erneut (`flushDueDeletes`).
 * Übrige 4xx: aufgegeben, das Rezept erscheint an seiner Stelle wieder
 * (`host.onRejected`).
 *
 * Der Store reicht seinen Zustand über `DeleteHost` herein und hat nur dünne
 * Aktionen; die Merker hier gelten je Tab (Modulzustand).
 */

import { isClientError } from "@/api/client";
import {
  cancelDeletion,
  clearDeletion,
  dueDeletions,
  scheduleDeletion,
  UNDO_MS,
} from "@/store/pendingDeletes";
import type { Recipe } from "@/types/recipe";

/** Verzögerte Löschung vom Server abgelehnt (für den Toast) */
export interface DeleteRejected {
  recipe_name: string | undefined;
  error: unknown;
}

/** Ergebnis von `deleteRecipe` (eigentlicher Löschvorgang) */
export type CommitResult =
  { status: "deleted" } | { status: "failed"; error: unknown };

/** Vorgemerkt bis `dueAt`; `failed` nur für ein unbekanntes Rezept */
export type ScheduleResult =
  { status: "scheduled"; dueAt: number } | { status: "failed"; error: unknown };

/**
 * Rückgängig: `undone` (Rezept zurück, kein `DELETE`), `too-late` (Frist
 * abgelaufen bzw. Senden läuft; gelöscht), `failed` (Vormerkung nicht
 * entfernbar; wird jetzt gelöscht).
 */
export type UndoResult = "undone" | "too-late" | "failed";

export interface DeleteHost {
  /** Aktuelle Rezeptliste (reaktiv, wird an Ort und Stelle geändert) */
  recipes: () => Recipe[];
  saveRecipes: () => void;
  /** Eigentlicher Löschvorgang (`recipeStore.deleteRecipe`) */
  deleteRecipe: (uuid: string) => Promise<CommitResult>;
  /** Senden nach Ablauf (Store-Aktion, ruft `commitDelete`) */
  commitDelete: (uuid: string) => Promise<void>;
  onRejected: (rejected: DeleteRejected) => void;
}

// Laufende Fristen dieses Tabs
const timers = new Map<
  string,
  { timer: ReturnType<typeof setTimeout>; dueAt: number }
>();
// Ausgeblendete Zeilen samt Stelle (Rückgängig, Wiederzeigen nach Ablehnung)
const hiddenRows = new Map<string, { recipe: Recipe; index: number }>();
const committing = new Set<string>();
// Senden gescheitert (Ausfall): nächste Übertragung erneut, auch ohne IDB
const retryDeletes = new Set<string>();

/**
 * Zum Löschen vorgemerkte Rezepte aus einer geladenen Liste nehmen und mit
 * ihrer Stelle merken. Merker für nicht mehr vorgemerkte entfallen, damit
 * Einträge anderer Tabs die Liste nicht unbegrenzt füllen.
 */
export function withoutHeld(
  recipes: Recipe[],
  held: ReadonlySet<string>,
): Recipe[] {
  for (const uuid of hiddenRows.keys()) {
    if (!held.has(uuid) && !committing.has(uuid)) hiddenRows.delete(uuid);
  }
  if (held.size === 0) return recipes;
  const visible: Recipe[] = [];
  recipes.forEach((recipe, index) => {
    if (held.has(recipe.recipe_uuid)) {
      hiddenRows.set(recipe.recipe_uuid, { recipe, index });
    } else {
      visible.push(recipe);
    }
  });
  return visible;
}

/** Rezept sofort ausblenden, Löschung vormerken, nach Ablauf senden. */
export async function scheduleDelete(
  host: DeleteHost,
  uuid: string,
): Promise<ScheduleResult> {
  const recipes = host.recipes();
  const index = recipes.findIndex((r) => r.recipe_uuid === uuid);
  if (index < 0) {
    return { status: "failed", error: new Error("Rezept nicht gefunden") };
  }
  // Ein Zeitpunkt für Vormerkung, Timer und Toast
  const dueAt = Date.now() + UNDO_MS;
  // Sofort und vor dem ersten `await` ausblenden (auch für Listenabrufe)
  const [recipe] = recipes.splice(index, 1);
  hiddenRows.set(uuid, { recipe, index });
  const persisted = scheduleDeletion(uuid, dueAt);
  host.saveRecipes();
  clearTimer(uuid);
  timers.set(uuid, {
    dueAt,
    timer: setTimeout(() => {
      timers.delete(uuid);
      void host.commitDelete(uuid);
    }, UNDO_MS),
  });
  await persisted;
  return { status: "scheduled", dueAt };
}

function clearTimer(uuid: string) {
  const running = timers.get(uuid);
  if (running) clearTimeout(running.timer);
  timers.delete(uuid);
}

/** Rückgängig, siehe `UndoResult`. */
export async function undoDelete(
  host: DeleteHost,
  uuid: string,
): Promise<UndoResult> {
  const running = timers.get(uuid);
  // Frist um (auch wenn der Timer gedrosselt noch aussteht): Ein anderer Tab
  // darf jetzt senden, das Rezept bliebe sonst nur hier sichtbar
  if (!running || committing.has(uuid) || Date.now() >= running.dueAt) {
    return "too-late";
  }
  clearTimer(uuid);
  try {
    await cancelDeletion(uuid);
  } catch (e) {
    // Ein stehengebliebener Eintrag löschte beim nächsten Start trotzdem
    console.warn("Undo of deletion not stored, deleting now", e);
    void host.commitDelete(uuid);
    return "failed";
  }
  restoreRow(host, uuid);
  return "undone";
}

/** Ausgeblendetes Rezept an seiner Stelle wieder zeigen. */
function restoreRow(host: DeleteHost, uuid: string) {
  const row = hiddenRows.get(uuid);
  hiddenRows.delete(uuid);
  const recipes = host.recipes();
  if (!row || recipes.some((r) => r.recipe_uuid === uuid)) return;
  recipes.splice(Math.min(row.index, recipes.length), 0, row.recipe);
  host.saveRecipes();
}

/** Vorgemerkte Löschung senden; Ausfall bleibt, übrige 4xx aufgegeben. */
export async function commitDelete(
  host: DeleteHost,
  uuid: string,
): Promise<void> {
  if (committing.has(uuid)) return;
  committing.add(uuid);
  clearTimer(uuid);
  try {
    const result = await host.deleteRecipe(uuid);
    retryDeletes.delete(uuid);
    if (result.status === "deleted") {
      hiddenRows.delete(uuid);
      await clearDeletion(uuid);
      return;
    }
    if (!isClientError(result.error)) {
      console.warn("Deletion not sent, will retry", result.error);
      retryDeletes.add(uuid);
      return;
    }
    await clearDeletion(uuid);
    const name = hiddenRows.get(uuid)?.recipe.recipe_name;
    restoreRow(host, uuid);
    host.onRejected({ recipe_name: name, error: result.error });
  } finally {
    committing.delete(uuid);
  }
}

/**
 * Abgelaufene Löschungen senden (Start, App war in der Frist geschlossen;
 * offline). Nicht fällige bleiben dem auslösenden Tab.
 */
export async function flushDueDeletes(host: DeleteHost): Promise<void> {
  const due = new Set([...(await dueDeletions()), ...retryDeletes]);
  for (const uuid of due) await host.commitDelete(uuid);
}

/** Nur Tests: Timer und Merker verwerfen. */
export function resetScheduledDeletes(): void {
  for (const { timer } of timers.values()) clearTimeout(timer);
  timers.clear();
  hiddenRows.clear();
  committing.clear();
  retryDeletes.clear();
}
