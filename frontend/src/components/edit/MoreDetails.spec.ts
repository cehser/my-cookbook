import { afterEach, describe, expect, it } from "vitest";
import { reactive } from "vue";
import { mount, type VueWrapper } from "@vue/test-utils";
import MoreDetails from "./MoreDetails.vue";
import type { Recipe } from "@/types/recipe";

const mounted: VueWrapper[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

function setup(extra: Partial<Recipe> = {}) {
  const recipe = reactive<Recipe>({
    recipe_uuid: "r1",
    recipe_name: "Test",
    lastUpdated: "",
    ingredients: [],
    steps: [],
    sections: [],
    ...extra,
  });
  const w = mount(MoreDetails, { props: { recipe } });
  mounted.push(w);
  return { recipe, w };
}

describe("MoreDetails: Zeiten in Minuten (U.20)", () => {
  it("Zahlfelder mit Minuten, Eingabe als ganze Zahl, leer = null", async () => {
    const { recipe, w } = setup({ bake_time: 45 });
    const bake = w.find<HTMLInputElement>("#v2-bake_time");
    expect(bake.attributes("type")).toBe("number");
    expect(bake.element.value).toBe("45");
    expect(w.find("label[for=v2-bake_time]").text()).toBe("Backzeit (Min.)");

    await bake.setValue("90");
    expect(recipe.bake_time).toBe(90);
    await bake.setValue("");
    expect(recipe.bake_time).toBeNull();
  });

  it("ab 60 Minuten zeigt ein Hinweis Stunden und Minuten", async () => {
    const { w } = setup({ total_time: 45 });
    expect(w.find("#v2-total_time-hint").exists()).toBe(false);

    await w.find("#v2-total_time").setValue("90");
    expect(w.find("#v2-total_time-hint").text()).toBe("= 1 Std. 30 Min.");
    expect(w.find("#v2-total_time").attributes("aria-describedby")).toBe(
      "v2-total_time-hint",
    );
  });
});
