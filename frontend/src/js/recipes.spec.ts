import { describe, expect, it } from "vitest";
import { initRecipe } from "./recipes";
import type { Ingredient } from "@/types/recipe";

const ing = (name: string, section?: string) =>
  ({ name, amounts: [{ amount: 1, unit: "" }], section }) as Ingredient;

describe("initRecipe: Abschnitte (KI-Import, YAML; U.19)", () => {
  it("verwaiste vorne in der Reihenfolge des ersten Auftretens (D15)", () => {
    const r = initRecipe({
      sections: [{ section: "Ragù" }],
      ingredients: [ing("Hack", "Ragù"), ing("Milch", "Béchamel"), ing("Salz")],
      steps: [{ step: "Schichten", section: "Schichten" }],
    });
    expect(r.sections.map((s) => s.section)).toEqual([
      "Béchamel",
      "",
      "Schichten",
      "Ragù",
    ]);
    expect(r.ingredients[2]!.section).toBe("");
  });

  it("ohne Angabe: Abschnitte aus den Einträgen, kein leerer daneben", () => {
    expect(initRecipe({ ingredients: [ing("Mehl", "Teig")] }).sections).toEqual(
      [{ section: "Teig" }],
    );
    expect(initRecipe({}).sections).toEqual([{ section: "" }]);
  });
});
