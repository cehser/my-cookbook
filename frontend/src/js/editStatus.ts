import type { DraftState } from "@/composables/useDraft";

/**
 * Speicherstand in der Kopfleiste des Editors (Konzept 4.4). Begriffe der
 * Speicherlogik (W.37/W.38), nicht neu formuliert.
 */
export type EditStatusKey = "saving" | "local" | "saved" | "draft" | "unsaved";

export interface EditStatusInput {
  /** Speichern läuft (zwischen Klick und `SaveResult`) */
  saving: boolean;
  /** Editor weicht vom gespeicherten Stand ab (inkl. Bildwahl) */
  dirty: boolean;
  draftState: DraftState;
  /** Rezept ist vorgemerkt bzw. abgelehnt: nur auf diesem Gerät (`store.localStatus`) */
  local: boolean;
}

export const EDIT_STATUS_TEXT: Record<EditStatusKey, string> = {
  saving: "Speichert …",
  local: "Nur auf diesem Gerät",
  saved: "Gespeichert",
  draft: "Entwurf gesichert",
  unsaved: "Nicht gespeichert",
};

export function editStatus(input: EditStatusInput): EditStatusKey {
  if (input.saving) return "saving";
  if (!input.dirty) return input.local ? "local" : "saved";
  return input.draftState === "saved" ? "draft" : "unsaved";
}
