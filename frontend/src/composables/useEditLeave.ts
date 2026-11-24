/**
 * Verlassen des Editors (U.5, D10; Konzept 4.4): Sheet bei Änderungen für
 * alle Wege über den Router (Schließen, Tabs, Zurück-Geste). Speichern /
 * Als Entwurf behalten / Verwerfen / Weiter bearbeiten. Herausgelöst aus
 * `Edit.vue` (7.1); die Aktionen selbst reicht der Editor herein.
 */

import { onBeforeRouteLeave } from "vue-router";
import { useConfirm, type SheetAction } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { IMAGE_DRAFT_FAILED_TEXT } from "@/composables/useEditImages";

const DRAFT_FAILED_TEXT =
  "Entwurf nicht gesichert: Speicher auf diesem Gerät nicht verfügbar. Bitte speichern oder weiter bearbeiten.";

export interface EditLeaveOptions {
  /** Etwas weicht vom gespeicherten Stand ab (Rezept oder Fotos) */
  hasChanges: () => boolean;
  /** Nicht ladbar: keine Rückfrage */
  notLoadable: () => boolean;
  /** Rezept (ohne Fotos) geändert */
  recipeDirty: () => boolean;
  /** Fotos geändert */
  imageChanged: () => boolean;
  /** Foto kann nicht in den Entwurf (IndexedDB fehlt, zu groß) */
  imageLost: () => boolean;
  title: () => string;
  /** Hinweis im Sheet (Foto nicht im Entwurf) */
  text: () => string | undefined;
  save: () => Promise<boolean>;
  /** Rezeptentwurf sofort sichern; `false`, wenn es scheiterte */
  flushDraft: () => boolean;
  /** Laufendes Schreiben der Fotos abwarten; `true`, wenn gesichert bzw. nichts offen */
  flushImages: () => Promise<boolean>;
  /** Auf den gespeicherten Stand und Entwurf samt Fotos löschen */
  discard: () => void;
}

export function useEditLeave(o: EditLeaveOptions) {
  const { choose } = useConfirm();
  const { toast } = useToast();

  // Eine Rückfrage für alle Navigationen, die währenddessen eintreffen
  // (mehrfaches Zurück, Doppeltipp auf Schließen): Der Router verwirft die
  // früheren, die zuletzt gewünschte folgt der Antwort.
  let leaving: Promise<boolean> | null = null;
  onBeforeRouteLeave(() => {
    if (!o.hasChanges() || o.notLoadable()) return true;
    leaving ??= askLeave().finally(() => (leaving = null));
    return leaving;
  });

  async function askLeave(): Promise<boolean> {
    const imageLost = o.imageLost();
    const actions: SheetAction[] = [
      { key: "save", label: "Speichern", variant: "primary" },
    ];
    // „Als Entwurf behalten“ nur, wenn etwas in den Entwurf geht
    if (o.recipeDirty() || (o.imageChanged() && !imageLost)) {
      actions.push({ key: "keep", label: "Als Entwurf behalten" });
    }
    actions.push({ key: "discard", label: "Verwerfen", variant: "danger" });
    const choice = await choose({
      title: o.title(),
      text: o.text(),
      actions,
      cancelLabel: "Weiter bearbeiten",
    });
    switch (choice) {
      case "save":
        return await o.save();
      case "keep":
        // Sofort sichern: Scheitert es, bleibt der Editor offen
        if (!o.flushDraft()) {
          toast(DRAFT_FAILED_TEXT, "danger");
          return false;
        }
        // Fotos: laufendes Schreiben abwarten; neu gescheitert → melden, bleiben
        if (!(await o.flushImages()) && !imageLost && o.imageChanged()) {
          toast(IMAGE_DRAFT_FAILED_TEXT, "danger");
          return false;
        }
        return true;
      case "discard":
        o.discard();
        // Löschen der Fotos im Entwurf abwarten: nichts bleibt zurück
        await o.flushImages();
        return true;
      default:
        return false;
    }
  }
}
