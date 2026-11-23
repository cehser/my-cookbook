import { afterEach, describe, expect, it, vi } from "vitest";
import { DOMWrapper, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import type { Recipe } from "@/types/recipe";

const { store } = vi.hoisted(() => ({
  store: { recipes: [] as Recipe[] },
}));
vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));

import TagPicker from "./TagPicker.vue";

const wrappers: { unmount: () => void }[] = [];
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  document.body.innerHTML = "";
});

const body = () => new DOMWrapper(document.body);

async function render(initial: string[] = []) {
  store.recipes = [
    { tags: ["Weihnachten", "Pasta"] },
    { tags: ["Weihnachtsplätzchen", "Kuchen"] },
  ] as Recipe[];
  const open = ref(true);
  const selected = ref<string[]>(initial);
  const Host = defineComponent({
    setup: () => () =>
      h(TagPicker, {
        open: open.value,
        "onUpdate:open": (v: boolean) => (open.value = v),
        selected: selected.value,
        "onUpdate:selected": (v: string[]) => (selected.value = v),
      }),
  });
  const w = mount(Host, { attachTo: document.body });
  wrappers.push(w);
  await flushPromises();
  return { open, selected };
}

const options = () =>
  body()
    .findAll("[role=checkbox]")
    .map((o) => ({
      text: o.text(),
      checked: o.attributes("aria-checked") === "true",
    }));

async function search(text: string) {
  await body().find("input[type=search]").setValue(text);
}

describe("TagPicker", () => {
  it("zeigt alle Tags alphabetisch, ausgewählte oben mit Häkchen", async () => {
    await render(["Pasta"]);
    expect(options()).toEqual([
      { text: "Pasta", checked: true },
      { text: "Kuchen", checked: false },
      { text: "Weihnachten", checked: false },
      { text: "Weihnachtsplätzchen", checked: false },
    ]);
  });

  it("Fokus liegt beim Öffnen im Suchfeld", async () => {
    await render();
    expect(document.activeElement).toBe(
      body().find("input[type=search]").element,
    );
  });

  it("Suche filtert ohne Rücksicht auf die Schreibung", async () => {
    await render();
    await search("WEIH");
    expect(options().map((o) => o.text)).toEqual([
      "Weihnachten",
      "Weihnachtsplätzchen",
    ]);
    // Teiltreffer: „neu anlegen“ wird angeboten
    expect(body().text()).toContain("„WEIH“ als neuen Tag anlegen");
  });

  it("Häkchen setzen und wieder entfernen", async () => {
    const { selected } = await render();
    await body().findAll("[role=checkbox]")[0]!.trigger("click");
    expect(selected.value).toEqual(["Kuchen"]);
    await body().findAll("[role=checkbox]")[0]!.trigger("click");
    expect(selected.value).toEqual([]);
  });

  it("neu anlegen per Knopf", async () => {
    const { selected } = await render();
    await search("Ostern");
    await body().find(".tag-new").trigger("click");
    expect(selected.value).toEqual(["Ostern"]);
    expect(
      (body().find("input[type=search]").element as HTMLInputElement).value,
    ).toBe("");
  });

  it("gleicher Name anders geschrieben: kein „neu anlegen“, vorhandene Schreibweise", async () => {
    const { selected } = await render();
    await search("weihnachten");
    expect(body().find(".tag-new").exists()).toBe(false);
    await body().find("input[type=search]").trigger("keydown.enter");
    expect(selected.value).toEqual(["Weihnachten"]);

    // Teiltreffer ohne gleichen Namen: Enter legt neu an, nicht den Treffer
    await search("weih");
    await body().find("input[type=search]").trigger("keydown.enter");
    expect(selected.value).toEqual(["Weihnachten", "weih"]);
  });

  it("Enter legt einen neuen Tag an", async () => {
    const { selected } = await render(["Pasta"]);
    await search("Ostern");
    await body().find("input[type=search]").trigger("keydown.enter");
    expect(selected.value).toEqual(["Pasta", "Ostern"]);
  });

  it("Chip ✕ entfernt, Fertig schließt", async () => {
    const { selected, open } = await render(["Pasta", "Kuchen"]);
    await body().find("[aria-label='Tag Pasta entfernen']").trigger("click");
    expect(selected.value).toEqual(["Kuchen"]);
    await body().find(".tag-done").trigger("click");
    expect(open.value).toBe(false);
  });
});
