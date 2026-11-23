import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import type { Recipe } from "@/types/recipe";
import { canEdit } from "@/auth/role";
import type { Settings } from "@/types/settings";

const { store, push, toast, current, confirm, view, recent } = vi.hoisted(
  () => ({
    store: {
      settings: {} as Settings,
      favorites: [] as string[],
      recipes: [] as Recipe[],
      pendingIds: [] as string[],
      recipeListSource: null as "api" | "cache" | "none" | null,
      canEdit: false,
      canDelete: (() => false) as (r: Recipe) => boolean,
      localStatus: (() => null) as (
        id: string,
      ) => "pending" | "rejected" | null,
      deleteRecipe: vi.fn(),
      addFavorite: vi.fn(),
      removeFavorite: vi.fn(),
    },
    push: vi.fn(),
    toast: vi.fn(),
    confirm: vi.fn(),
    current: {
      recipe_uuid: "r1",
      recipe_name: "Apfelkuchen",
    } as Recipe,
    /** `useRecipeHelper` liefert kein Rezept (unbekannte ID, R-09) */
    view: { missing: false },
    recent: { trackRecipe: vi.fn(), forgetRecipe: vi.fn() },
  }),
);

// Reaktiver Proxy über `store`: Schreiben über `liveStore()` löst Watcher in
// der offenen Ansicht aus (R-09); rohe Zuweisungen an `store` wie bisher
vi.mock("@/store/recipeStore", async () => {
  const { reactive } = await import("vue");
  const live = reactive(store);
  return { useRecipeStore: () => live };
});
vi.mock("@/store/uiStore", () => ({
  useUIStore: () => ({
    restoreUIState: vi.fn(),
    recipe: { keepAwake: true },
    setRecipeKeepAwake: vi.fn(),
  }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/composables/useRecentRecipes", () => ({
  useRecentRecipes: () => recent,
}));
vi.mock("@/composables/useRecipeHelper", () => ({
  useRecipeHelper: () => ({
    current_recipe: ref(view.missing ? null : current),
    own_picture_src: ref(""),
  }),
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push, back: vi.fn() }) }));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ confirm }),
}));

import { ApiError } from "@/api/client";
import { useRecipeStore } from "@/store/recipeStore";
import RecipeView from "./Recipe.vue";

// Offene Ansichten hängen am reaktiven Store-Mock: nach jedem Test aushängen
enableAutoUnmount(afterEach);

/** Reaktiver Store-Mock (siehe `vi.mock` oben) */
const liveStore = () => useRecipeStore() as unknown as typeof store;

function render(settings: Settings, canDelete = false, attach = false) {
  store.settings = settings;
  store.canEdit = canEdit(settings.role);
  store.canDelete = () => canDelete;
  return mount(RecipeView, {
    props: { id: "r1" },
    attachTo: attach ? document.body : undefined,
    global: {
      stubs: {
        // Sheets hängen im Slot `after-content`
        RecipeDisplay: { template: '<div><slot name="after-content" /></div>' },
        ShareManager: true,
        SourceImages: true,
        RecipePdfSheet: {
          name: "RecipePdfSheet",
          props: ["show", "recipe", "scaling", "imageSrc"],
          template: "<div />",
        },
      },
    },
  });
}

const starButton = (w: ReturnType<typeof render>) =>
  w.find("button[title='Zu Favoriten hinzufügen']");
const button = (w: ReturnType<typeof render>, text: string) =>
  w.findAll("button").find((b) => b.text().includes(text));

async function openMenu(w: ReturnType<typeof render>) {
  await w.find("button[title='Menü']").trigger("click");
}

