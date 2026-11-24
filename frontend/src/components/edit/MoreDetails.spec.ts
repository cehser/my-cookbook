import { afterEach, describe, expect, it } from "vitest";
import { nextTick, reactive } from "vue";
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
  it("Minuten als Text mit Parser, leer = null", async () => {
    const { recipe, w } = setup({ bake_time: 45 });
    const bake = w.find<HTMLInputElement>("#v2-bake_time");
    expect(bake.attributes("inputmode")).toBe("numeric");
    expect(bake.element.value).toBe("45");
    expect(w.find("label[for=v2-bake_time]").text()).toBe("Backzeit (Min.)");

    await bake.setValue("90");
    expect(recipe.bake_time).toBe(90);
    await bake.setValue("1:30");
    expect(recipe.bake_time).toBe(90);
    await bake.setValue("1,5 h");
    expect(recipe.bake_time).toBe(90);
    await bake.setValue("");
    expect(recipe.bake_time).toBeNull();
  });

  it.each(["-5", "abc", "1,5"])(
    "„%s“: rot mit Hinweis, Modell bleibt",
    async (text) => {
      const { recipe, w } = setup({ bake_time: 45 });
      const bake = w.find("#v2-bake_time");
      await bake.setValue(text);
      expect(recipe.bake_time).toBe(45);
      expect(bake.classes()).toContain("is-invalid");
      expect(bake.attributes("aria-invalid")).toBe("true");
      expect(w.find("#v2-bake_time-hint").text()).toBe(
        "Minuten als Zahl, z. B. 90 oder 1:30",
      );
      expect(bake.attributes("aria-describedby")).toBe("v2-bake_time-hint");

      await bake.setValue("50");
      expect(recipe.bake_time).toBe(50);
      expect(bake.attributes("aria-invalid")).toBeUndefined();
    },
  );

  it("Platzhalter mit „z. B.“, nicht mit Werten verwechselbar (W.64)", () => {
    const { w } = setup({ bake_time: 45 });
    const placeholders = ["prep", "cook", "bake", "total"].map((k) =>
      w.find(`#v2-${k}_time`).attributes("placeholder"),
    );
    expect(placeholders).toEqual([
      "z. B. 15",
      "z. B. 30",
      "z. B. 45",
      "z. B. 90",
    ]);
  });

  it("Änderung von außen (Rückgängig) setzt Feld und Fehler zurück", async () => {
    const { recipe, w } = setup({ cook_time: 20 });
    const cook = w.find<HTMLInputElement>("#v2-cook_time");
    await cook.setValue("x");
    recipe.cook_time = 30;
    await nextTick();
    expect(cook.element.value).toBe("30");
    expect(cook.attributes("aria-invalid")).toBeUndefined();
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
