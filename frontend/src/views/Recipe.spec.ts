import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import type { Recipe } from "@/types/recipe";
import type { LocalStatus } from "@/js/localStatus";
import { canEdit } from "@/auth/role";
import type { Settings } from "@/types/settings";

const { store, push, toast, current, view, recent } = vi.hoisted(() => ({
  store: {
    settings: {} as Settings,
    favorites: [] as string[],
    recipes: [] as Recipe[],
    pendingIds: [] as string[],
    recipeListSource: null as "api" | "cache" | "none" | null,
    canEdit: false,
    canDelete: (() => false) as (r: Recipe) => boolean,
    localStatus: (() => null) as (id: string) => LocalStatus | null,
    updateReason: (() => "") as (id: string) => string,
    updateStates: {} as Record<string, { state: string; reason?: string }>,
    scheduleDelete: vi.fn(),
    undoDelete: vi.fn(),
    addFavorite: vi.fn(),
    removeFavorite: vi.fn(),
    appendRecipe: vi.fn(),
    loadCompleteRecipe: vi.fn(),
    estimateNutrition: vi.fn(),
  },
  push: vi.fn(),
  toast: vi.fn(),
  current: {
    recipe_uuid: "r1",
    recipe_name: "Apfelkuchen",
  } as Recipe,
  /**
   * `useRecipeHelper` liefert kein Rezept (unbekannte ID, R-09) bzw. lädt
   * die vollständige Fassung noch (`loaded: false`, W.87)
   */
  view: { missing: false, loaded: true },
  recent: { trackRecipe: vi.fn(), forgetRecipe: vi.fn() },
}));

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
// Optionen an `useRecipeHelper` (W.87 Nacharbeit 1: `onUpdated`)
const helperOptions = vi.hoisted(() => ({
  last: null as null | { onUpdated?: () => void },
}));
vi.mock("@/composables/useRecipeHelper", () => ({
  useRecipeHelper: (opts: { onUpdated?: () => void }) => {
    helperOptions.last = opts;
    return {
      current_recipe: ref(view.missing ? null : current),
      own_picture_src: ref(""),
      isLoaded: ref(view.loaded),
    };
  },
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push, back: vi.fn() }) }));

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
        RecipeDisplay: {
          name: "RecipeDisplay",
          props: ["loading"],
          template: '<div><slot name="after-content" /></div>',
        },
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

describe("Recipe: Laden (W.87)", () => {
  // Vorher und nachher: Tests hier setzen `loaded` und `listOnly`
  const reset = () => {
    view.loaded = true;
    delete current.listOnly;
  };
  beforeEach(reset);
  afterEach(reset);

  const loadingProp = (w: ReturnType<typeof render>) =>
    w.findComponent({ name: "RecipeDisplay" }).props("loading");

  it("Listenzeile, vollständige Fassung lädt noch: Ansicht im Ladezustand", () => {
    view.loaded = false;
    current.listOnly = true;
    expect(loadingProp(render({ role: "readonly" }))).toBe(true);
  });

  it("neuere Fassung ersetzt die Ansicht: Hinweis, ohne Sprung nach oben (Nacharbeit 1)", () => {
    render({ role: "readonly" });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    toast.mockClear();

    helperOptions.last?.onUpdated?.();

    expect(toast).toHaveBeenCalledExactlyOnceWith(
      "Rezept wurde aktualisiert.",
      "info",
    );
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });
  it("geladen bzw. vollständige Zeile: kein Ladezustand", () => {
    expect(loadingProp(render({ role: "readonly" }))).toBe(false);
    // Vorgemerkte bzw. überlagerte Zeile ist vollständig: sofort sichtbar
    view.loaded = false;
    expect(loadingProp(render({ role: "readonly" }))).toBe(false);
  });
});

