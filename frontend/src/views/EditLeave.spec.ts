import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOMWrapper, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import { RouterView, createMemoryHistory, createRouter } from "vue-router";
import type { Recipe } from "@/types/recipe";

// Verlassen-Sheet mit echtem Router und echtem AppConfirmHost (Fallstrick
// U.5): Der Host bricht bei jedem Routenwechsel offene Rückfragen ab
// (`beforeEach`). Die Rückfrage im Leave-Guard läuft davor, darf also nicht
// sofort schließen, und nach der Antwort geht die Navigation ohne zweite
// Rückfrage weiter.

const { store } = vi.hoisted(() => ({
  store: {
    settings: { role: "editor" },
    recipes: [],
    listRevisions: {} as Record<string, string>,
    setRecipe: vi.fn(),
    localStatus: () => null,
  },
}));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("@/composables/useRecipeHelper", () => ({
  useRecipeHelper: () => ({
    current_recipe: ref<Recipe>({
      recipe_uuid: "r1",
      recipe_name: "Apfelkuchen",
      ingredients: [],
      steps: [],
      sections: [],
      lastUpdated: "",
    }),
    isLoaded: ref(true),
    loadedRevision: ref("rev-1"),
    loadFailed: ref(false),
    do_recalc: ref(false),
    selected: ref(0),
    picture_src: ref(""),
    own_picture_src: ref(""),
    setYieldsUnit: vi.fn(),
    setYieldsValue: vi.fn(),
    loadRecipe: vi.fn(),
  }),
}));
vi.mock("@/composables/useEditHistory", () => ({
  useEditHistory: (
    _s: unknown,
    _l: unknown,
    opts: { onLoaded?: () => void },
  ) => {
    queueMicrotask(() => opts.onLoaded?.());
    return {
      undo: vi.fn(),
      redo: vi.fn(),
      canUndo: ref(false),
      canRedo: ref(false),
      reset: vi.fn(),
    };
  },
}));
vi.mock("sortablejs", () => ({
  default: { create: () => ({ destroy() {} }) },
}));

import { ConflictError } from "@/api/client";
import type { RecipeDetail } from "@/api/recipes";
import AppConfirmHost from "@/components/common/AppConfirmHost.vue";
import EditView from "./Edit.vue";

const wrappers: { unmount: () => void }[] = [];
const body = () => new DOMWrapper(document.body);
const dialogs = () => document.querySelectorAll("[role=dialog]").length;

async function setup(before: string[] = []) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", component: { template: "<div>Home</div>" } },
      { path: "/search", component: { template: "<div>Suche</div>" } },
      { path: "/favorites", component: { template: "<div>Favoriten</div>" } },
      { path: "/edit/:id", component: EditView, props: true },
    ],
  });
  const Root = defineComponent({
    setup: () => () => [h(RouterView), h(AppConfirmHost)],
  });
  const w = mount(Root, {
    attachTo: document.body,
    global: {
      plugins: [router],
      stubs: {
        SectionCard: true,
        RecipeDisplay: true,
        SourceImages: true,
        BModal: true,
        TagPicker: true,
      },
    },
  });
  wrappers.push(w);
  for (const path of before) await router.push(path);
  await router.push("/edit/r1");
  await flushPromises();
  return { router, w };
}

async function editTitle() {
  await body().find("#v2-name").setValue("Birnenkuchen");
  await flushPromises();
}

function clickAction(label: string) {
  const btn = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[role=dialog] button"),
  ).find((b) => b.textContent?.trim() === label);
  btn!.click();
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
});
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  document.body.innerHTML = "";
});

