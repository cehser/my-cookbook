import { describe, expect, it } from "vitest";
import type { Nutrition } from "@/types/recipe";
import {
  nutritionLine,
  nutritionPer,
  nutritionSummary,
  recipeNutrition,
} from "./nutrition";

function estimate(extra: Partial<Nutrition> = {}): Nutrition {
  return {
    per_portion: { kcal: 424.6, protein_g: 15.4, fat_g: 24.5, carbs_g: 38.6 },
    portions: 4,
    items: [
      {
        ingredient: "Mehl",
        grams: 250.4,
        kcal: 886,
        protein_g: 25,
        fat_g: 3,
        carbs_g: 180,
      },
    ],
    basis: "b",
    model: "m",
    estimated_at: "2026-11-24T12:00:00+00:00",
    stale: false,
    ...extra,
  };
}

describe("nutritionSummary", () => {
  it("rundet kcal auf 10 und Gramm auf 1, je Portion", () => {
    const s = nutritionSummary({ nutrition: estimate() });
    expect(s?.values).toBe("≈ 420 kcal · 15 g Eiweiß · 25 g Fett · 39 g KH");
    expect(s?.per).toBe("je Portion (geschätzt)");
    expect(s?.items).toEqual([
      { ingredient: "Mehl", grams: "250 g", kcal: "890 kcal" },
    ]);
    expect(s?.stale).toBe(false);
  });

  it("ohne Portionen bei der Schätzung: je Rezept", () => {
    const s = nutritionSummary({ nutrition: estimate({ portions: null }) });
    expect(s?.per).toBe("je Rezept (geschätzt)");
    expect(s?.spoken).toContain("je Rezept");
  });

  it("Screenreader-Text ausgeschrieben, „veraltet“ nur einmal (im Hinweis)", () => {
    const s = nutritionSummary({ nutrition: estimate({ stale: true }) });
    expect(s?.spoken).toBe(
      "Geschätzte Nährwerte je Portion: etwa 420 Kilokalorien, 15 Gramm " +
        "Eiweiß, 25 Gramm Fett, 39 Gramm Kohlenhydrate",
    );
    expect(s?.stale).toBe(true);
  });

  it.each([
    ["Stück", "Stück"],
    ["Stücke", "Stück"],
    ["bleche", "Blech"],
    [" Gläser ", "Glas"],
    ["Portionen", "Portion"],
    ["", "Portion"],
    [null, "Portion"],
    ["l", "Portion"],
    ["Liter", "Portion"],
    ["kg", "Portion"],
  ])("Einheit %j → je %s (PO 2026-11-24)", (unit, per) => {
    expect(nutritionPer({ portions: 12, unit })).toBe(per);
    expect(nutritionSummary({ nutrition: estimate({ unit }) })?.per).toBe(
      `je ${per} (geschätzt)`,
    );
  });

  it("ohne Portionen je Rezept, auch mit Einheit", () => {
    expect(nutritionPer({ portions: null, unit: "Stück" })).toBe("Rezept");
  });

  it("Tausender mit Punkt (de-DE)", () => {
    const s = nutritionSummary({
      nutrition: estimate({
        per_portion: { kcal: 1234, protein_g: 1, fat_g: 1, carbs_g: 1 },
      }),
    });
    expect(s?.values).toContain("1.230 kcal");
  });

  it("ohne oder mit unvollständiger Schätzung nichts", () => {
    expect(nutritionSummary({})).toBeNull();
    expect(nutritionSummary(null)).toBeNull();
    const broken = { per_portion: { kcal: "viel" } } as unknown as Nutrition;
    expect(recipeNutrition({ nutrition: broken })).toBeNull();
  });
});

describe("nutritionLine (PDF)", () => {
  it("kompakte Zeile, veraltet in der Klammer", () => {
    expect(nutritionLine({ nutrition: estimate() })).toBe(
      "≈ 420 kcal · 15 g Eiweiß · 25 g Fett · 39 g KH je Portion (geschätzt)",
    );
    expect(nutritionLine({ nutrition: estimate({ stale: true }) })).toMatch(
      /je Portion \(geschätzt, veraltet\)$/,
    );
    expect(nutritionLine({})).toBe("");
  });
});
