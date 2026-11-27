import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { ref } from "vue";
import type { Recipe } from "@/types/recipe";
import type { CompleteEntry } from "@/store/recipeDetails";

/**
 * Editor nach dem Auffrischen (W.87 Nacharbeit 1), mit echtem
 * `useRecipeHelper` und echtem `useEditHistory`: Der Detail-Cache (rev-1)
 * erscheint sofort, die API liefert im Hintergrund rev-2. Ohne Änderungen
 * fasst der Editor den Stand neu (Basis rev-2), mit Änderungen bleibt die
 * Basis rev-1, sonst überginge ein Speichern die fremde Änderung.
 */

const { store, toast, router, idb } = vi.hoisted(() => ({
  store: {
    settings: { role: "editor" },
    canEdit: true,
    recipes: [] as Recipe[],
    userSub: "user-a" as string | null,
    listRevisions: {} as Record<string, string>,
    queuedPhotos: {} as Record<string, string>,
    updateStates: {} as Record<string, unknown>,
    loadCompleteEntry: vi.fn(),
    setRecipe: vi.fn(),
    uploadQueuedImages: vi.fn(),
    localStatus: (() => null) as (id: string) => null,
    updateReason: () => "",
  },
  toast: vi.fn(() => ({ hide: vi.fn(), closed: new Promise(() => {}) })),
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn() },
  idb: new Map<string, unknown>(),
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => structuredClone(idb.get(key))),
  set: vi.fn(async (key: string, value: unknown) => {
    idb.set(key, structuredClone(value));
  }),
  del: vi.fn(async (key: string) => {
    idb.delete(key);
  }),
  keys: vi.fn(async () => [...idb.keys()]),
}));
vi.mock("@/store/recipeStore", async () => {
  const { reactive } = await import("vue");
  const live = reactive(store);
  return { useRecipeStore: () => live };
});
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ choose: vi.fn(), confirm: vi.fn() }),
}));
vi.mock("@/composables/useSessionSub", () => ({
  useSessionSub: () => ref("user-a"),
}));
vi.mock("sortablejs", () => ({
  default: { create: () => ({ destroy() {} }) },
}));
vi.mock("vue-router", () => ({
  useRouter: () => router,
  useRoute: () => ({ query: {} }),
  onBeforeRouteLeave: vi.fn(),
}));

import EditView from "./Edit.vue";

const ROW = {
  recipe_uuid: "r1",
  recipe_name: "Apfelkuchen",
  ingredients: [],
  steps: [],
  sections: [{ section: "" }],
  listOnly: true,
} as unknown as Recipe;

const version = (name: string): Recipe =>
  ({
    recipe_uuid: "r1",
    recipe_name: name,
    ingredients: [{ name: "Mehl", amounts: [], section: "" }],
    steps: [{ step: "Backen", section: "" }],
    sections: [{ section: "" }],
  }) as unknown as Recipe;

const wrappers: VueWrapper[] = [];
let refresh: (entry: CompleteEntry | null) => void;

async function open() {
  store.recipes = [structuredClone(ROW)];
  store.loadCompleteEntry.mockResolvedValue({
    recipe: version("Aus dem Cache"),
    revision: "rev-1",
    refresh: new Promise<CompleteEntry | null>((r) => (refresh = r)),
  });
  const w = mount(EditView, {
    props: { id: "r1" },
    global: {
      stubs: {
        RecipeDisplay: true,
        SourceImages: true,
        BModal: true,
        TagPicker: true,
      },
    },
  });
  wrappers.push(w);
  await flushPromises();
  return w;
}

type Vm = { current_recipe: Recipe };
const recipeOf = (w: VueWrapper) => (w.vm as unknown as Vm).current_recipe;

async function saveWithTitle(w: VueWrapper, title: string) {
  recipeOf(w).recipe_name = title;
  await flushPromises();
  await w.find(".edit-save").trigger("click");
  await flushPromises();
}

/** Bedingung des gesendeten PUT (`store.setRecipe(rezept, bedingung)`) */
const sentBase = () =>
  (store.setRecipe.mock.calls[0]?.[1] as { baseRevision?: string | null })
    ?.baseRevision;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  idb.clear();
  store.setRecipe.mockResolvedValue({ status: "saved" });
});
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
});

describe("Edit: Auffrischen nach dem Detail-Cache (W.87 Nacharbeit 1)", () => {
  it("ohne Änderungen: Stand und Basis rev-2, Hinweis, Speichern sendet base_revision rev-2", async () => {
    const w = await open();
    expect(recipeOf(w).recipe_name).toBe("Aus dem Cache");

    refresh({ recipe: version("Vom Server"), revision: "rev-2" });
    await flushPromises();

    expect(recipeOf(w).recipe_name).toBe("Vom Server");
    expect(toast).toHaveBeenCalledWith("Rezept wurde aktualisiert.", "info");
    // Neu gefasst: ohne Änderungen nichts zu speichern
    expect(w.find(".edit-save").attributes("disabled")).toBeDefined();

    await saveWithTitle(w, "Mein Titel");
    expect(store.setRecipe).toHaveBeenCalledOnce();
    expect(sentBase()).toBe("rev-2");
  });

  it("Gegenprobe mit Änderung: nichts ersetzt, Speichern sendet base_revision rev-1", async () => {
    const w = await open();
    recipeOf(w).recipe_name = "Meine Änderung";
    await flushPromises();

    refresh({ recipe: version("Vom Server"), revision: "rev-2" });
    await flushPromises();

    expect(recipeOf(w).recipe_name).toBe("Meine Änderung");
    expect(toast).not.toHaveBeenCalledWith(
      "Rezept wurde aktualisiert.",
      "info",
    );
    await w.find(".edit-save").trigger("click");
    await flushPromises();
    expect(store.setRecipe).toHaveBeenCalledOnce();
    expect(sentBase()).toBe("rev-1");
  });

  it("Gegenprobe ohne Auffrischen: Basis bleibt rev-1", async () => {
    const w = await open();
    refresh(null);
    await flushPromises();

    await saveWithTitle(w, "Mein Titel");
    expect(sentBase()).toBe("rev-1");
    expect(toast).not.toHaveBeenCalledWith(
      "Rezept wurde aktualisiert.",
      "info",
    );
  });
});
