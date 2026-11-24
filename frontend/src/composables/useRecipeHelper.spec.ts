import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const { loadCompleteEntry } = vi.hoisted(() => ({
  loadCompleteEntry: vi.fn(),
}));
vi.mock("@/store/recipeStore", () => ({
  useRecipeStore: () => ({ recipes: [], loadCompleteEntry }),
}));
vi.mock("@/api/images", () => ({
  imageApi: {
    thumbnailUrl: (id: string) => `/t/${id}`,
    imageUrl: (id: string) => `/i/${id}`,
  },
}));

import { useRecipeHelper } from "@/composables/useRecipeHelper";
import type { Recipe } from "@/types/recipe";

function recipe(over: Partial<Recipe> = {}): Recipe {
  return {
    recipe_uuid: "r1",
    recipe_name: "Test",
    lastUpdated: "",
    ingredients: [
      { name: "Mehl", amounts: [{ amount: 200, unit: "g" }], section: "" },
      { name: "Milch", amounts: [{ amount: 0.5, unit: "l" }], section: "" },
      { name: "Salz", amounts: [{ amount: null, unit: "Prise" }], section: "" },
      { name: "Ei", amounts: [], section: "" },
    ],
    steps: [],
    sections: [{ section: "" }],
    yields: [{ unit: "Portionen", value: 4 }],
    ...over,
  };
}

async function setup(r: Recipe) {
  const h = useRecipeHelper({ recipeId: ref("") });
  await h.loadRecipe(r);
  return h;
}

function amountOf(h: Awaited<ReturnType<typeof setup>>, index: number) {
  return h.current_recipe.value!.ingredients[index].amounts[0]?.amount;
}

describe("useRecipeHelper: Laden", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadCompleteEntry.mockImplementation(async (r: Recipe) => ({
      recipe: r,
      revision: null,
    }));
  });

  it("Listenzeile wird durch die vollständige Fassung ersetzt", async () => {
    const row: Recipe = { ...recipe({ ingredients: [] }), listOnly: true };
    loadCompleteEntry.mockResolvedValueOnce({
      recipe: recipe({ recipe_name: "Voll" }),
      revision: "rev-voll",
    });

    const h = await setup(row);

    expect(loadCompleteEntry).toHaveBeenCalledWith(row);
    expect(h.loadFailed.value).toBe(false);
    // Revision neben dem Rezept, nie daran (12.4, O16)
    expect(h.loadedRevision.value).toBe("rev-voll");
    expect(h.current_recipe.value).not.toHaveProperty("revision");
    expect(h.current_recipe.value?.listOnly).toBeUndefined();
    expect(h.current_recipe.value?.ingredients).toHaveLength(4);
  });

  it("nicht ladbar: loadFailed, Listenzeile bleibt gekennzeichnet", async () => {
    const row: Recipe = { ...recipe({ ingredients: [] }), listOnly: true };
    loadCompleteEntry.mockResolvedValueOnce(null);

    const h = await setup(row);

    expect(h.loadFailed.value).toBe(true);
    expect(h.loadedRevision.value).toBeNull();
    expect(h.isLoaded.value).toBe(true);
    expect(h.current_recipe.value?.listOnly).toBe(true);
  });
});

