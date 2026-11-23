import { describe, expect, it } from "vitest";
import { formatRecipeTime } from "./formatRecipeTime";

describe("formatRecipeTime", () => {
  it.each([
    ["45 Minuten", "45 Minuten"],
    ["1h 30 Min.", "1h 30 Min."],
    ["  15 Min. ", "15 Min."],
    ["30", "30"],
  ])("„%s“ → „%s“ (kein angehängtes „Min“)", (input, shown) => {
    expect(formatRecipeTime(input)).toBe(shown);
  });

  it("leer bei fehlender Angabe", () => {
    expect(formatRecipeTime(undefined)).toBe("");
    expect(formatRecipeTime(null)).toBe("");
    expect(formatRecipeTime("   ")).toBe("");
  });
});