describe("Recipe: Stern und Löschen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirm.mockResolvedValue(true);
  });

  it("readonly: Stern ja, Menü mit „Bildschirm anlassen“ ohne Bearbeiten", async () => {
    const w = render({ role: "readonly" });
    expect(starButton(w).exists()).toBe(true);
    await starButton(w).trigger("click");
    expect(store.addFavorite).toHaveBeenCalledWith("r1");

    await openMenu(w);
    expect(w.text()).toContain("Bildschirm anlassen");
    for (const text of [
      "Bearbeiten",
      "Duplizieren",
      "Teilen",
      "Als Datei exportieren",
      "Löschen",
    ]) {
      expect(button(w, text), text).toBeUndefined();
    }
  });

  it("Editor: Bearbeiten-Einträge samt Datei-Export ohne Schalter", async () => {
    const w = render({ role: "editor" });
    await openMenu(w);
    for (const text of [
      "Bearbeiten",
      "Duplizieren",
      "Teilen",
      "Als Datei exportieren",
    ]) {
      expect(button(w, text), text).toBeDefined();
    }
  });

  it("Editor ohne Löschrecht: Menü ohne „Löschen“", async () => {
    const w = render({ role: "editor" });
    await openMenu(w);
    expect(button(w, "Bearbeiten")).toBeDefined();
    expect(button(w, "Löschen")).toBeUndefined();
  });

  it("Löschen gescheitert: Meldung, bleibt auf der Seite", async () => {
    store.deleteRecipe.mockResolvedValue({
      status: "failed",
      error: new ApiError(403, ""),
    });
    const w = render({ role: "editor" }, true);
    await openMenu(w);
    await button(w, "Löschen")!.trigger("click");
    await flushPromises();

    expect(store.deleteRecipe).toHaveBeenCalledWith("r1");
    expect(toast).toHaveBeenCalledWith(
      "Rezept nicht gelöscht: keine Berechtigung.",
      "danger",
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("Löschen erfolgreich: zurück zur Übersicht", async () => {
    store.deleteRecipe.mockResolvedValue({ status: "deleted" });
    const w = render({ role: "admin" }, true);
    await openMenu(w);
    await button(w, "Löschen")!.trigger("click");
    await flushPromises();

    expect(push).toHaveBeenCalledWith("/");
    expect(toast).not.toHaveBeenCalled();
  });

  it("Löschen abgebrochen: Rückfrage mit Namen, nichts gelöscht", async () => {
    confirm.mockResolvedValue(false);
    const w = render({ role: "editor" }, true);
    await openMenu(w);
    await button(w, "Löschen")!.trigger("click");
    await flushPromises();

    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Rezept „Apfelkuchen“ löschen?",
        confirmLabel: "Löschen",
        cancelLabel: "Behalten",
        danger: true,
      }),
    );
    expect(store.deleteRecipe).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("Recipe: ⋮-Menü mit Tastatur", () => {
  beforeEach(() => vi.clearAllMocks());

  const key = (el: Element, k: string) =>
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

  it("Menü-Semantik, Pfeiltasten, Escape gibt den Fokus zurück", async () => {
    const w = render({ role: "editor" }, false, true);
    const toggle = w.find("button[title='Menü']");
    expect(toggle.attributes("aria-haspopup")).toBe("menu");
    expect(toggle.attributes("aria-expanded")).toBe("false");

    (toggle.element as HTMLElement).focus();
    await toggle.trigger("click");
    await flushPromises();
    expect(toggle.attributes("aria-expanded")).toBe("true");
    const menu = w.find("[role=menu]");
    expect(toggle.attributes("aria-controls")).toBe(menu.attributes("id"));
    expect(document.activeElement?.textContent).toContain("Bearbeiten");

    key(document.activeElement!, "ArrowDown");
    expect(document.activeElement?.textContent).toContain("Duplizieren");
    key(document.activeElement!, "ArrowUp");
    key(document.activeElement!, "ArrowUp");
    // vom ersten Eintrag ans Ende; der Hinweis ohne Wake-Lock zählt nicht
    expect(document.activeElement?.textContent).toContain("Als PDF teilen");

    key(document.activeElement!, "Escape");
    await flushPromises();
    expect(w.find("[role=menu]").exists()).toBe(false);
    expect(document.activeElement).toBe(toggle.element);
    w.unmount();
  });

  it("ein Eintrag schließt das Menü", async () => {
    const w = render({ role: "editor" });
    await openMenu(w);
    await button(w, "Bearbeiten")!.trigger("click");
    expect(push).toHaveBeenCalled();
    expect(w.find("[role=menu]").exists()).toBe(false);
    w.unmount();
  });
});
describe("Recipe: Als PDF teilen (10.1)", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    delete current.listOnly;
  });

  const sheet = (w: ReturnType<typeof render>) =>
    w.findComponent({ name: "RecipePdfSheet" });

  it("readonly: Eintrag im Menü öffnet das PDF-Sheet mit Grundmenge", async () => {
    const w = render({ role: "readonly" });
    expect(sheet(w).props("show")).toBe(false);
    await openMenu(w);
    await button(w, "Als PDF teilen")!.trigger("click");

    expect(sheet(w).props("show")).toBe(true);
    expect(sheet(w).props("recipe")).toMatchObject({ recipe_uuid: "r1" });
    // Stub ohne `scaling`: Grundmenge
    expect(sheet(w).props("scaling")).toEqual({
      portions: null,
      unit: null,
      factor: 1,
    });
  });

  it("Listenzeile: Meldung, kein Sheet", async () => {
    current.listOnly = true;
    const w = render({ role: "readonly" });
    await openMenu(w);
    await button(w, "Als PDF teilen")!.trigger("click");

    expect(toast).toHaveBeenCalledWith(
      "Kein PDF: Rezept nicht vollständig geladen.",
      "danger",
    );
    expect(sheet(w).props("show")).toBe(false);
  });
});

