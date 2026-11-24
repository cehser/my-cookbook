import { describe, expect, it } from "vitest";
import { formatRecipeTime, infoTimes } from "./formatRecipeTime";

describe("infoTimes (W.64)", () => {
  const shown = (recipe: Parameters<typeof infoTimes>[0]) =>
    infoTimes(recipe).map((t) => `${t.key}:${t.label} ${t.text}`);

  it("nur Gesamtzeit", () => {
    expect(shown({ total_time: 90 })).toEqual([
      "total:Gesamtzeit 1 Std. 30 Min.",
    ]);
  });

  it("Gesamtzeit und Backzeit: Gesamt zuerst, Backen bleibt erhalten", () => {
    expect(shown({ total_time: 100, bake_time: 45 })).toEqual([
      "total:Gesamtzeit 1 Std. 40 Min.",
      "bake:Backen 45 Min.",
    ]);
  });

  it("Gesamtzeit und alle drei Einzelzeiten in fester Reihenfolge", () => {
    expect(
      shown({ bake_time: 45, cook_time: 15, prep_time: 20, total_time: 100 }),
    ).toEqual([
      "total:Gesamtzeit 1 Std. 40 Min.",
      "prep:Vorbereitung 20 Min.",
      "cook:Kochen 15 Min.",
      "bake:Backen 45 Min.",
    ]);
  });

  it("ohne Gesamtzeit nur die vorhandenen Einzelzeiten", () => {
    expect(shown({ total_time: null, prep_time: 15, bake_time: 75 })).toEqual([
      "prep:Vorbereitung 15 Min.",
      "bake:Backen 1 Std. 15 Min.",
    ]);
  });

  it("ohne Zeiten leer", () => {
    expect(shown({})).toEqual([]);
    expect(shown({ total_time: null, prep_time: "  " })).toEqual([]);
  });
});

describe("formatRecipeTime", () => {
  it.each([
    [0, "0 Min."],
    [45, "45 Min."],
    [59, "59 Min."],
    [60, "1 Std."],
    [90, "1 Std. 30 Min."],
    [125, "2 Std. 5 Min."],
    [1440, "24 Std."],
  ])("%s Minuten → „%s“", (minutes, shown) => {
    expect(formatRecipeTime(minutes)).toBe(shown);
  });

  it.each([
    ["45 Minuten", "45 Min."],
    ["1h 30 Min.", "1 Std. 30 Min."],
    ["  15 Min. ", "15 Min."],
    ["30", "30 Min."],
  ])("Text alter Stände „%s“ → „%s“", (input, shown) => {
    expect(formatRecipeTime(input)).toBe(shown);
  });

  it("nicht Umrechenbares unverändert, ohne angehängtes „Min“", () => {
    expect(formatRecipeTime("ca. 25 Min")).toBe("ca. 25 Min");
  });

  it("leer bei fehlender Angabe", () => {
    expect(formatRecipeTime(undefined)).toBe("");
    expect(formatRecipeTime(null)).toBe("");
    expect(formatRecipeTime("   ")).toBe("");
  });
});
