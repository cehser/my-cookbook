import { afterEach, describe, expect, it } from "vitest";
import { useRecentRecipes } from "./useRecentRecipes";

afterEach(() => localStorage.clear());

describe("useRecentRecipes", () => {
  it("forgetRecipe entfernt den Eintrag, die übrigen bleiben (R-09)", () => {
    const { recentUuids, trackRecipe, forgetRecipe } = useRecentRecipes();
    trackRecipe("a");
    trackRecipe("b");
    expect(recentUuids.value).toEqual(["b", "a"]);

    forgetRecipe("b");
    expect(recentUuids.value).toEqual(["a"]);
    expect(useRecentRecipes().recentUuids.value).toEqual(["a"]);
  });

  it("forgetRecipe ohne Eintrag ändert nichts", () => {
    const { recentUuids, forgetRecipe } = useRecentRecipes();
    forgetRecipe("x");
    expect(recentUuids.value).toEqual([]);
    expect(localStorage.getItem("recent-recipes")).toBeNull();
  });
});