describe("Edit: Verlassen mit echtem Router", () => {
  it("ohne Änderungen: navigiert ohne Rückfrage", async () => {
    const { router } = await setup();
    await router.push("/");
    expect(router.currentRoute.value.path).toBe("/");
    expect(dialogs()).toBe(0);
  });

  it("Sheet bleibt während des Guards offen; Verwerfen setzt die Navigation fort", async () => {
    const { router } = await setup();
    await editTitle();

    const nav = router.push("/");
    await flushPromises();
    expect(dialogs()).toBe(1);
    expect(router.currentRoute.value.path).toBe("/edit/r1");

    clickAction("Verwerfen");
    await nav;
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/");
    expect(dialogs()).toBe(0);
    expect(localStorage.getItem("draft:r1")).toBeNull();
  });

  it("Speichern: speichert einmal und navigiert, keine zweite Rückfrage", async () => {
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const { router } = await setup();
    await editTitle();

    const nav = router.push("/");
    await flushPromises();
    clickAction("Speichern");
    await nav;
    await flushPromises();
    expect(store.setRecipe).toHaveBeenCalledOnce();
    expect(router.currentRoute.value.path).toBe("/");
    expect(dialogs()).toBe(0);
  });

  it("Speichern mit 409 (12.4): bleibt im Editor, das Konflikt-Sheet übernimmt", async () => {
    const current = {
      id: "r1",
      recipe_name: "Apfelkuchen",
      data: {},
      tags: [],
      revision: "rev-fremd",
    } as unknown as RecipeDetail;
    store.setRecipe.mockResolvedValue({
      status: "failed",
      error: new ConflictError(null, current),
    });
    const { router } = await setup();
    await editTitle();

    const nav = router.push("/");
    await flushPromises();
    clickAction("Speichern");
    await nav;
    await flushPromises();

    expect(router.currentRoute.value.path).toBe("/edit/r1");
    // Genau eine Rückfrage offen: das Konflikt-Sheet, nicht abgebrochen
    expect(dialogs()).toBe(1);
    expect(body().text()).toContain("„Birnenkuchen“ wurde inzwischen geändert");
    clickAction("Abbrechen");
    await flushPromises();
    expect(dialogs()).toBe(0);
    expect(router.currentRoute.value.path).toBe("/edit/r1");
  });

  it("Weiter bearbeiten: bleibt im Editor", async () => {
    const { router } = await setup();
    await editTitle();

    const nav = router.push("/");
    await flushPromises();
    clickAction("Weiter bearbeiten");
    await nav;
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/edit/r1");
    expect(dialogs()).toBe(0);
  });

  it("zweite Navigation bei offenem Sheet: ein Sheet, die Antwort führt die letzte aus", async () => {
    const { router } = await setup();
    await editTitle();

    const first = router.push("/search");
    await flushPromises();
    const second = router.push("/favorites");
    await flushPromises();
    // dasselbe Sheet bleibt offen, kein zweites
    expect(dialogs()).toBe(1);
    expect(router.currentRoute.value.path).toBe("/edit/r1");

    clickAction("Verwerfen");
    await Promise.all([first, second]);
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/favorites");
    expect(dialogs()).toBe(0);
    expect(localStorage.getItem("draft:r1")).toBeNull();
  });

  it("zweite Navigation, dann Speichern: speichert einmal, folgt der letzten", async () => {
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const { router } = await setup();
    await editTitle();

    const first = router.push("/search");
    await flushPromises();
    const second = router.push("/favorites");
    await flushPromises();
    clickAction("Speichern");
    await Promise.all([first, second]);
    await flushPromises();
    expect(store.setRecipe).toHaveBeenCalledOnce();
    expect(router.currentRoute.value.path).toBe("/favorites");
  });

  it("zweimal Zurück bei offenem Sheet: Weiter bearbeiten bleibt, Verwerfen geht zurück", async () => {
    const { router } = await setup(["/", "/search"]);
    await editTitle();

    router.back();
    await flushPromises();
    router.back();
    await flushPromises();
    expect(dialogs()).toBe(1);

    clickAction("Weiter bearbeiten");
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/edit/r1");
    expect(dialogs()).toBe(0);

    router.back();
    await flushPromises();
    router.back();
    await flushPromises();
    expect(dialogs()).toBe(1);
    clickAction("Verwerfen");
    await flushPromises();
    expect(router.currentRoute.value.path).not.toBe("/edit/r1");
    expect(dialogs()).toBe(0);
  });
});