describe("useRecipeHelper: Skalierung", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadCompleteEntry.mockImplementation(async (r: Recipe) => ({
      recipe: r,
      revision: null,
    }));
  });

  it("skaliert Mengen linear mit der Portionszahl", async () => {
    const h = await setup(recipe());
    h.setYieldsValue(8);
    expect(amountOf(h, 0)).toBe(400);
    expect(amountOf(h, 1)).toBe(1);
    expect(h.yields_value.value).toBe(8);
  });

  it("skaliert herunter und liefert Dezimalbrüche", async () => {
    const h = await setup(recipe());
    h.setYieldsValue(3);
    expect(amountOf(h, 0)).toBe(150);
    h.setYieldsValue(1);
    expect(amountOf(h, 0)).toBeCloseTo(50);
    expect(amountOf(h, 1)).toBeCloseTo(0.125);
  });

  it("lässt Einheiten unverändert (keine Umrechnung)", async () => {
    const h = await setup(recipe());
    h.setYieldsValue(40);
    const ing = h.current_recipe.value!.ingredients;
    expect(ing[0].amounts[0]).toEqual({ amount: 2000, unit: "g" });
    expect(ing[1].amounts[0].unit).toBe("l");
  });

  it("überspringt Zutaten ohne Menge (null, leer)", async () => {
    const h = await setup(recipe());
    h.setYieldsValue(8);
    const ing = h.current_recipe.value!.ingredients;
    expect(ing[2].amounts[0].amount).toBeNull();
    expect(ing[3].amounts).toEqual([]);
  });

  it("skaliert nur die erste Menge einer Zutat", async () => {
    const h = await setup(
      recipe({
        ingredients: [
          {
            name: "Zucker",
            amounts: [
              { amount: 100, unit: "g" },
              { amount: 5, unit: "EL" },
            ],
            section: "",
          },
        ],
      }),
    );
    h.setYieldsValue(8);
    const a = h.current_recipe.value!.ingredients[0].amounts;
    expect(a[0].amount).toBe(200);
    expect(a[1].amount).toBe(5);
  });

  it("nutzt recalc_exp als Exponenten", async () => {
    const h = await setup(recipe({ recalc_exp: 0.5 }));
    h.setYieldsValue(16);
    // 200 * 16^0.5 / 4^0.5 = 400
    expect(amountOf(h, 0)).toBeCloseTo(400);
  });

  it("rechnet nicht, wenn do_recalc aus ist", async () => {
    const h = await setup(recipe());
    h.do_recalc.value = false;
    h.setYieldsValue(8);
    expect(h.yields_value.value).toBe(8);
    expect(amountOf(h, 0)).toBe(200);
  });

  it("ignoriert Portionszahlen <= 0", async () => {
    const h = await setup(recipe());
    h.setYieldsValue(0);
    h.setYieldsValue(-2);
    expect(h.yields_value.value).toBe(4);
    expect(amountOf(h, 0)).toBe(200);
  });

  it("ohne yields: Einheit allein tut nichts, Standardwerte", async () => {
    const h = await setup(recipe({ yields: undefined }));
    h.setYieldsUnit("Stück");
    expect(h.yields_value.value).toBe(1);
    expect(h.yields_unit.value).toBe("Portionen");
    expect(h.current_recipe.value!.yields).toBeUndefined();
  });

  it("ohne yields: eine Anzahl legt die Angabe an, ohne umzurechnen", async () => {
    const h = await setup(recipe({ yields: undefined }));
    h.setYieldsValue(8, "Stück");
    expect(h.current_recipe.value!.yields).toEqual([
      { unit: "Stück", value: 8 },
    ]);
    expect(amountOf(h, 0)).toBe(200);

    const g = await setup(recipe({ yields: undefined }));
    g.setYieldsValue(2);
    expect(g.current_recipe.value!.yields).toEqual([
      { unit: "Portionen", value: 2 },
    ]);
  });

  it("null entfernt die Angabe (leeres Feld), ohne umzurechnen", async () => {
    const h = await setup(recipe());
    h.setYieldsValue(null);
    expect(h.current_recipe.value!.yields).toBeUndefined();
    expect(amountOf(h, 0)).toBe(200);
  });

  it("setzt die Einheit der Portionen", async () => {
    const h = await setup(recipe());
    h.setYieldsUnit("Stück");
    expect(h.yields_unit.value).toBe("Stück");
  });

  it("verändert das übergebene Rezept nicht (arbeitet auf Kopie)", async () => {
    const r = recipe();
    const h = await setup(r);
    h.setYieldsValue(8);
    expect(r.ingredients[0].amounts[0].amount).toBe(200);
    expect(r.yields![0].value).toBe(4);
  });
});

describe("useRecipeHelper: swapElements", () => {
  it("tauscht zwei Elemente", () => {
    const h = useRecipeHelper({ recipeId: ref("") });
    const a = [1, 2, 3];
    h.swapElements(a, 0, 2);
    expect(a).toEqual([3, 2, 1]);
  });
});
