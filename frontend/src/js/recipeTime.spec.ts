import { describe, expect, it } from "vitest";
import type { Recipe } from "@/types/recipe";
import { normalizeRecipeTimes, parseMinutes } from "./recipeTime";
import { initRecipe, loadYamlRecipe } from "./recipes";

// Gleiche Tabelle wie backend/tests/test_recipe_time.py
const PARSE_TABLE: [string, number | null][] = [
  // Bestand in Produktion (2026-11-23)
  ["45 Min.", 45],
  ["15 Minuten", 15],
  ["10 Min.", 10],
  ["15 Min.", 15],
  ["130°–150° ca. 25 Min Umluft", null],
  // eindeutige Dauer
  ["90", 90],
  [" 30 min ", 30],
  ["45min", 45],
  ["2 Std.", 120],
  ["1 h", 60],
  ["1,5 Std.", 90],
  ["1.5 h", 90],
  ["1h 30 Min.", 90],
  ["1h30", 90],
  ["1 Std. 30 Min.", 90],
  ["3 Stunden 30 Minuten", 210],
  ["1 Stunde", 60],
  ["24 Std.", 1440],
  ["1:30", 90],
  ["0 Min.", 0],
  // nicht eindeutig
  ["1,5", null],
  ["ca. 25 Min", null],
  ["50 - 60 minutes", null],
  ["20–25 Min.", null],
  ["Std.", null],
  ["über Nacht", null],
  ["", null],
  ["   ", null],
];

const recipe = (extra: Record<string, unknown>): Recipe =>
  ({
    recipe_uuid: "r1",
    recipe_name: "Test",
    ingredients: [],
    steps: [],
    sections: [],
    lastUpdated: "",
    ...extra,
  }) as Recipe;

describe("parseMinutes", () => {
  it.each(PARSE_TABLE)("„%s“ → %s", (text, minutes) => {
    expect(parseMinutes(text)).toBe(minutes);
  });

  it.each([
    [45, 45],
    [0, 0],
    [1.6, 2],
    [-5, null],
    [Number.NaN, null],
    [true, null],
    [null, null],
    [undefined, null],
    [{}, null],
  ])("%s → %s", (value, minutes) => {
    expect(parseMinutes(value)).toBe(minutes);
  });
});

describe("normalizeRecipeTimes", () => {
  it("rechnet Text um und hängt nicht Umrechenbares an die Notizen", () => {
    const r = normalizeRecipeTimes(
      recipe({
        prep_time: "15 Minuten",
        bake_time: "130°–150° ca. 25 Min Umluft",
        cook_time: "",
        total_time: 90,
        notes: "Am Vortag backen",
      }),
    );
    expect(r.prep_time).toBe(15);
    expect(r.bake_time).toBeNull();
    expect(r.cook_time).toBeNull();
    expect(r.total_time).toBe(90);
    expect(r.notes).toBe(
      "Am Vortag backen\nBackzeit: 130°–150° ca. 25 Min Umluft",
    );
  });

  it("ist idempotent und doppelt keine Notiz", () => {
    const r = normalizeRecipeTimes(
      recipe({ total_time: "ca. 2 Std.", prep_time: "über Nacht" }),
    );
    expect(r.notes).toBe("Vorbereitung: über Nacht\nGesamtzeit: ca. 2 Std.");
    const again = normalizeRecipeTimes({
      ...r,
      total_time: "ca. 2 Std.",
    } as unknown as Recipe);
    expect(again.notes).toBe(r.notes);
    expect(again.total_time).toBeNull();
  });

  it("lässt fehlende Felder fehlen", () => {
    const r = normalizeRecipeTimes(recipe({ author: "x" }));
    expect("bake_time" in r).toBe(false);
    expect(r.notes).toBeUndefined();
  });
});

describe("YAML-Import alter Dateien", () => {
  it("liest Zeiten als Text, nicht Umrechenbares in die Notizen", () => {
    const r = loadYamlRecipe(
      [
        "recipe_name: Bananenbrot",
        "prep_time: 15 Minuten",
        "bake_time: 50 - 60 minutes",
        "total_time: 1h 30 Min.",
        "notes: Reife Bananen",
        "ingredients: []",
        "steps: []",
      ].join("\n"),
    );
    expect(r.prep_time).toBe(15);
    expect(r.total_time).toBe(90);
    expect(r.bake_time).toBeNull();
    expect(r.notes).toBe("Reife Bananen\nBackzeit: 50 - 60 minutes");
  });

  it("KI-Antwort mit Minuten bleibt unverändert", () => {
    const r = initRecipe({ recipe_name: "X", cook_time: 20, bake_time: null });
    expect(r.cook_time).toBe(20);
    expect(r.bake_time).toBeNull();
    expect(r.notes).toBeUndefined();
  });
});

describe("Rundung und Notizen anderer Form (Nacharbeit 1)", () => {
  it.each([
    [2.5, 3],
    [0.5, 1],
    [1.5, 2],
    ["0,025 h", 2],
  ])("%s → %s (0,5 auf, wie das Backend)", (value, minutes) => {
    expect(parseMinutes(value)).toBe(minutes);
  });

  it("Notizen als Liste bekommen einen Eintrag, nicht doppelt", () => {
    const r = normalizeRecipeTimes(
      recipe({ bake_time: "ca. 25 Min", notes: ["Alt"] }),
    );
    expect(r.bake_time).toBeNull();
    expect(r.notes).toEqual(["Alt", "Backzeit: ca. 25 Min"]);
    normalizeRecipeTimes(
      Object.assign(r, { bake_time: "ca. 25 Min" }) as unknown as Recipe,
    );
    expect(r.notes).toEqual(["Alt", "Backzeit: ca. 25 Min"]);
  });

  it("nicht anhängbare Notizen: Zeittext bleibt stehen", () => {
    const r = normalizeRecipeTimes(
      recipe({
        bake_time: "ca. 25 Min",
        cook_time: "20 Min.",
        notes: { x: 1 },
      }),
    );
    expect(r.bake_time).toBe("ca. 25 Min");
    expect(r.cook_time).toBe(20);
    expect(r.notes).toEqual({ x: 1 });
  });
});
