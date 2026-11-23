import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { Recipe } from "@/types/recipe";

/** Suche und Favoriten: Seitenstruktur (X-09) und Tag-Filter als Knöpfe. */

const store = vi.hoisted(() => ({
  recipes: [] as Recipe[],
  favorites: [] as string[],
}));
vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/composables/useRecipeDelete", () => ({
  useRecipeDelete: () => ({ deleteRecipe: vi.fn() }),
}));

import SearchView from "./SearchView.vue";
import FavoritesView from "./FavoritesView.vue";

const recipes = [
  { recipe_uuid: "r1", recipe_name: "Apfelkuchen", tags: ["kuchen", "Herbst"] },
  { recipe_uuid: "r2", recipe_name: "Lasagne", tags: ["Pasta", "Kuchen"] },
] as unknown as Recipe[];

const stubs = { RecipeGrid: true };
let wrapper: ReturnType<typeof mount> | null = null;

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  store.recipes = [];
  store.favorites = [];
});

describe("SearchView", () => {
  it("ein verborgenes h1, Ergebniszahl als h2", async () => {
    store.recipes = recipes;
    wrapper = mount(SearchView, { global: { stubs } });
    expect(wrapper.findAll("h1").map((h) => h.text())).toEqual(["Suche"]);
    expect(wrapper.find("input").attributes("aria-label")).toBe(
      "Rezepte suchen",
    );

    await wrapper.find("input").setValue("a");
    expect(wrapper.find("h2").text()).toBe("2 Ergebnisse");
  });

  it("Tag-Filter als Knöpfe mit aria-pressed, Liste aus collectTags", async () => {
    store.recipes = recipes;
    wrapper = mount(SearchView, { global: { stubs } });
    const chips = wrapper.findAll("[aria-label='Tags'] button");
    expect(chips.map((c) => c.text())).toEqual([
      "Herbst",
      "kuchen",
      "Kuchen",
      "Pasta",
    ]);
    expect(chips[0]!.attributes("aria-pressed")).toBe("false");
    await chips[0]!.trigger("click");
    expect(chips[0]!.attributes("aria-pressed")).toBe("true");
  });
});

describe("FavoritesView", () => {
  it.each([
    ["mit Favoriten", ["r1"]],
    ["leer", []],
  ])("%s: ein verborgenes h1", (_, favorites) => {
    store.recipes = recipes;
    store.favorites = favorites;
    wrapper = mount(FavoritesView, { global: { stubs } });
    expect(wrapper.findAll("h1").map((h) => h.text())).toEqual(["Favoriten"]);
    expect(wrapper.find("h2").exists()).toBe(favorites.length > 0);
  });
});
