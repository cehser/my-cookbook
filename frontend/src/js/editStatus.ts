import type { DraftState } from "@/composables/useDraft";

/**
 * Speicherstand in der Kopfleiste des Editors (Konzept 4.4). Begriffe der
 * Speicherlogik (W.37/W.38), nicht neu formuliert.
 */
export type EditStatusKey = "saving" | "local" | "saved" | "draft" | "unsaved";

export interface EditStatusInput {
  /** Speichern läuft (zwischen Klick und `SaveResult`) */
  saving: boolean;
  /** Rezept weicht vom gespeicherten Stand ab (das, was in den Entwurf geht) */
  dirty: boolean;
  /**
   * Foto-Änderung (gewählt, Entfernen, Vorlage) liegt nicht im Entwurf: Schreiben
   * läuft noch oder scheiterte (IndexedDB fehlt, voll, zu groß). Seit 7.1 liegen
   * Fotos sonst im Entwurf.
   */
  imagePending: boolean;
  /** Neues, noch nie gespeichertes Rezept (7.1): nie „Gespeichert“ */
  isNew?: boolean;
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
  // Foto nicht im Entwurf: „Entwurf gesichert“ wäre gelogen
  if (input.imagePending) return "unsaved";
  if (!input.dirty) {
    if (input.isNew) return "unsaved";
    return input.local ? "local" : "saved";
  }
  return input.draftState === "saved" ? "draft" : "unsaved";
}