describe("Recipe: Kennzeichnung und Listenzeile", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    store.localStatus = () => null;
    delete current.listOnly;
  });

  it("gibt store.localStatus an die Rezeptansicht", () => {
    store.localStatus = (id) => (id === "r1" ? "rejected" : null);
    store.settings = { role: "editor" };
    const w = mount(RecipeView, {
      props: { id: "r1" },
      global: {
        stubs: {
          RecipeDisplay: {
            name: "RecipeDisplay",
            props: ["recipe", "imageSrc", "localStatus"],
            template: "<div />",
          },
          ShareManager: true,
          SourceImages: true,
        },
      },
    });
    expect(
      w.findComponent({ name: "RecipeDisplay" }).props("localStatus"),
    ).toBe("rejected");
  });

  it("Datei-Export einer Listenzeile: Meldung, keine Datei", async () => {
    current.listOnly = true;
    const w = render({ role: "editor" });
    await openMenu(w);
    await button(w, "Als Datei exportieren")!.trigger("click");

    expect(toast).toHaveBeenCalledWith(
      "Rezept nicht exportiert: nicht vollständig geladen.",
      "danger",
    );
  });
});

describe("Recipe: unbekanntes Rezept (R-09)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    view.missing = true;
    store.settings = { role: "readonly" };
    store.recipes = [{ recipe_uuid: "r2" } as Recipe];
    store.pendingIds = [];
  });
  afterEach(() => {
    view.missing = false;
    store.recipes = [];
    store.pendingIds = [];
    store.recipeListSource = null;
  });

  const mountView = () =>
    mount(RecipeView, {
      props: { id: "r1" },
      global: { stubs: { RecipeDisplay: true, ShareManager: true } },
    });

  it("Liste noch nicht verbindlich geladen: Spinner, keine Meldung", () => {
    store.recipeListSource = null;
    const w = mountView();
    expect(w.find(".spinner-border").exists()).toBe(true);
    expect(w.find(".recipe-missing").exists()).toBe(false);
    expect(recent.forgetRecipe).not.toHaveBeenCalled();
    // Seitenstruktur (X-09): auch beim Laden genau ein h1
    expect(w.findAll("h1").map((h) => h.text())).toEqual(["Rezept"]);
  });

  it("online ohne Treffer: „Rezept nicht gefunden“, Zur Übersicht, raus aus „Zuletzt“", async () => {
    store.recipeListSource = "api";
    const w = mountView();
    expect(w.find(".spinner-border").exists()).toBe(false);
    expect(w.find(".recipe-missing h1").text()).toBe("Rezept nicht gefunden");
    expect(w.findAll("h1")).toHaveLength(1);
    expect(recent.forgetRecipe).toHaveBeenCalledWith("r1");
    expect(recent.trackRecipe).not.toHaveBeenCalled();

    await button(w, "Zur Übersicht")!.trigger("click");
    expect(push).toHaveBeenCalledWith("/");
  });

  it("Kaltstart: Ansicht offen, Liste kommt von der API ohne Treffer → Meldung, genau einmal aus „Zuletzt“", async () => {
    store.recipeListSource = null;
    const w = mountView();
    expect(w.find(".spinner-border").exists()).toBe(true);
    expect(recent.trackRecipe).toHaveBeenCalledWith("r1");
    expect(recent.forgetRecipe).not.toHaveBeenCalled();

    liveStore().recipeListSource = "api";
    await flushPromises();
    expect(w.find(".spinner-border").exists()).toBe(false);
    expect(w.find(".recipe-missing h1").text()).toBe("Rezept nicht gefunden");
    expect(recent.forgetRecipe).toHaveBeenCalledTimes(1);
    expect(recent.forgetRecipe).toHaveBeenCalledWith("r1");

    // weiterer verbindlicher Abruf ohne Treffer: kein zweites Entfernen
    liveStore().recipes = [{ recipe_uuid: "r3" } as Recipe];
    await flushPromises();
    expect(recent.forgetRecipe).toHaveBeenCalledTimes(1);
    w.unmount();
  });

  it("Kaltstart: Ansicht offen, Liste nur aus dem Cache ohne Treffer → „nicht verfügbar“, bleibt in „Zuletzt“", async () => {
    store.recipeListSource = null;
    const w = mountView();
    expect(w.find(".spinner-border").exists()).toBe(true);

    liveStore().recipeListSource = "cache";
    await flushPromises();
    expect(w.find(".recipe-missing h1").text()).toBe("Rezept nicht verfügbar");
    expect(recent.forgetRecipe).not.toHaveBeenCalled();
    w.unmount();
  });

  it.each(["cache", "none"] as const)(
    "offline (Liste %s) ohne Treffer: eigene Meldung, bleibt in „Zuletzt“",
    (source) => {
      store.recipeListSource = source;
      const w = mountView();
      expect(w.find(".recipe-missing h1").text()).toBe(
        "Rezept nicht verfügbar",
      );
      expect(w.text()).toContain("nicht vom Server geladen");
      expect(w.text()).not.toContain("nicht gefunden");
      expect(recent.forgetRecipe).not.toHaveBeenCalled();
    },
  );

  it("vorgemerktes Rezept gilt als gefunden", () => {
    store.recipeListSource = "api";
    store.pendingIds = ["r1"];
    const w = mountView();
    expect(w.find(".recipe-missing").exists()).toBe(false);
    expect(w.find(".spinner-border").exists()).toBe(true);
    expect(recent.forgetRecipe).not.toHaveBeenCalled();
  });
});
