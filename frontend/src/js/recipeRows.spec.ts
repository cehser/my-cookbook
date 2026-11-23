import { describe, expect, it } from "vitest";
import {
  dropEmptyRows,
  hasRows,
  isEmptyIngredient,
  isEmptyStep,
  keepsRows,
} from "@/js/recipeRows";
import type { Ingredient, Step } from "@/types/recipe";

const ing = (over: Partial<Ingredient> = {}): Ingredient => ({
  name: "",
  amounts: [{ amount: null, unit: "" }],
  section: "",
  ...over,
});
const step = (over: Partial<Step> = {}): Step => ({
  step: "",
  section: "",
  ...over,
});

describe("isEmptyIngredient", () => {
  it.each<[string, Partial<Ingredient>, boolean]>([
    ["alles leer", {}, true],
    ["nur Leerzeichen", { name: "  " }, true],
    ["ohne amounts", { amounts: [] }, true],
    ["leere Notiz", { notes: [""] }, true],
    ["Salz ohne Menge", { name: "Salz" }, false],
    ["nur Menge", { amounts: [{ amount: 2, unit: "" }] }, false],
    ["nur Einheit", { amounts: [{ amount: null, unit: "g" }] }, false],
    [
      "zweite Menge",
      {
        amounts: [
          { amount: null, unit: "" },
          { amount: 1, unit: "Dose" },
        ],
      },
      false,
    ],
    ["nur Notiz", { notes: ["gesiebt"] }, false],
    ["nur Verarbeitung", { processing: ["gewürfelt"] }, false],
    [
      "Verarbeitung als Text (Altbestand)",
      { processing: "gewürfelt" as unknown as string[] },
      false,
    ],
  ])("%s → %s", (_, over, empty) => {
    expect(isEmptyIngredient(ing(over))).toBe(empty);
  });
});

describe("isEmptyStep", () => {
  it("leer, Leerzeichen und leere Notiz zählen als leer", () => {
    expect(isEmptyStep(step())).toBe(true);
    expect(isEmptyStep(step({ step: " \n " }))).toBe(true);
    expect(isEmptyStep(step({ notes: [""] }))).toBe(true);
  });
  it("Text oder Notiz zählen als Inhalt", () => {
    expect(isEmptyStep(step({ step: "Rühren" }))).toBe(false);
    expect(isEmptyStep(step({ notes: ["länger"] }))).toBe(false);
  });
});

describe("dropEmptyRows", () => {
  it("entfernt leere Zeilen und leere Notizen, behält die übrigen Objekte", () => {
    const salz = ing({ name: "Salz", notes: ["", "fein"], processing: [""] });
    const ruehren = step({ step: "Rühren", notes: [""] });
    const recipe = {
      ingredients: [ing(), salz, ing({ name: " " })],
      steps: [step(), ruehren],
    };

    dropEmptyRows(recipe);

    expect(recipe.ingredients).toHaveLength(1);
    expect(recipe.ingredients[0]).toBe(salz);
    expect(salz.notes).toEqual(["fein"]);
    expect(salz.processing).toEqual([]);
    expect(recipe.steps).toEqual([{ step: "Rühren", section: "", notes: [] }]);
    expect(recipe.steps[0]).toBe(ruehren);
  });

  it("ohne leere Zeilen bleiben die Listen dieselben", () => {
    const recipe = { ingredients: [ing({ name: "Mehl" })], steps: [] };
    const before = recipe.ingredients;
    dropEmptyRows(recipe);
    expect(recipe.ingredients).toBe(before);
  });
});

describe("hasRows / keepsRows", () => {
  it("hasRows zählt jede Zeile wie das Backend, keepsRows nur nicht leere", () => {
    const onlyEmpty = { ingredients: [ing()], steps: [step()] };
    expect(hasRows(onlyEmpty)).toBe(true);
    expect(keepsRows(onlyEmpty)).toBe(false);
    expect(keepsRows({ ingredients: [], steps: [step({ step: "x" })] })).toBe(
      true,
    );
    expect(hasRows({ ingredients: [], steps: [] })).toBe(false);
  });
});
