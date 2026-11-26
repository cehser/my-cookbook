/**
 * Minimal-Sheet für vorgemerkte Änderungen, die eine Entscheidung brauchen
 * (12.6, Konzept 12 3.2): `conflict` (Meine übernehmen / Meine als Kopie
 * behalten / Meine verwerfen), `gone` (Wieder anlegen / Verwerfen) und
 * `rejected` (Meine verwerfen). Aufbau und Texte wie das Sheet aus 12.4
 * (`useConfirm().choose`, stellt sich in die Reihe der Rückfragen).
 *
 * Erreichbar über das Kennzeichen an Karte und Rezeptkopf, beim Öffnen des
 * Editors und über „Ansehen“ im Toast der Übertragung; die Übertragung
 * selbst öffnet nie ein Sheet. Die Abläufe liegen im Store
 * (`store/localUpdates.ts`), hier nur Rückfrage und Meldung.
 */

import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { appendFailedMessage, appendToast } from "@/js/appendFeedback";
import { useRecipeStore } from "@/store/recipeStore";
import type { DecisionResult } from "@/store/localUpdates";
import type { Recipe } from "@/types/recipe";

export type LocalChangeChoice = "mine" | "copy" | "theirs" | "recreate";

/**
 * Ergebnis für den Aufrufer (Editor lädt neu bzw. schließt): ausgeführte
 * Wahl, bei „Meine als Kopie behalten“ samt Kopie.
 */
export type LocalChangeOutcome = {
  choice: LocalChangeChoice;
  copy?: Recipe;
} | null;

const quoted = (name: string) => (name.trim() ? `„${name.trim()}“` : "Rezept");

export function useLocalChange() {
  const store = useRecipeStore();
  const { choose } = useConfirm();
  const { toast } = useToast();

  /** Rückfrage passend zum Zustand; `null`: Abbrechen bzw. nichts zu tun. */
  function ask(uuid: string): Promise<LocalChangeChoice | null> {
    const mark = store.updateStates[uuid];
    const name = quoted(
      store.recipes.find((r) => r.recipe_uuid === uuid)?.recipe_name ?? "",
    );
    switch (mark?.state) {
      case "conflict":
        return choose<LocalChangeChoice>({
          title: `${name} wurde inzwischen geändert`,
          text:
            "Deine Änderung auf diesem Gerät beruht auf einem älteren Stand; " +
            "inzwischen wurde es anderswo gespeichert (anderes Gerät, Tab oder " +
            "Person). „Meine übernehmen“ überschreibt den neueren Stand mit " +
            "deiner Fassung. „Meine als Kopie behalten“ lässt den neueren Stand " +
            "und legt deine Fassung als neues Rezept an. „Meine verwerfen“ lädt " +
            "den neueren Stand; deine Änderungen und vorgemerkten Fotos gehen " +
            "verloren.",
          actions: [
            { key: "mine", label: "Meine übernehmen", variant: "primary" },
            { key: "copy", label: "Meine als Kopie behalten" },
            { key: "theirs", label: "Meine verwerfen", variant: "danger" },
          ],
          cancelLabel: "Abbrechen",
        });
      case "gone":
        return choose<LocalChangeChoice>({
          title: `${name} wurde auf dem Server gelöscht`,
          text:
            "Deine Änderung liegt nur auf diesem Gerät. „Wieder anlegen“ legt " +
            "das Rezept mit deiner Fassung neu an. „Verwerfen“ entfernt es von " +
            "diesem Gerät, samt vorgemerkten Fotos.",
          actions: [
            { key: "recreate", label: "Wieder anlegen", variant: "primary" },
            { key: "theirs", label: "Verwerfen", variant: "danger" },
          ],
          cancelLabel: "Abbrechen",
        });
      case "rejected":
        return choose<LocalChangeChoice>({
          title: `${name}: Änderung vom Server abgelehnt`,
          text:
            (mark.reason ? `Grund: ${mark.reason}. ` : "") +
            "Deine Änderung liegt nur auf diesem Gerät. Eine erneute " +
            "Bearbeitung hebt die Ablehnung auf und überträgt sie noch einmal. " +
            "„Meine verwerfen“ lädt den Stand vom Server; deine Änderungen und " +
            "vorgemerkten Fotos gehen verloren.",
          actions: [
            { key: "theirs", label: "Meine verwerfen", variant: "danger" },
          ],
          cancelLabel: "Abbrechen",
        });
      default:
        return Promise.resolve(null);
    }
  }

  function failed(result: DecisionResult): boolean {
    if (result.status === "failed") {
      toast(
        "Entscheidung nicht ausgeführt: auf diesem Gerät nicht lesbar oder " +
          "nicht speicherbar.",
        "danger",
      );
      return true;
    }
    if (result.status === "missing") {
      toast("Nichts mehr zu entscheiden, der Stand hat sich geändert.", "info");
      return true;
    }
    return false;
  }

  /**
   * Sheet zeigen und die Wahl ausführen; liefert die ausgeführte Wahl bzw.
   * `null` (abgebrochen, gescheitert, nichts zu tun).
   */
  async function decide(uuid: string): Promise<LocalChangeOutcome> {
    const choice = await ask(uuid);
    if (!choice) return null;
    switch (choice) {
      case "mine": {
        const result = await store.keepMine(uuid);
        if (failed(result)) return null;
        // Übertragen meldet der Toast der Übertragung
        if (result.status === "queued") {
          toast(
            "Deine Fassung wird übertragen, sobald eine Verbindung besteht.",
            "info",
          );
        }
        return { choice };
      }
      case "theirs": {
        const gone = store.updateStates[uuid]?.state === "gone";
        const result = await store.discardMine(uuid);
        if (failed(result)) return null;
        toast(
          gone
            ? "Rezept von diesem Gerät entfernt."
            : "Änderungen verworfen, aktueller Stand geladen.",
          "info",
        );
        return { choice };
      }
      case "copy": {
        const result = await store.keepAsCopy(uuid);
        if (result.status === "failed") {
          toast(appendFailedMessage(result.error), "danger");
          return null;
        }
        if (failed(result) || result.status !== "copied") return null;
        const { message, variant } = appendToast(
          result.result,
          `Deine Fassung ist jetzt das Rezept „${result.recipe.recipe_name}“.`,
        );
        toast(message, variant);
        return { choice, copy: result.recipe };
      }
      case "recreate": {
        const result = await store.recreateRecipe(uuid);
        if (result.status === "failed") {
          toast(appendFailedMessage(result.error), "danger");
          return null;
        }
        if (failed(result) || result.status !== "recreated") return null;
        const { message, variant } = appendToast(
          result.result,
          "Rezept wieder angelegt.",
        );
        toast(message, variant);
        return { choice };
      }
    }
  }

  return { decide, ask };
}
