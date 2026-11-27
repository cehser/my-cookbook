import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const { loadCompleteEntry, store } = vi.hoisted(() => {
  const loadCompleteEntry = vi.fn();
  return {
    loadCompleteEntry,
    store: {
      recipes: [] as unknown[],
      queuedPhotos: {} as Record<string, string>,
      loadCompleteEntry,
    },
  };
});
// Reaktiv wie Pinia: Computeds folgen `queuedPhotos` und `recipes`
vi.mock("@/store/recipeStore", async () => {
  const { reactive } = await import("vue");
  const live = reactive(store);
  return { useRecipeStore: () => live };
});
vi.mock("@/api/images", () => ({
  imageApi: {
    thumbnailUrl: (id: string) => `/t/${id}`,
    imageUrl: (id: string) => `/i/${id}`,
  },
}));

import { useRecipeHelper } from "@/composables/useRecipeHelper";
import { useRecipeStore } from "@/store/recipeStore";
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

describe("useRecipeHelper: Auffrischen nach dem Detail-Cache (W.87)", () => {
  const row: Recipe = { ...recipe({ ingredients: [] }), listOnly: true };

  /** Cache-Fassung sofort, Auffrischen erst auf `resolve` */
  function withRefresh() {
    let resolve!: (v: unknown) => void;
    const refresh = new Promise((r) => (resolve = r));
    loadCompleteEntry.mockResolvedValueOnce({
      recipe: recipe({ recipe_name: "Cache" }),
      revision: "rev-1",
      refresh,
    });
    const fresh = {
      recipe: recipe({ recipe_name: "Server" }),
      revision: "rev-2",
    };
    return { resolve: (v: unknown = fresh) => resolve(v) };
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("neuere Serverfassung ersetzt die Cache-Fassung samt Revision, Hinweis bei anderem Inhalt", async () => {
    const { resolve } = withRefresh();
    const onUpdated = vi.fn();
    const h = useRecipeHelper({ recipeId: ref(""), onUpdated });
    await h.loadRecipe(row);
    expect(h.current_recipe.value?.recipe_name).toBe("Cache");
    expect(h.loadedRevision.value).toBe("rev-1");
    expect(h.isLoaded.value).toBe(true);

    resolve();
    await vi.waitFor(() =>
      expect(h.current_recipe.value?.recipe_name).toBe("Server"),
    );
    expect(h.loadedRevision.value).toBe("rev-2");
    expect(h.isLoaded.value).toBe(true);
    expect(onUpdated).toHaveBeenCalledTimes(1);
  });

  it("neue Revision mit gleichem Inhalt: ersetzt (Basis), aber kein Hinweis", async () => {
    const { resolve } = withRefresh();
    const onUpdated = vi.fn();
    const h = useRecipeHelper({ recipeId: ref(""), onUpdated });
    await h.loadRecipe(row);

    resolve({ recipe: recipe({ recipe_name: "Cache" }), revision: "rev-2" });
    await vi.waitFor(() => expect(h.loadedRevision.value).toBe("rev-2"));
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it("nur Nährwerte bzw. Foto geändert: Hinweis", async () => {
    for (const changed of [
      { nutrition: { kcal: 400 } } as unknown as Partial<Recipe>,
      { first_image_id: "img-neu" },
    ]) {
      const { resolve } = withRefresh();
      const onUpdated = vi.fn();
      const h = useRecipeHelper({ recipeId: ref(""), onUpdated });
      await h.loadRecipe(row);
      resolve({
        recipe: recipe({ recipe_name: "Cache", ...changed }),
        revision: "rev-2",
      });
      await vi.waitFor(() => expect(onUpdated).toHaveBeenCalledTimes(1));
    }
  });

  it("gleiche Revision (null): Cache-Fassung bleibt", async () => {
    const { resolve } = withRefresh();
    const h = await setup(row);
    resolve(null);
    await Promise.resolve();
    await Promise.resolve();
    expect(h.current_recipe.value?.recipe_name).toBe("Cache");
    expect(h.loadedRevision.value).toBe("rev-1");
  });

  it("Editor mit Änderungen (`canReplace` nein): nichts ersetzt", async () => {
    const { resolve } = withRefresh();
    const canReplace = vi.fn(() => false);
    const h = useRecipeHelper({ recipeId: ref(""), canReplace });
    await h.loadRecipe(row);

    resolve();
    await vi.waitFor(() => expect(canReplace).toHaveBeenCalled());
    expect(h.current_recipe.value?.recipe_name).toBe("Cache");
    expect(h.loadedRevision.value).toBe("rev-1");
    expect(h.isLoaded.value).toBe(true);
  });

  it("inzwischen ein anderes Rezept geladen (`loadSeq`): spätes Auffrischen überschreibt nicht", async () => {
    const { resolve } = withRefresh();
    const h = await setup(row);
    loadCompleteEntry.mockResolvedValueOnce({
      recipe: recipe({ recipe_uuid: "r2", recipe_name: "Anderes" }),
      revision: "rev-r2",
    });
    await h.loadRecipe({ ...row, recipe_uuid: "r2" });

    resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(h.current_recipe.value?.recipe_name).toBe("Anderes");
    expect(h.loadedRevision.value).toBe("rev-r2");
  });
});

describe("useRecipeHelper: Bild (Vorrang, 12.8)", () => {
  const store = useRecipeStore() as unknown as {
    recipes: Recipe[];
    queuedPhotos: Record<string, string>;
  };
  beforeEach(() => {
    vi.clearAllMocks();
    store.recipes = [];
    store.queuedPhotos = {};
    loadCompleteEntry.mockImplementation(async (r: Recipe) => ({
      recipe: r,
      revision: null,
    }));
  });

  const linked = (over: Partial<Recipe> = {}) =>
    recipe({
      first_image_id: "img-1",
      imageurl: "https://x.test/a.jpg",
      ...over,
    });

  it("Karte und Kopf: vorgemerktes Foto vor Serverfoto vor verlinktem Bild", async () => {
    const h = await setup(linked());
    expect(h.recipeThumbnailSrc(linked())).toBe("/t/img-1");
    expect(h.own_picture_src.value).toBe("/i/img-1");

    store.queuedPhotos = { r1: "blob:queued" };
    expect(h.recipeThumbnailSrc(linked())).toBe("blob:queued");
    expect(h.own_picture_src.value).toBe("blob:queued");

    store.queuedPhotos = {};
    expect(h.recipeThumbnailSrc(linked({ first_image_id: undefined }))).toBe(
      "https://x.test/a.jpg",
    );
  });

  it("vorgemerktes Entfernen: Platzhalter (leer), auch über Serverfoto", async () => {
    store.queuedPhotos = { r1: "" };
    const h = await setup(linked());
    expect(h.recipeThumbnailSrc(linked())).toBe("");
    expect(h.own_picture_src.value).toBe("");
    expect(h.recipePictureSrc(linked())).toMatch(/placeholder-image\.png$/);
  });

  it("nach dem Upload: Kopf zeigt die Bild-ID der Listenzeile statt der alten Kopie", async () => {
    store.recipes = [linked()];
    const h = await setup(linked());
    expect(h.own_picture_src.value).toBe("/i/img-1");
    // Upload setzt die neue ID nur an der Listenzeile (`uploadQueuedImages`)
    store.recipes[0].first_image_id = "img-neu";
    expect(h.own_picture_src.value).toBe("/i/img-neu");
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
