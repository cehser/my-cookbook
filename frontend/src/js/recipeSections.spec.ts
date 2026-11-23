import { describe, expect, it } from "vitest";
import {
  currentSectionOnly,
  effectiveSections,
  isStructured,
  normalizeForEditor,
  normalizeSections,
  sectionLabel,
  sectionNameError,
} from "./recipeSections";
import type { Section } from "@/types/recipe";

describe("normalizeSections (Regeln 1 und 2)", () => {
  it("verwaiste Abschnitte vorne, in der Reihenfolge des ersten Auftretens", () => {
    const own = [{ section: "Ragù" }, { section: "Béchamel" }];
    const result = normalizeSections(
      own,
      [{ section: "Ragù" }, { section: "Deko" }],
      [{ section: "Schichten" }, { section: "Deko" }, {}],
    );
    expect(result).toEqual([
      { section: "Deko" },
      { section: "Schichten" },
      { section: "" },
      { section: "Ragù" },
      { section: "Béchamel" },
    ]);
    // vorhandene Objekte bleiben (Schlüssel der Karten)
    expect(result![3]).toBe(own[0]);
  });

  it("gleiche Reihenfolge wie die Rezeptansicht (effectiveSections)", () => {
    const items = [{ section: "Deko" }, { section: "Ragù" }];
    const normalized = normalizeSections(sections, items, [])!;
    expect(effectiveSections(normalized, items)).toEqual(
      effectiveSections(sections, items),
    );
  });

  it("doppelte Namen entfallen, der erste bleibt", () => {
    const own = [{ section: "" }, { section: "Teig" }, { section: "" }];
    expect(normalizeSections(own, [], [])).toEqual([
      { section: "" },
      { section: "Teig" },
    ]);
  });

  it("ohne Abschnitte: der unbenannte; nichts zu tun: null", () => {
    expect(normalizeSections([], [], [])).toEqual([{ section: "" }]);
    expect(normalizeSections(undefined, [], [])).toEqual([{ section: "" }]);
    expect(
      normalizeSections([{ section: "" }], [{ section: "" }], []),
    ).toBeNull();
  });

  it("normalizeForEditor: fehlendes section wird leer, meldet Änderung", () => {
    const recipe = {
      sections: [] as Section[],
      ingredients: [{}] as { section: string }[],
      steps: [{ section: "Teig" }],
    };
    expect(normalizeForEditor(recipe)).toBe(true);
    expect(recipe.ingredients[0]!.section).toBe("");
    expect(recipe.sections).toEqual([{ section: "" }, { section: "Teig" }]);
    expect(normalizeForEditor(recipe)).toBe(false);
  });

  it("normalizeForEditor: fehlende Listen (Entwurf, Altbestand) werden leer", () => {
    const recipe = { sections: [{ section: "" }] } as unknown as Parameters<
      typeof normalizeForEditor
    >[0];
    expect(normalizeForEditor(recipe)).toBe(true);
    expect(recipe.ingredients).toEqual([]);
    expect(recipe.steps).toEqual([]);
  });
});

describe("sectionNameError, isStructured", () => {
  it("Pflicht, eindeutig ohne Rücksicht auf Schreibung", () => {
    expect(sectionNameError(" ", ["Teig"])).toBe("Bitte einen Namen eingeben.");
    expect(sectionNameError("", [], true)).toBeNull();
    expect(sectionNameError(" teig ", ["", "Teig"])).toBe(
      "„teig“ gibt es schon.",
    );
    expect(sectionNameError("Füllung", ["", "Teig"])).toBeNull();
  });

  it("sectionLabel: leer oder nur Leerzeichen → „Ohne Überschrift“", () => {
    expect(sectionLabel("")).toBe("Ohne Überschrift");
    expect(sectionLabel("  ")).toBe("Ohne Überschrift");
    expect(sectionLabel("Teig")).toBe("Teig");
  });

  it("gegliedert: mehrere oder einer mit Namen", () => {
    expect(isStructured([{ section: "" }])).toBe(false);
    expect(isStructured([{ section: " " }])).toBe(false);
    expect(isStructured([{ section: "Teig" }])).toBe(true);
    expect(isStructured([{ section: "" }, { section: "Teig" }])).toBe(true);
  });
});

const sections = [
  { section: "Ragù" },
  { section: "Béchamel" },
  { section: "Schichten" },
];

describe("effectiveSections", () => {
  it("liefert nur Abschnitte mit Einträgen, in Rezeptreihenfolge", () => {
    const items = [{ section: "Schichten" }, { section: "Ragù" }];
    expect(effectiveSections(sections, items)).toEqual([
      { section: "Ragù" },
      { section: "Schichten" },
    ]);
  });

  it("stellt Einträge unbekannter Abschnitte als eigene Abschnitte voran", () => {
    const items = [{ section: "Béchamel" }, { section: "Deko" }, {}];
    expect(effectiveSections(sections, items)).toEqual([
      { section: "Deko" },
      { section: "" },
      { section: "Béchamel" },
    ]);
  });
});

describe("currentSectionOnly", () => {
  const all = sections;

  it("liefert genau den aktiven Abschnitt", () => {
    expect(currentSectionOnly(all, "Béchamel")).toEqual([
      { section: "Béchamel" },
    ]);
  });

  it("nimmt ohne aktiven Abschnitt den ersten", () => {
    expect(currentSectionOnly(all, null)).toEqual([{ section: "Ragù" }]);
  });

  it("liefert nichts, wenn der aktive Abschnitt keine Einträge hat", () => {
    expect(currentSectionOnly(all, "Anrichten")).toEqual([]);
  });
});
