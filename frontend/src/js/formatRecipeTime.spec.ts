import { describe, expect, it } from "vitest";
import { formatRecipeTime } from "./formatRecipeTime";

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
