import { describe, expect, it } from "vitest";
import {
  EDIT_STATUS_TEXT,
  editStatus,
  type EditStatusInput,
} from "@/js/editStatus";

const base: EditStatusInput = {
  saving: false,
  dirty: false,
  imagePending: false,
  draftState: "none",
  local: false,
};

describe("editStatus", () => {
  it.each<[Partial<EditStatusInput>, string]>([
    [{}, "Gespeichert"],
    [{ local: true }, "Nur auf diesem Gerät"],
    [{ dirty: true }, "Nicht gespeichert"],
    [{ dirty: true, draftState: "pending" }, "Nicht gespeichert"],
    [{ dirty: true, draftState: "saved" }, "Entwurf gesichert"],
    [{ dirty: true, saving: true }, "Speichert …"],
    [{ saving: true, local: true }, "Speichert …"],
    // Entwurf im Speicher, aber nichts geändert: gilt als gespeichert
    [{ draftState: "saved" }, "Gespeichert"],
    // geändert hat Vorrang vor „nur auf diesem Gerät“
    [{ dirty: true, local: true }, "Nicht gespeichert"],
    // Foto-Änderung nicht im Entwurf (Schreiben läuft oder scheiterte, 7.1)
    [{ imagePending: true }, "Nicht gespeichert"],
    [{ imagePending: true, local: true }, "Nicht gespeichert"],
    [
      { dirty: true, draftState: "saved", imagePending: true },
      "Nicht gespeichert",
    ],
    [{ imagePending: true, saving: true }, "Speichert …"],
    // Neues Rezept (7.1): nie „Gespeichert“, auch nicht „Nur auf diesem Gerät“
    [{ isNew: true }, "Nicht gespeichert"],
    [{ isNew: true, local: true }, "Nicht gespeichert"],
    [{ isNew: true, dirty: true, draftState: "saved" }, "Entwurf gesichert"],
    // Vorgemerkte Änderung eines Serverrezepts (12.6)
    [{ changed: true }, "Geändert auf diesem Gerät"],
    [{ changed: true, dirty: true, draftState: "saved" }, "Entwurf gesichert"],
    [{ changed: true, saving: true }, "Speichert …"],
  ])("%o → „%s“", (over, text) => {
    expect(EDIT_STATUS_TEXT[editStatus({ ...base, ...over })]).toBe(text);
  });
});
