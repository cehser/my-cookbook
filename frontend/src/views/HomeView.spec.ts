import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOMWrapper, flushPromises, mount } from "@vue/test-utils";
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
  userSub: null as string | null,
}));
const push = vi.hoisted(() => vi.fn());

// Reaktiv, damit ein später gesetzter `userSub` Watcher auslöst (Kaltstart)
vi.mock("@/store/recipeStore", async () => {
  const { reactive } = await import("vue");
  const live = reactive(store);
  return { useRecipeStore: () => live };
});
vi.mock("@/store/uiStore", () => ({
  useUIStore: () => ({
    restoreUIState: vi.fn(),
    gallerySortBy: "name-asc",
    galleryScrollPosition: 0,
    setGalleryScrollPosition: vi.fn(),
    setGallerySortBy: vi.fn(),
  }),
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("@/composables/useRecipeHelper", () => ({
  useRecipeHelper: () => ({ recipeThumbnailSrc: () => "" }),
}));
vi.mock("@/composables/useRecentRecipes", () => ({
  useRecentRecipes: () => ({ recentUuids: ref([]) }),
}));
vi.mock("@/composables/useRecipeDelete", () => ({
  useRecipeDelete: () => ({ deleteRecipe: vi.fn() }),
}));

import { useImportPages } from "@/composables/useImportPages";
import { writeNewRecipeDraft } from "@/composables/useNewRecipe";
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
        RouterLink: {
          props: ["to"],
          template: '<a class="draft-chip" :href="to"><slot /></a>',
        },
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

  it.each([
    ["editor", true],
    ["readonly", false],
  ])("%s → Toasts über dem FAB: %s (W.68)", (role, lifted) => {
    const has = () => document.body.classList.contains("toasts-clear-fab");
    const w = render(role);
    expect(has()).toBe(lifted);
    w.unmount();
    // Startseite verlassen: wieder ohne FAB-Abstand
    expect(has()).toBe(false);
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
    useImportPages().resetImport();
  });

  it("öffnet den Dialog „KI-Import“, Schließen baut den Inhalt ab", async () => {
    const w = await openImport();
    const dialog = body().find("[role=dialog]");
    expect(dialog.text()).toContain("KI-Import");
    expect(body().find("#stub-import").exists()).toBe(true);
    // Offen/zu im Importzustand: recognize entscheidet danach (W.66)
    expect(useImportPages().dialogOpen.value).toBe(true);

    await body().find("[data-testid=sheet-backdrop]").trigger("click");
    await nextTick();
    expect(body().find("#stub-import").exists()).toBe(false);
    expect(useImportPages().dialogOpen.value).toBe(false);
    w.unmount();
  });

  it("Startseite verlassen bei offenem Dialog: gilt als geschlossen (W.66)", async () => {
    const w = await openImport();
    expect(useImportPages().dialogOpen.value).toBe(true);
    w.unmount();
    expect(useImportPages().dialogOpen.value).toBe(false);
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

describe("HomeView: Neues Rezept und Entwürfe (7.1)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    store.recipes = [];
    store.userSub = "user-a";
  });

  const chips = (w: ReturnType<typeof render>) =>
    w.findAll("a.draft-chip").map((a) => ({
      text: a.text(),
      href: a.attributes("href"),
    }));

  it("FAB „Neues Rezept“: Editor im Modus „neu“ mit frischer UUID, kein POST", async () => {
    const w = render("editor");
    await w.find(".fab-button").trigger("click");
    await w.findAll(".fab-menu-item")[0].trigger("click");
    expect(store.appendRecipe).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledOnce();
    expect(push.mock.calls[0][0]).toMatch(
      /^\/edit\/[0-9a-f-]{36}\/rezept\?neu=1$/,
    );
    w.unmount();
  });

  it("Entwurf eines neuen Rezepts: unter „Entwürfe“ mit Titel bzw. „Neues Rezept“, öffnet im Modus „neu“", () => {
    localStorage.setItem(
      "draft:user-a:n1",
      JSON.stringify({
        savedAt: "2026-11-23T10:00:00.000Z",
        sub: "user-a",
        isNew: true,
        recipe: { recipe_uuid: "n1", recipe_name: "Zwetschgenkuchen" },
      }),
    );
    localStorage.setItem(
      "draft:user-a:n2",
      JSON.stringify({
        savedAt: null,
        sub: "user-a",
        isNew: true,
        recipe: { recipe_uuid: "n2", recipe_name: "" },
      }),
    );
    const w = render("editor");
    expect(chips(w)).toEqual(
      expect.arrayContaining([
        { text: "Zwetschgenkuchen", href: "/edit/n1/zwetschgenkuchen?neu=1" },
        { text: "Neues Rezept", href: "/edit/n2/rezept?neu=1" },
      ]),
    );
    expect(w.text()).toContain("2 Entwürfe");
    w.unmount();
  });

  it("KI-Import bei geschlossenem Dialog (W.66): neuer Entwurf erscheint ohne Neuladen", async () => {
    const w = render("editor");
    expect(chips(w)).toEqual([]);

    await writeNewRecipeDraft("user-a", {
      recipe_uuid: "k1",
      recipe_name: "Apfelkuchen",
    } as Recipe);
    await flushPromises();

    expect(chips(w)).toEqual([
      { text: "Apfelkuchen", href: "/edit/k1/apfelkuchen?neu=1" },
    ]);
    // Einzahl ohne Umlaut-Rest („1 Entwürf“ bis W.66)
    expect(w.find("h2.section-label").text()).toBe("1 Entwurf");
    w.unmount();
  });

  it("Kaltstart: `userSub` erst nach dem Laden gesetzt, eigene Entwürfe erscheinen dann", async () => {
    store.userSub = null;
    localStorage.setItem(
      "draft:user-a:n1",
      JSON.stringify({
        savedAt: null,
        sub: "user-a",
        isNew: true,
        recipe: { recipe_uuid: "n1", recipe_name: "Zwetschgenkuchen" },
      }),
    );
    const w = render("editor");
    await flushPromises();
    expect(chips(w)).toEqual([]);

    const { useRecipeStore } = await import("@/store/recipeStore");
    (useRecipeStore() as unknown as typeof store).userSub = "user-a";
    await flushPromises();
    expect(chips(w).map((c) => c.text)).toEqual(["Zwetschgenkuchen"]);
    w.unmount();
  });

  it("Nutzerwechsel: fremde Entwürfe unsichtbar, eigene und Altbestand sichtbar", () => {
    store.recipes = [
      { recipe_uuid: "r1", recipe_name: "Apfelkuchen" } as Recipe,
      { recipe_uuid: "r2", recipe_name: "Birnenkuchen" } as Recipe,
    ];
    const entry = (sub: string | undefined, uuid: string, isNew = false) =>
      JSON.stringify({
        savedAt: null,
        ...(sub ? { sub } : {}),
        ...(isNew ? { isNew } : {}),
        recipe: { recipe_uuid: uuid, recipe_name: "X" },
      });
    localStorage.setItem("draft:user-b:r1", entry("user-b", "r1"));
    localStorage.setItem("draft:user-b:n9", entry("user-b", "n9", true));
    localStorage.setItem("draft:r2", entry(undefined, "r2"));
    const w = render("editor");
    expect(chips(w).map((c) => c.text)).toEqual(["Birnenkuchen"]);
    w.unmount();
  });
});
