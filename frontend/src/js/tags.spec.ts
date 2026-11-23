import { describe, expect, it } from "vitest";
import {
  collectTags,
  filterTags,
  findTag,
  pickerList,
  toggleTag,
} from "@/js/tags";
import type { Recipe } from "@/types/recipe";

const r = (tags?: string[]) => ({ tags }) as Recipe;

describe("tags", () => {
  it("collectTags: einmal je Schreibung, alphabetisch (Umlaute deutsch)", () => {
    expect(
      collectTags([r(["Ofen", "Pasta"]), r(["Äpfel", "Ofen"]), r(), r([" "])]),
    ).toEqual(["Äpfel", "Ofen", "Pasta"]);
  });

  it("findTag ignoriert Groß-/Kleinschreibung und Leerraum", () => {
    expect(findTag(["Weihnachten"], " weihnachten ")).toBe("Weihnachten");
    expect(findTag(["Weihnachten"], "Ostern")).toBeUndefined();
  });

  it("filterTags: Teiltreffer ohne Schreibung", () => {
    expect(
      filterTags(["Weihnachten", "Weihnachtsplätzchen", "Pasta"], "WEIH"),
    ).toEqual(["Weihnachten", "Weihnachtsplätzchen"]);
  });

  it("pickerList: ohne Suche ausgewählte oben, dann alle", () => {
    expect(pickerList(["Kuchen", "Ofen", "Pasta"], ["Pasta"], "")).toEqual([
      "Pasta",
      "Kuchen",
      "Ofen",
    ]);
  });

  it("pickerList: neu angelegte (noch unbekannte) Tags erscheinen", () => {
    expect(pickerList(["Ofen"], ["Neu"], "")).toEqual(["Neu", "Ofen"]);
  });

  it("toggleTag: übernimmt die vorhandene Schreibweise", () => {
    expect(toggleTag([], "kuchen", ["Kuchen"])).toEqual(["Kuchen"]);
  });

  it("toggleTag: entfernt unabhängig von der Schreibung", () => {
    expect(toggleTag(["Kuchen", "Ofen"], "KUCHEN", [])).toEqual(["Ofen"]);
  });

  it("toggleTag: neuer Tag getrimmt, leerer wird ignoriert", () => {
    expect(toggleTag([], "  Weihnachten ", [])).toEqual(["Weihnachten"]);
    expect(toggleTag(["A"], "  ", [])).toEqual(["A"]);
  });
});
