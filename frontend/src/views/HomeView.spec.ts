import { afterEach, describe, expect, it, vi } from "vitest";
import { DOMWrapper, mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref } from "vue";
import { canEdit } from "@/auth/role";
import type { Recipe } from "@/types/recipe";
import type { Settings } from "@/types/settings";

const store = vi.hoisted(() => ({
  settings: {} as Settings,
  canEdit: false,
  recipes: [] as Recipe[],
  favorites: [] as string[],
  appendRecipe: vi.fn(),
}));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/store/uiStore", () => ({
  useUIStore: () => ({
    restoreUIState: vi.fn(),
    gallerySortBy: "name-asc",
    galleryScrollPosition: 0,
    setGalleryScrollPosition: vi.fn(),
    setGallerySortBy: vi.fn(),
  }),
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("@/composables/useRecipeHelper", () => ({
  useRecipeHelper: () => ({ recipeThumbnailSrc: () => "" }),
}));
vi.mock("@/composables/useRecentRecipes", () => ({
  useRecentRecipes: () => ({ recentUuids: ref([]) }),
}));
vi.mock("@/composables/useDraftIndex", () => ({
  useDraftIndex: () => ({ hasDraft: () => false, refresh: vi.fn() }),
}));
vi.mock("@/composables/useRecipeDelete", () => ({
  useRecipeDelete: () => ({ deleteRecipe: vi.fn() }),
}));

import HomeView from "./HomeView.vue";

function render(role: string) {
  store.settings = { role };
  store.canEdit = canEdit(role);
  return mount(HomeView, {
    global: {
      stubs: {
        RecipeGrid: true,
        RecipeCard: true,
        AIRecipeImport: true,
        AppSheet: true,
      },
    },
  });
}

describe("HomeView: FAB nach Rolle", () => {
  it.each([
    ["editor", true],
    ["admin", true],
    ["readonly", false],
  ])("%s → FAB %s", (role, visible) => {
    const w = render(role);
    expect(w.find(".fab-container").exists()).toBe(visible);
    w.unmount();
  });

  it("FAB ohne YAML-Import und ohne „Beispiel“ (H-04)", async () => {
    const w = render("admin");
    await w.find(".fab-button").trigger("click");
    const items = w.findAll(".fab-menu-item").map((b) => b.text());
    expect(items).toEqual(["Neues Rezept", "KI-Import"]);
    w.unmount();
  });

  it.each(["editor", "pending"])(
    "Seitenstruktur (X-09), %s: ein verborgenes h1, Abschnitte als h2",
    (role) => {
      store.recipes = [{ recipe_uuid: "r1", recipe_name: "A" } as Recipe];
      const w = render(role);
      expect(w.findAll("h1").map((h) => h.text())).toEqual(["Rezepte"]);
      expect(w.findAll("h2").length).toBeGreaterThan(0);
      expect(w.find("h3, h4, h5, h6").exists()).toBe(false);
      store.recipes = [];
      w.unmount();
    },
  );

  it.each([
    ["editor", true],
    ["readonly", false],
  ])("%s → Platz für das FAB unter dem Raster: %s", (role, space) => {
    const w = render(role);
    expect(w.find("#home-view").classes("with-fab")).toBe(space);
    w.unmount();
  });
});

describe("HomeView: KI-Import als AppSheet", () => {
  const body = () => new DOMWrapper(document.body);

  async function openImport() {
    store.settings = { role: "editor" };
    store.canEdit = true;
    const w = mount(HomeView, {
      attachTo: document.body,
      global: {
        stubs: {
          RecipeGrid: true,
          RecipeCard: true,
          AIRecipeImport: ImportStub,
        },
      },
    });
    await w.find(".fab-button").trigger("click");
    const item = w
      .findAll(".fab-menu-item")
      .find((b) => b.text() === "KI-Import");
    await item!.trigger("click");
    await nextTick();
    return w;
  }

  const ImportStub = defineComponent({
    emits: ["imported"],
    setup:
      (_, { emit }) =>
      () =>
        h(
          "button",
          {
            id: "stub-import",
            onClick: () => emit("imported"),
          },
          "Import",
        ),
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("öffnet den Dialog „KI-Import“, Schließen baut den Inhalt ab", async () => {
    const w = await openImport();
    const dialog = body().find("[role=dialog]");
    expect(dialog.text()).toContain("KI-Import");
    expect(body().find("#stub-import").exists()).toBe(true);

    await body().find("[data-testid=sheet-backdrop]").trigger("click");
    await nextTick();
    expect(body().find("#stub-import").exists()).toBe(false);
    w.unmount();
  });

  it("nach dem Import: Dialog zu, Scroll-Sperre aufgehoben", async () => {
    const w = await openImport();
    expect(document.body.style.overflow).toBe("hidden");

    await body().find("#stub-import").trigger("click");
    await nextTick();

    expect(body().find("[role=dialog]").exists()).toBe(false);
    expect(document.body.style.overflow).toBe("");
    w.unmount();
  });
});