describe("Recipe: beginnt oben (W.83)", () => {
  it("beim Öffnen und beim Wechsel des Rezepts sofort nach oben, ohne Animation", async () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const w = render({ role: "readonly" });
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
      top: 0,
      behavior: "instant",
    });

    scrollTo.mockClear();
    await w.setProps({ id: "r2" });
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
      top: 0,
      behavior: "instant",
    });
    scrollTo.mockRestore();
  });
});

describe("Recipe: Stern und Löschen", () => {
  // Uhr steht (W.103): Die Toast-Dauer ist `dueAt - Date.now()`. Mit echter
  // Uhr lag zwischen `dueAt` im Mock und dem Toast unter Last mehr als die
  // Toleranz (volle Suite: 4885 statt > 4900).
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    push.mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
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

  /** Löschen über das Menü; liefert die Optionen des Lösch-Toasts. */
  async function deleteViaMenu() {
    store.scheduleDelete.mockResolvedValue({
      status: "scheduled",
      dueAt: Date.now() + 5000,
    });
    const w = render({ role: "admin" }, true);
    await openMenu(w);
    await button(w, "Löschen")!.trigger("click");
    await flushPromises();
    const call = toast.mock.calls.find(([text]) => text === "Rezept gelöscht.");
    return call?.[2];
  }

  it("Löschen ohne Rückfrage: erst zur Übersicht, dort Toast mit Rückgängig bis zur Frist", async () => {
    const options = await deleteViaMenu();

    expect(push).toHaveBeenCalledWith("/");
    expect(store.scheduleDelete).toHaveBeenCalledWith("r1");
    // Erst navigieren, sonst meldete die Ansicht kurz „nicht gefunden“
    expect(push.mock.invocationCallOrder[0]).toBeLessThan(
      store.scheduleDelete.mock.invocationCallOrder[0],
    );
    expect(options).toEqual({
      durationMs: expect.any(Number),
      noHoverPause: true,
      action: expect.objectContaining({ label: "Rückgängig" }),
    });
    // Toast endet genau mit der Frist (Uhr steht)
    expect(options.durationMs).toBe(5000);

    store.undoDelete.mockResolvedValue("undone");
    options.action.onClick();
    await flushPromises();
    expect(store.undoDelete).toHaveBeenCalledWith("r1");
    expect(toast).toHaveBeenCalledOnce();
  });

  it("Rückgängig zu spät: Meldung statt stillem Scheitern", async () => {
    const options = await deleteViaMenu();
    store.undoDelete.mockResolvedValue("too-late");
    options.action.onClick();
    await flushPromises();
    expect(toast).toHaveBeenLastCalledWith(
      "Zu spät – Rezept ist gelöscht.",
      "warning",
    );
  });

  it("Rückgängig nicht speicherbar: Fehlermeldung", async () => {
    const options = await deleteViaMenu();
    store.undoDelete.mockResolvedValue("failed");
    options.action.onClick();
    await flushPromises();
    expect(toast).toHaveBeenLastCalledWith(
      "Rückgängig nicht möglich (Speicher auf diesem Gerät): Rezept wird gelöscht.",
      "danger",
    );
  });
  it("Löschen gescheitert: Meldung", async () => {
    store.scheduleDelete.mockResolvedValue({
      status: "failed",
      error: new ApiError(403, ""),
    });
    const w = render({ role: "editor" }, true);
    await openMenu(w);
    await button(w, "Löschen")!.trigger("click");
    await flushPromises();

    expect(store.scheduleDelete).toHaveBeenCalledWith("r1");
    expect(toast).toHaveBeenCalledWith(
      "Rezept nicht gelöscht: keine Berechtigung.",
      "danger",
    );
  });

  it("Navigation abgebrochen: nichts gelöscht", async () => {
    push.mockResolvedValue({ type: 4 }); // NavigationFailure (aborted)
    const w = render({ role: "editor" }, true);
    await openMenu(w);
    await button(w, "Löschen")!.trigger("click");
    await flushPromises();

    expect(store.scheduleDelete).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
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

describe("Recipe: Bild nur verlinkt (E6, U.22)", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    store.localStatus = () => null;
    delete current.imageurl;
    delete current.first_image_id;
  });

  function renderWithHint(role: Settings["role"]) {
    store.settings = { role };
    store.canEdit = canEdit(role);
    return mount(RecipeView, {
      props: { id: "r1" },
      global: {
        stubs: {
          RecipeDisplay: {
            template: '<div><slot name="after-steps" /></div>',
          },
          SourceImages: true,
          LinkedImageHint: {
            name: "LinkedImageHint",
            props: ["recipeId"],
            emits: ["adopted"],
            template: "<div />",
          },
        },
      },
    });
  }
  const hint = (w: ReturnType<typeof renderWithHint>) =>
    w.findComponent({ name: "LinkedImageHint" });

  it("Bearbeiter, http-Link ohne Foto: Hinweis mit Rezept-ID", () => {
    current.imageurl = "https://example.org/a.jpg";
    for (const role of ["editor", "admin"] as const) {
      const w = renderWithHint(role);
      expect(hint(w).exists(), role).toBe(true);
      expect(hint(w).props("recipeId")).toBe("r1");
      w.unmount();
    }
  });

  it("Leser sehen keinen Hinweis (Leseansicht bleibt ruhig)", () => {
    current.imageurl = "https://example.org/a.jpg";
    expect(hint(renderWithHint("readonly")).exists()).toBe(false);
  });

  it.each([
    ["eigenes Foto", { first_image_id: "img-1" }],
    ["kein http-Link", { imageurl: "bild.jpg" }],
    ["ohne Link", { imageurl: null }],
  ] as const)("kein Hinweis: %s", (_label, patch) => {
    current.imageurl = "https://example.org/a.jpg";
    Object.assign(current, patch);
    expect(hint(renderWithHint("editor")).exists()).toBe(false);
  });

  it("nur auf diesem Gerät (vorgemerkt): kein Hinweis, der Server kennt es nicht", () => {
    current.imageurl = "https://example.org/a.jpg";
    store.localStatus = () => "pending";
    expect(hint(renderWithHint("editor")).exists()).toBe(false);
  });

  it("nach „Bild übernehmen“: Foto statt Link, Hinweis verschwindet", async () => {
    current.imageurl = "https://example.org/a.jpg";
    const w = renderWithHint("editor");
    hint(w).vm.$emit("adopted", {
      ...current,
      imageurl: null,
      first_image_id: "img-neu",
    });
    await flushPromises();
    expect(current.first_image_id).toBe("img-neu");
    expect(current.imageurl).toBeNull();
    expect(hint(w).exists()).toBe(false);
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

describe("Recipe: Duplizieren (R-15, 7.1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    push.mockResolvedValue(undefined);
  });

  it("öffnet die Kopie im Editor (Modus „neu“), legt nichts an", async () => {
    const complete = {
      ...current,
      ingredients: [{ name: "Äpfel", amounts: [], section: "" }],
      steps: [],
      sections: [{ section: "" }],
      first_image_id: "img-1",
    } as Recipe;
    store.loadCompleteRecipe.mockResolvedValue(complete);
    const w = render({ role: "editor" });
    await openMenu(w);
    await button(w, "Duplizieren")!.trigger("click");
    await flushPromises();

    expect(store.appendRecipe).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledOnce();
    expect(push.mock.calls[0][0]).toMatch(
      /^\/edit\/[0-9a-f-]{36}\/apfelkuchen-kopie\?neu=1$/,
    );
  });

  it("nicht vollständig ladbar: Meldung, keine Navigation", async () => {
    store.loadCompleteRecipe.mockResolvedValue(null);
    const w = render({ role: "editor" });
    await openMenu(w);
    await button(w, "Duplizieren")!.trigger("click");
    await flushPromises();
    expect(push).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining("nicht dupliziert"),
      "danger",
    );
  });
});

describe("Recipe: Nährwerte schätzen (13.2)", () => {
  const estimated = {
    per_portion: { kcal: 400, protein_g: 10, fat_g: 10, carbs_g: 50 },
    portions: 4,
    items: [],
    basis: "b",
    model: "m",
    estimated_at: "2026-11-24T12:00:00+00:00",
    stale: false,
  };

  function setOnline(online: boolean) {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => online,
    });
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }

  // Vorher und nachher (W.92): Tests setzen `listOnly`, `nutrition` und
  // `localStatus`, sonst sähen Blöcke danach eine Listenzeile
  const reset = () => {
    store.localStatus = () => null;
    delete current.listOnly;
    delete current.nutrition;
    setOnline(true);
  };
  beforeEach(() => {
    vi.resetAllMocks();
    reset();
  });
  afterEach(reset);

  const entry = (w: ReturnType<typeof render>) =>
    w.findAll("[role='menuitem']").find((b) => b.text().includes("Nährwerte"));

  it("nur für Bearbeiter", async () => {
    let w = render({ role: "readonly" });
    await openMenu(w);
    expect(entry(w)).toBeUndefined();
    w.unmount();

    w = render({ role: "editor" });
    await openMenu(w);
    expect(entry(w)?.text()).toBe("Nährwerte schätzen");
  });

  it("nicht für vorgemerkte Rezepte und Listenzeilen", async () => {
    store.localStatus = () => "pending";
    let w = render({ role: "editor" });
    await openMenu(w);
    expect(entry(w)).toBeUndefined();
    w.unmount();

    store.localStatus = () => null;
    current.listOnly = true;
    w = render({ role: "editor" });
    await openMenu(w);
    expect(entry(w)).toBeUndefined();
  });

  it("offline gesperrt", async () => {
    setOnline(false);
    const w = render({ role: "editor" });
    await openMenu(w);
    expect(entry(w)?.attributes("aria-disabled")).toBe("true");
    expect(entry(w)?.text()).toContain("nur mit Verbindung");
  });

  it("schätzt, übernimmt die Werte und meldet Erfolg", async () => {
    let resolve!: (r: Recipe) => void;
    store.estimateNutrition.mockReturnValue(
      new Promise<Recipe>((r) => (resolve = r)),
    );
    const w = render({ role: "editor" });
    await openMenu(w);
    await entry(w)!.trigger("click");
    expect(store.estimateNutrition).toHaveBeenCalledWith("r1");
    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining("bis zu zwei Minuten"),
      "info",
    );

    // Ladezustand im Menü
    await openMenu(w);
    expect(entry(w)?.text()).toContain("werden geschätzt");
    expect(entry(w)?.attributes("aria-disabled")).toBe("true");

    resolve({ ...current, nutrition: estimated });
    await flushPromises();
    expect(current.nutrition).toEqual(estimated);
    expect(toast).toHaveBeenLastCalledWith("Nährwerte geschätzt.", "success");

    // Menü ist noch offen (der Eintrag im Ladezustand schließt es nicht)
    expect(entry(w)?.text()).toBe("Nährwerte neu schätzen");
  });

  it("Fehler: Grund vom Server als Meldung, Werte bleiben", async () => {
    store.estimateNutrition.mockRejectedValue(
      new ApiError(
        502,
        JSON.stringify({
          detail: "Schätzung nicht stimmig, bitte erneut versuchen.",
        }),
      ),
    );
    const w = render({ role: "editor" });
    await openMenu(w);
    await entry(w)!.trigger("click");
    await flushPromises();
    expect(toast).toHaveBeenLastCalledWith(
      "Nährwerte nicht geschätzt: Schätzung nicht stimmig, bitte erneut versuchen.",
      "danger",
    );
    expect(current.nutrition).toBeUndefined();
  });
});
