import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DOMWrapper,
  flushPromises,
  mount,
  type VueWrapper,
} from "@vue/test-utils";
import { ref } from "vue";
import type { Recipe } from "@/types/recipe";
import type { Settings } from "@/types/settings";
import type { ToastOptions } from "@/composables/useToast";
import type { LocalStatus } from "@/js/localStatus";

const loadCalls = vi.hoisted(() => [] as unknown[]);
// Optionen an `useRecipeHelper` (W.87: `canReplace`)
const helperOptions = vi.hoisted(() => ({
  last: null as null | { canReplace?: () => boolean; onUpdated?: () => void },
}));
const { store, toast, choose, confirm, router, current, leave } = vi.hoisted(
  () => ({
    store: {
      settings: { role: "editor" } as Settings,
      recipes: [] as Recipe[],
      listRevisions: {} as Record<string, string>,
      setRecipe: vi.fn(),
      localStatus: (() => null) as (id: string) => LocalStatus | null,
      updateStates: {} as Record<string, { state: string }>,
      discardMine: vi.fn(),
      keepMine: vi.fn(),
    },
    toast: vi.fn(),
    choose: vi.fn(),
    confirm: vi.fn(),
    router: { push: vi.fn(), back: vi.fn(), replace: vi.fn() },
    current: {
      value: null as Recipe | null,
      loadFailed: false,
      picture: "",
    },
    leave: { guard: null as null | (() => Promise<boolean> | boolean) },
  }),
);

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ choose, confirm }),
}));
vi.mock("@/composables/useRecipeHelper", () => ({
  useRecipeHelper: (opts: {
    canReplace?: () => boolean;
    onUpdated?: () => void;
  }) => {
    helperOptions.last = opts;
    const current_recipe = ref(current.value);
    return {
      current_recipe,
      isLoaded: ref(true),
      loadedRevision: ref("rev-1"),
      loadFailed: ref(current.loadFailed),
      do_recalc: ref(false),
      selected: ref(0),
      picture_src: ref("/placeholder-image.png"),
      own_picture_src: ref(current.picture),
      setYieldsUnit: vi.fn(),
      setYieldsValue: vi.fn(),
      loadRecipe: vi.fn(async (r: Recipe) => {
        loadCalls.push(r);
      }),
    };
  },
}));
// Geladen melden (stellt über den echten useDraft ggf. den Entwurf her)
vi.mock("@/composables/useEditHistory", () => ({
  useEditHistory: (
    _source: unknown,
    _loaded: unknown,
    opts: { onLoaded?: () => void },
  ) => {
    // wie im Betrieb nach dem Laden (asynchron), nicht während des Setups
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
vi.mock("vue-router", () => ({
  useRouter: () => router,
  useRoute: () => ({ query: {} }),
  onBeforeRouteLeave: (g: () => Promise<boolean> | boolean) => {
    leave.guard = g;
  },
}));

import {
  ApiError,
  ApiTimeoutError,
  ConflictError,
  OfflineError,
} from "@/api/client";
import type { RecipeDetail } from "@/api/recipes";
import {
  LOCAL_DECISION_TEXT,
  LOCAL_PENDING_TEXT,
  LOCAL_REJECTED_TEXT,
  LOCAL_SENDING_TEXT,
} from "@/js/appendFeedback";
import { initRecipe } from "@/js/recipes";
import { deepCopyJSON } from "@/js/deepCopy";
import EditView from "./Edit.vue";

const ORIGINAL = {
  recipe_uuid: "r1",
  recipe_name: "Apfelkuchen",
  ingredients: [],
  steps: [],
  // wie nach dem Laden (initRecipe, Regel 1): nie ohne Abschnitt
  sections: [{ section: "" }],
} as unknown as Recipe;

const wrappers: { unmount: () => void }[] = [];

async function render(
  over: Partial<Recipe> = {},
  loadFailed = false,
  picture = "",
  /** Zeilen echt rendern (Fokus braucht `attachTo`) */
  rows = false,
) {
  current.loadFailed = loadFailed;
  current.picture = picture;
  current.value = structuredClone({ ...ORIGINAL, ...over }) as Recipe;
  const w = mount(EditView, {
    props: { id: "r1" },
    attachTo: rows ? document.body : undefined,
    global: {
      stubs: {
        SectionCard: !rows,
        RecipeDisplay: true,
        SourceImages: true,
        // Inhalt rendern, damit die Vorschau prüfbar ist
        BModal: { template: "<div><slot /></div>" },
        TagPicker: true,
      },
    },
  });
  wrappers.push(w);
  await flushPromises();
  return w;
}

type Vm = { current_recipe: Recipe };
const vmOf = (w: VueWrapper) => w.vm as unknown as Vm;

async function edit(w: VueWrapper, name = "Birnenkuchen") {
  vmOf(w).current_recipe.recipe_name = name;
  await flushPromises();
}

/** Ändern und speichern */
async function editAndSave(w: VueWrapper) {
  await edit(w);
  await saveButton(w).trigger("click");
  await flushPromises();
}

/** Foto im Bildbereich wählen (verstecktes Datei-Feld) */
async function chooseImage(w: VueWrapper) {
  const input = w.find("[data-testid=image-input]");
  Object.defineProperty(input.element, "files", {
    value: [new File(["x"], "foto.jpg", { type: "image/jpeg" })],
    configurable: true,
  });
  await input.trigger("change");
  await flushPromises();
}

const saveButton = (w: VueWrapper) => w.find(".edit-save");
const statusText = (w: VueWrapper) =>
  w.find("[data-testid=edit-status]").text();
const draft = () => {
  const s = localStorage.getItem("draft:r1");
  return s ? (JSON.parse(s) as { savedAt: string; recipe: Recipe }) : null;
};

const toastHide = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  // Handle wie useToast: schließen; Ende kommt im Test nie
  toast.mockReturnValue({ hide: toastHide, closed: new Promise(() => {}) });
  localStorage.clear();
  leave.guard = null;
  store.localStatus = () => null;
  store.updateStates = {};
});
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Edit: Seitenstruktur (X-09)", () => {
  it("ein verborgenes h1, Vorschau mit Rezeptname als h2", async () => {
    const w = await render();
    expect(w.findAll("h1").map((h) => h.text())).toEqual(["Rezept bearbeiten"]);
    expect(w.findComponent({ name: "RecipeDisplay" }).props("titleTag")).toBe(
      "h2",
    );
  });
});

describe("Edit: neuere Serverfassung nach dem Detail-Cache (W.87)", () => {
  it("ersetzt nur, solange nichts geändert ist", async () => {
    const w = await render();
    expect(helperOptions.last?.canReplace?.()).toBe(true);

    await edit(w);
    expect(helperOptions.last?.canReplace?.()).toBe(false);
  });

  it("ersetzt durch anderen Inhalt: Hinweis „Rezept wurde aktualisiert.“", async () => {
    await render();
    helperOptions.last?.onUpdated?.();
    expect(toast).toHaveBeenCalledWith("Rezept wurde aktualisiert.", "info");
  });
  it("übernommener Entwurf zählt als Änderung", async () => {
    localStorage.setItem(
      "draft:r1",
      JSON.stringify({ ...ORIGINAL, recipe_name: "Aus dem Entwurf" }),
    );
    const w = await render();
    expect(vmOf(w).current_recipe.recipe_name).toBe("Aus dem Entwurf");
    expect(helperOptions.last?.canReplace?.()).toBe(false);
  });
});

describe("Edit: Speichern meldet ehrlich", () => {
  it("Erfolg: „Gespeichert.“, Entwurf verworfen, nicht mehr geändert", async () => {
    store.setRecipe.mockResolvedValue({ status: "saved" });
    localStorage.setItem("draft:r1", JSON.stringify(ORIGINAL));
    const w = await render();

    await editAndSave(w);

    expect(store.setRecipe).toHaveBeenCalledWith(
      expect.objectContaining({ recipe_name: "Birnenkuchen" }),
      expect.anything(),
    );
    expect(toast).toHaveBeenCalledWith("Gespeichert.", "success");
    expect(draft()).toBeNull();
    expect(saveButton(w).attributes("disabled")).toBeDefined();
    expect(statusText(w)).toBe("Gespeichert");
  });

  it.each([
    [new ApiError(403, ""), "Rezept nicht gespeichert: keine Berechtigung."],
    [
      new OfflineError(),
      "Rezept nicht gespeichert: keine Verbindung zum Server.",
    ],
    [
      new ApiError(401, "Sitzung abgelaufen"),
      "Rezept nicht gespeichert: Bitte neu anmelden.",
    ],
  ])(
    "gescheitert (%s): kein „Gespeichert“, Entwurf bleibt, weiter geändert",
    async (error, message) => {
      store.setRecipe.mockResolvedValue({ status: "failed", error });
      const w = await render();
      await edit(w);
      // Entwurf liegt vor dem Speichern
      w.unmount();
      expect(draft()?.recipe.recipe_name).toBe("Birnenkuchen");
      const w2 = await render();
      await saveButton(w2).trigger("click");
      await flushPromises();

      expect(toast).toHaveBeenCalledWith(message, "danger");
      expect(toast).not.toHaveBeenCalledWith("Gespeichert.", "success");
      expect(draft()).not.toBeNull();
      expect(saveButton(w2).attributes("disabled")).toBeUndefined();
    },
  );

  it("vorgemerktes Rezept: Hinweis „auf diesem Gerät“", async () => {
    store.setRecipe.mockResolvedValue({ status: "local" });
    const w = await render();
    await editAndSave(w);
    expect(toast).toHaveBeenCalledWith(LOCAL_PENDING_TEXT, "warning");
  });

  it("fremd abgelehntes Rezept: „abgelehnt“, nicht „wird übertragen“", async () => {
    store.setRecipe.mockResolvedValue({ status: "local", stillRejected: true });
    const w = await render();

    await editAndSave(w);

    expect(toast).toHaveBeenCalledWith(LOCAL_REJECTED_TEXT, "warning");
    expect(toast).not.toHaveBeenCalledWith(LOCAL_PENDING_TEXT, "warning");
    expect(LOCAL_REJECTED_TEXT).toContain("abgelehnt");
    expect(LOCAL_REJECTED_TEXT).toContain("Nur auf diesem Gerät");
    expect(LOCAL_REJECTED_TEXT).not.toContain("wird beim nächsten");
  });
});

describe("Edit: Speicherstand in der Kopfleiste", () => {
  it("Gespeichert → Nicht gespeichert → Entwurf gesichert → Speichert … → Gespeichert", async () => {
    vi.useFakeTimers();
    let finish!: (v: unknown) => void;
    store.setRecipe.mockReturnValue(new Promise((r) => (finish = r)));
    const w = await render();
    expect(statusText(w)).toBe("Gespeichert");
    expect(w.find("[data-testid=edit-status]").attributes("aria-live")).toBe(
      "polite",
    );

    await edit(w);
    expect(statusText(w)).toBe("Nicht gespeichert");

    await vi.advanceTimersByTimeAsync(2000);
    expect(statusText(w)).toBe("Entwurf gesichert");

    await saveButton(w).trigger("click");
    expect(statusText(w)).toBe("Speichert …");
    expect(saveButton(w).attributes("disabled")).toBeDefined();

    finish({ status: "saved" });
    await flushPromises();
    expect(statusText(w)).toBe("Gespeichert");
  });

  it("vorgemerktes Rezept ohne Änderung: „Nur auf diesem Gerät“", async () => {
    store.localStatus = (id) => (id === "r1" ? "pending" : null);
    expect(statusText(await render())).toBe("Nur auf diesem Gerät");
  });

  it("⋮ enthält Vorschau und „Änderungen verwerfen …“, kein 🗑", async () => {
    const w = await render();
    expect(w.find("[aria-label='Entwurf löschen']").exists()).toBe(false);
    await w.find("button[aria-label='Weitere Aktionen']").trigger("click");
    const items = w.findAll("[role=menuitem]").map((i) => i.text());
    expect(items).toContain("Vorschau");
    expect(items).toContain("Änderungen verwerfen …");
  });
});

describe("Edit: Entwurf-Banner", () => {
  const stored = {
    savedAt: "2026-11-17T13:20:00Z",
    recipe: { ...ORIGINAL, recipe_name: "Entwurf" },
  };

  it("zeigt Datum und Uhrzeit des Entwurfs, statt Toast", async () => {
    localStorage.setItem("draft:r1", JSON.stringify(stored));
    const w = await render();
    expect(vmOf(w).current_recipe.recipe_name).toBe("Entwurf");
    const text = w.find("[data-testid=draft-banner]").text();
    expect(text).toMatch(/Entwurf vom 17\.11\., \d\d:20 wiederhergestellt/);
    expect(toast).not.toHaveBeenCalled();
    expect(statusText(w)).toBe("Entwurf gesichert");
  });

  it("Altformat ohne Zeit: „Entwurf wiederhergestellt“", async () => {
    localStorage.setItem("draft:r1", JSON.stringify(stored.recipe));
    const w = await render();
    expect(w.find("[data-testid=draft-banner]").text()).toContain(
      "Entwurf wiederhergestellt",
    );
  });

  it("verschwindet bei der ersten Änderung", async () => {
    localStorage.setItem("draft:r1", JSON.stringify(stored));
    const w = await render();
    await edit(w, "Weiter");
    expect(w.find("[data-testid=draft-banner]").exists()).toBe(false);
  });

  it("Verwerfen: gespeicherter Stand, Entwurf weg; Rückgängig stellt beides her", async () => {
    localStorage.setItem("draft:r1", JSON.stringify(stored));
    const w = await render();

    await w.find(".draft-banner-discard").trigger("click");
    expect(vmOf(w).current_recipe.recipe_name).toBe("Apfelkuchen");
    expect(draft()).toBeNull();
    expect(w.find("[data-testid=draft-banner]").exists()).toBe(false);
    expect(statusText(w)).toBe("Gespeichert");

    const [message, , options] = toast.mock.calls.at(-1) as [
      string,
      string,
      ToastOptions,
    ];
    expect(message).toBe("Entwurf verworfen.");
    expect(options.action?.label).toBe("Rückgängig");

    options.action!.onClick();
    await flushPromises();
    expect(vmOf(w).current_recipe.recipe_name).toBe("Entwurf");
    expect(draft()).toEqual(stored);
    expect(statusText(w)).toBe("Entwurf gesichert");
  });
});

describe("Edit: Verlassen", () => {
  it("ohne Änderungen still, ohne Rückfrage", async () => {
    await render();
    expect(await leave.guard!()).toBe(true);
    expect(choose).not.toHaveBeenCalled();
  });

  it("Schließen navigiert zurück; die Rückfrage kommt aus dem Guard", async () => {
    window.history.replaceState({ back: "/" }, "");
    const w = await render();
    await w.find(".edit-close").trigger("click");
    expect(router.back).toHaveBeenCalled();
  });

  it("fragt mit Speichern, Als Entwurf behalten, Verwerfen, Weiter bearbeiten", async () => {
    choose.mockResolvedValue(null);
    const w = await render();
    await edit(w);
    await leave.guard!();
    expect(choose).toHaveBeenCalledWith({
      title: "Änderungen an „Birnenkuchen“ speichern?",
      actions: [
        { key: "save", label: "Speichern", variant: "primary" },
        { key: "keep", label: "Als Entwurf behalten" },
        { key: "discard", label: "Verwerfen", variant: "danger" },
      ],
      cancelLabel: "Weiter bearbeiten",
    });
  });

  it("Weiter bearbeiten: bleibt", async () => {
    choose.mockResolvedValue(null);
    const w = await render();
    await edit(w);
    expect(await leave.guard!()).toBe(false);
    expect(vmOf(w).current_recipe.recipe_name).toBe("Birnenkuchen");
  });

  it("Speichern: speichert und verlässt", async () => {
    choose.mockResolvedValue("save");
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const w = await render();
    await edit(w);
    expect(await leave.guard!()).toBe(true);
    expect(store.setRecipe).toHaveBeenCalledOnce();
    expect(draft()).toBeNull();
  });

  it("Speichern scheitert: bleibt offen, meldet den Grund, Entwurf bleibt", async () => {
    choose.mockResolvedValue("save");
    store.setRecipe.mockResolvedValue({
      status: "failed",
      error: new OfflineError(),
    });
    const w = await render();
    await edit(w);
    expect(await leave.guard!()).toBe(false);
    expect(toast).toHaveBeenCalledWith(
      "Rezept nicht gespeichert: keine Verbindung zum Server.",
      "danger",
    );
    expect(statusText(w)).toBe("Nicht gespeichert");
    w.unmount();
    expect(draft()?.recipe.recipe_name).toBe("Birnenkuchen");
  });

  it("Als Entwurf behalten: sichert sofort (nicht erst beim Abbau) und verlässt", async () => {
    choose.mockResolvedValue("keep");
    const w = await render();
    await edit(w);
    expect(await leave.guard!()).toBe(true);
    expect(draft()?.recipe.recipe_name).toBe("Birnenkuchen");
    expect(store.setRecipe).not.toHaveBeenCalled();
  });

  it("Als Entwurf behalten scheitert (setItem): bleibt im Editor, meldet es", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const real = localStorage;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => real.getItem(k),
      removeItem: (k: string) => real.removeItem(k),
      setItem: () => {
        throw new DOMException("voll", "QuotaExceededError");
      },
    });
    choose.mockResolvedValue("keep");
    const w = await render();
    await edit(w);
    expect(await leave.guard!()).toBe(false);
    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining("Entwurf nicht gesichert"),
      "danger",
    );
    expect(vmOf(w).current_recipe.recipe_name).toBe("Birnenkuchen");
    expect(statusText(w)).toBe("Nicht gespeichert");
  });

  it("Entwurf geöffnet und behalten: Zeitpunkt bleibt", async () => {
    const stored = {
      savedAt: "2026-11-16T08:00:00Z",
      recipe: { ...ORIGINAL, recipe_name: "Montag" },
    };
    localStorage.setItem("draft:r1", JSON.stringify(stored));
    choose.mockResolvedValue("keep");
    const w = await render();
    expect(await leave.guard!()).toBe(true);
    w.unmount();
    expect(draft()).toEqual(stored);
  });

  it("nur Foto gewählt: kein „Als Entwurf behalten“, ehrlicher Hinweis, Status nicht gesichert", async () => {
    choose.mockResolvedValue(null);
    const w = await render();
    await chooseImage(w);
    expect(statusText(w)).toBe("Nicht gespeichert");

    expect(await leave.guard!()).toBe(false);
    const opts = choose.mock.calls[0]![0] as {
      text?: string;
      actions: { key: string }[];
    };
    expect(opts.actions.map((a) => a.key)).toEqual(["save", "discard"]);
    expect(opts.text).toBe("Die Änderung am Foto gilt nur mit Speichern.");
  });

  it("Foto und Text geändert: Entwurf möglich, Hinweis aufs Foto, Status nie „Entwurf gesichert“", async () => {
    vi.useFakeTimers();
    choose.mockResolvedValue(null);
    const w = await render();
    await chooseImage(w);
    await edit(w);
    await vi.advanceTimersByTimeAsync(2000);
    expect(draft()).not.toBeNull();
    expect(statusText(w)).toBe("Nicht gespeichert");

    await leave.guard!();
    const opts = choose.mock.calls[0]![0] as {
      text?: string;
      actions: { key: string }[];
    };
    expect(opts.actions.map((a) => a.key)).toEqual(["save", "keep", "discard"]);
    expect(opts.text).toContain("bleibt nicht im Entwurf");
  });

  it("Verwerfen: verlässt ohne Entwurf", async () => {
    choose.mockResolvedValue("discard");
    localStorage.setItem(
      "draft:r1",
      JSON.stringify({ savedAt: null, recipe: ORIGINAL }),
    );
    const w = await render();
    await edit(w);
    expect(await leave.guard!()).toBe(true);
    w.unmount();
    expect(draft()).toBeNull();
    expect(store.setRecipe).not.toHaveBeenCalled();
  });
});

describe("Edit: Seitenreihenfolge", () => {
  it("Titel, Tags, Bild, Ergibt, Inhalt, dann „Weitere Angaben“ zugeklappt", async () => {
    const w = await render();
    const html = w.html();
    const order = [
      'id="v2-name"',
      "edit-tags",
      "edit-image",
      "yields-field",
      "Rezept-Inhalt",
      "Weitere Angaben",
    ].map((s) => html.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(w.find("details.more-details").attributes("open")).toBeUndefined();
  });

  it("Vorschau ohne Bild: kein Platzhalter, wie die Rezeptansicht (own_picture_src)", async () => {
    const w = await render();
    const preview = w.findComponent({ name: "RecipeDisplay" });
    expect(preview.exists()).toBe(true);
    expect(preview.props("imageSrc")).toBe("");
    expect(w.find(".edit-image img").exists()).toBe(false);
  });

  it("Vorschau und Bildbereich mit eigenem Bild: dessen URL, Entfernen möglich", async () => {
    const w = await render({}, false, "/api/v1/images/abc");
    expect(w.findComponent({ name: "RecipeDisplay" }).props("imageSrc")).toBe(
      "/api/v1/images/abc",
    );
    expect(w.find(".edit-image img").attributes("src")).toBe(
      "/api/v1/images/abc",
    );
    expect(w.text()).toContain("Entfernen");
  });

  it("Bild: ohne Bild kein Entfernen, kein „hierher ziehen“", async () => {
    const w = await render();
    expect(w.text()).toContain("Foto wählen");
    expect(w.text()).not.toContain("Entfernen");
    expect(w.text()).not.toContain("hierher ziehen");
  });
});

describe("Edit: Detail nicht ladbar", () => {
  it("Listenzeile: Meldung statt Editor, Speichern gesperrt, kein setRecipe", async () => {
    const w = await render({ listOnly: true }, true);
    await flushPromises();

    expect(w.text()).toContain("Rezept konnte nicht geladen werden");
    expect(w.find("input").exists()).toBe(false);
    expect(saveButton(w).attributes("disabled")).toBeDefined();

    // Strg+S umgeht den Knopf: auch dann kein Speichern
    await (
      w.vm as unknown as { saveRecipe: () => Promise<boolean> }
    ).saveRecipe();
    await flushPromises();
    expect(store.setRecipe).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining("Rezept konnte nicht geladen werden"),
      "danger",
    );
    // Verlassen ohne Rückfrage
    expect(await leave.guard!()).toBe(true);
    expect(choose).not.toHaveBeenCalled();
  });
});

describe("Edit: Zeilen (U.6)", () => {
  const withRows = {
    sections: [{ section: "" }],
    ingredients: [
      { name: "Mehl", amounts: [{ amount: 200, unit: "g" }], section: "" },
      { name: "Zucker", amounts: [{ amount: 50, unit: "g" }], section: "" },
      // gleiche Menge wie Zucker: prüft, dass Zeilenzustand nicht an der Position hängt
      { name: "Salz", amounts: [{ amount: 50, unit: "Prise" }], section: "" },
    ],
    steps: [{ step: "Verrühren", section: "" }],
  } as Partial<Recipe>;
  const names = (w: VueWrapper) =>
    vmOf(w).current_recipe.ingredients.map((i) => i.name);
  const lastToast = () =>
    toast.mock.calls.at(-1) as [string, string, ToastOptions | undefined];
  async function rowMenu(w: VueWrapper, row: number, item: string) {
    await w
      .findAll(".ingredient-row")
      [row]!.find(".row-menu-toggle")
      .trigger("click");
    await w
      .findAll("[role=menuitem]")
      .find((i) => i.text().includes(item))!
      .trigger("click");
    await flushPromises();
  }

  it("+ Zutat: leere Zeile mit Platzhalter, Fokus auf Menge (E-14)", async () => {
    const w = await render(withRows, false, "", true);
    await w.find(".section-ingredients .row-add").trigger("click");
    await flushPromises();
    const added = vmOf(w).current_recipe.ingredients.at(-1)!;
    expect(added.name).toBe("");
    const rows = w.findAll(".ingredient-row");
    expect(rows).toHaveLength(4);
    expect(document.activeElement).toBe(
      rows[3]!.find("[data-field=amount]").element,
    );
  });

  it("Weiter in der letzten Zeile: neue Zeile, Fokus auf deren Menge", async () => {
    const w = await render(withRows, false, "", true);
    await w
      .findAll("[data-field=name]")[2]!
      .trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(names(w)).toEqual(["Mehl", "Zucker", "Salz", ""]);
    expect(document.activeElement).toBe(
      w.findAll("[data-field=amount]")[3]!.element,
    );
  });

  it("Notiz hinzufügen: Feld erscheint sofort mit Fokus (E-15)", async () => {
    const w = await render(withRows, false, "", true);
    await rowMenu(w, 1, "Notiz hinzufügen");
    const notes = w.findAll(".ingredient-row")[1]!.find("[data-field=notes]");
    expect(notes.exists()).toBe(true);
    expect(document.activeElement).toBe(notes.element);
    await notes.setValue("gesiebt");
    expect(vmOf(w).current_recipe.ingredients[1]!.notes).toEqual(["gesiebt"]);
  });

  it("Verarbeitung im Editor änderbar", async () => {
    const w = await render(withRows, false, "", true);
    await rowMenu(w, 0, "Verarbeitung hinzufügen");
    const field = w
      .findAll(".ingredient-row")[0]!
      .find("[data-field=processing]");
    expect(document.activeElement).toBe(field.element);
    await field.setValue("gesiebt");
    expect(vmOf(w).current_recipe.ingredients[0]!.processing).toEqual([
      "gesiebt",
    ]);
  });

  it("Nach unten verschiebt, Fokus und Eingabe gehen mit der Zeile", async () => {
    const w = await render(withRows, false, "", true);
    await rowMenu(w, 0, "Nach unten");
    expect(names(w)).toEqual(["Zucker", "Mehl", "Salz"]);
    const second = w.findAll(".ingredient-row")[1]!;
    expect(
      (second.find("[data-field=name]").element as HTMLTextAreaElement).value,
    ).toBe("Mehl");
  });

  it("Löschen: sofort, Toast mit Rückgängig; Rückgängig stellt an derselben Stelle her", async () => {
    const w = await render(withRows, false, "", true);
    await w.findAll("[data-field=amount]")[1]!.setValue("abc");
    await rowMenu(w, 1, "Löschen");
    expect(names(w)).toEqual(["Mehl", "Salz"]);
    // Zustand der gelöschten Zeile (rot) wandert nicht in die nächste
    expect(w.findAll("[data-field=amount]")[1]!.classes()).not.toContain(
      "is-invalid",
    );
    const [message, variant, options] = lastToast();
    expect(message).toBe("Zutat gelöscht.");
    expect(variant).toBe("info");
    expect(options?.action?.label).toBe("Rückgängig");

    options!.action!.onClick();
    await flushPromises();
    expect(names(w)).toEqual(["Mehl", "Zucker", "Salz"]);
    expect(vmOf(w).current_recipe.ingredients[1]!.amounts[0]!.amount).toBe(50);
  });

  it("Schritt löschen: „Schritt gelöscht.“; Rückgängig nach Ersetzen des Rezepts tut nichts", async () => {
    const w = await render(withRows, false, "", true);
    await w.find(".step-row .row-menu-toggle").trigger("click");
    await w
      .findAll("[role=menuitem]")
      .find((i) => i.text() === "Löschen")!
      .trigger("click");
    expect(vmOf(w).current_recipe.steps).toEqual([]);
    const [message, , options] = lastToast();
    expect(message).toBe("Schritt gelöscht.");
    // z. B. ↶ oder Verwerfen ersetzt das Rezept
    vmOf(w).current_recipe = structuredClone({
      ...ORIGINAL,
      ...withRows,
    }) as Recipe;
    await flushPromises();
    options!.action!.onClick();
    expect(vmOf(w).current_recipe.steps).toHaveLength(1);
  });

  it("leere Zeilen fallen vor dem Speichern weg, danach nicht mehr geändert", async () => {
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const w = await render(withRows, false, "", true);
    await w.find(".section-ingredients .row-add").trigger("click");
    await w.find(".section-steps .row-add").trigger("click");
    await rowMenu(w, 0, "Notiz hinzufügen");
    await edit(w);

    await saveButton(w).trigger("click");
    await flushPromises();

    const sent = store.setRecipe.mock.calls[0]![0] as Recipe;
    expect(sent.ingredients.map((i) => i.name)).toEqual([
      "Mehl",
      "Zucker",
      "Salz",
    ]);
    expect(sent.ingredients[0]!.notes).toEqual([]);
    expect(sent.steps).toHaveLength(1);
    expect(statusText(w)).toBe("Gespeichert");
    expect(saveButton(w).attributes("disabled")).toBeDefined();
  });

  it("nur leere Zeilen ergänzt: „Unverändert.“ ohne Speichern", async () => {
    const w = await render(withRows, false, "", true);
    await w.find(".section-ingredients .row-add").trigger("click");
    await flushPromises();
    expect(statusText(w)).toBe("Nicht gespeichert");
    await saveButton(w).trigger("click");
    await flushPromises();
    expect(store.setRecipe).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("Unverändert.", "success");
    expect(statusText(w)).toBe("Gespeichert");
  });

  it("ganz leer: Hinweis statt Speichern, Zeilen bleiben stehen", async () => {
    const w = await render(withRows, false, "", true);
    const r = vmOf(w).current_recipe;
    r.ingredients.forEach((i) => {
      i.name = "";
      i.amounts = [{ amount: null, unit: "" }];
    });
    r.steps[0]!.step = " ";
    await flushPromises();

    await saveButton(w).trigger("click");
    await flushPromises();

    expect(store.setRecipe).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      "Ein Rezept braucht mindestens eine Zutat oder einen Schritt. Zum Entfernen das Rezept löschen.",
      "warning",
    );
    expect(vmOf(w).current_recipe.ingredients).toHaveLength(3);
  });

  it("schon leeres Rezept darf leer bleiben (wie W.40)", async () => {
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const w = await render();
    await edit(w);
    await saveButton(w).trigger("click");
    await flushPromises();
    expect(store.setRecipe).toHaveBeenCalledOnce();
  });

  it("Rückgängig-Toast schließt, sobald das Rezept ersetzt wird (↶, Verwerfen)", async () => {
    const w = await render(withRows, false, "", true);
    await rowMenu(w, 0, "Löschen");
    expect(toastHide).not.toHaveBeenCalled();
    // weitere Änderung am selben Rezept: Toast bleibt
    vmOf(w).current_recipe.recipe_name = "Anders";
    await flushPromises();
    expect(toastHide).not.toHaveBeenCalled();

    vmOf(w).current_recipe = structuredClone({
      ...ORIGINAL,
      ...withRows,
    }) as Recipe;
    await flushPromises();
    expect(toastHide).toHaveBeenCalledOnce();
  });
});

describe("Edit: Speichern bei unlesbarer Menge (U.6)", () => {
  const recipe = {
    sections: [{ section: "" }],
    ingredients: [
      { name: "Mehl", amounts: [{ amount: 200, unit: "g" }], section: "" },
      { name: "Zucker", amounts: [{ amount: 50, unit: "g" }], section: "" },
    ],
    steps: [],
    yields: [{ unit: "Portionen", value: 4 }],
  } as Partial<Recipe>;
  const amounts = (w: VueWrapper) =>
    w.findAll(".ingredient-row [data-field=amount]");

  it("Zutat rot: kein Speichern, Hinweis mit Zeile, Fokus aufs Feld", async () => {
    const w = await render(recipe, false, "", true);
    await edit(w);
    await amounts(w)[1]!.setValue("etwas");

    await saveButton(w).trigger("click");
    await flushPromises();

    expect(store.setRecipe).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      "Menge in Zeile 2 korrigieren.",
      "warning",
    );
    expect(document.activeElement).toBe(amounts(w)[1]!.element);
    expect(statusText(w)).toBe("Nicht gespeichert");
  });

  it("auch ohne andere Änderung (Strg+S) kein „Unverändert.“", async () => {
    const w = await render(recipe, false, "", true);
    await amounts(w)[0]!.setValue("1/0");
    // Knopf ist ohne Änderung gesperrt, Strg+S ruft saveRecipe direkt
    await (
      w.vm as unknown as { saveRecipe: () => Promise<boolean> }
    ).saveRecipe();
    await flushPromises();
    expect(toast).not.toHaveBeenCalledWith("Unverändert.", "success");
    expect(toast).toHaveBeenCalledWith(
      "Menge in Zeile 1 korrigieren.",
      "warning",
    );
  });

  it("mit Abschnitten: Zeile im Abschnitt und dessen Name", async () => {
    const w = await render(
      {
        ...recipe,
        sections: [{ section: "Teig" }, { section: "Füllung" }],
        ingredients: [
          {
            name: "Mehl",
            amounts: [{ amount: 200, unit: "g" }],
            section: "Teig",
          },
          {
            name: "Quark",
            amounts: [{ amount: 250, unit: "g" }],
            section: "Füllung",
          },
        ],
      },
      false,
      "",
      true,
    );
    await edit(w);
    await amounts(w)[1]!.setValue("viel");
    await saveButton(w).trigger("click");
    await flushPromises();
    expect(toast).toHaveBeenCalledWith(
      "Menge in Zeile 1 („Füllung“) korrigieren.",
      "warning",
    );
  });

  it("Ergibt rot: kein Speichern, Hinweis, Fokus", async () => {
    const w = await render(recipe, false, "", true);
    await edit(w);
    const yields = w.find(".yields-value");
    await yields.setValue("x");
    await saveButton(w).trigger("click");
    await flushPromises();
    expect(store.setRecipe).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      "Menge bei „Ergibt“ korrigieren.",
      "warning",
    );
    expect(document.activeElement).toBe(yields.element);
  });

  it("Zeit rot (U.20): kein Speichern, „Weitere Angaben“ offen, Fokus", async () => {
    const w = await render(recipe, false, "", true);
    await edit(w);
    const details = w.find<HTMLDetailsElement>("details.more-details");
    expect(details.element.open).toBe(false);
    const bake = w.find("#v2-bake_time");
    await bake.setValue("-5");
    await saveButton(w).trigger("click");
    await flushPromises();
    expect(store.setRecipe).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      "Backzeit korrigieren (Minuten als Zahl, z. B. 90 oder 1:30).",
      "warning",
    );
    expect(details.element.open).toBe(true);
    expect(document.activeElement).toBe(bake.element);
  });

  it("Verlassen-Sheet „Speichern“: bleibt im Editor", async () => {
    choose.mockResolvedValue("save");
    const w = await render(recipe, false, "", true);
    await edit(w);
    await amounts(w)[0]!.setValue("abc");
    expect(await leave.guard!()).toBe(false);
    await flushPromises();
    expect(store.setRecipe).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(amounts(w)[0]!.element);
  });

  it("nach der Korrektur speichert es den neuen Wert", async () => {
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const w = await render(recipe, false, "", true);
    await amounts(w)[0]!.setValue("abc");
    await amounts(w)[0]!.setValue("1,5");
    await saveButton(w).trigger("click");
    await flushPromises();
    const sent = store.setRecipe.mock.calls[0]![0] as Recipe;
    expect(sent.ingredients[0]!.amounts[0]!.amount).toBe(1.5);
  });
});

describe("Edit: Abschnitte (U.19)", () => {
  const ing = (name: string, section: string) => ({
    name,
    amounts: [{ amount: 1, unit: "" }],
    section,
  });
  const plain = {
    sections: [{ section: "" }],
    ingredients: [ing("Mehl", ""), ing("Zucker", "")],
    steps: [{ step: "Kneten", section: "" }],
  } as Partial<Recipe>;
  const twoParts = {
    sections: [{ section: "Teig" }, { section: "Füllung" }],
    ingredients: [ing("Mehl", "Teig"), ing("Quark", "Füllung")],
    steps: [
      { step: "Kneten", section: "Teig" },
      { step: "Rühren", section: "Füllung" },
    ],
  } as Partial<Recipe>;

  const body = () => new DOMWrapper(document.body);
  const headers = (w: VueWrapper) =>
    w.findAll(".section-title").map((h) => h.text());
  const sectionOf = (w: VueWrapper, name: string) =>
    w.find(`[data-section-name="${name}"]`);
  const rowNames = (w: VueWrapper, name: string) =>
    sectionOf(w, name)
      .findAll(".ingredient-row [data-field=name]")
      .map((f) => (f.element as HTMLTextAreaElement).value);
  const lastToast = () =>
    toast.mock.calls.at(-1) as [string, string, ToastOptions | undefined];

  async function fillNames(...values: string[]) {
    const inputs = body().findAll(".app-sheet input");
    for (const [i, v] of values.entries()) await inputs[i]!.setValue(v);
    await body().find(".section-name-confirm").trigger("click");
    await flushPromises();
  }
  async function sectionMenu(w: VueWrapper, name: string, item: string) {
    await sectionOf(w, name).find(".section-menu-toggle").trigger("click");
    await sectionOf(w, name)
      .findAll("[role=menuitem]")
      .find((i) => i.text().includes(item))!
      .trigger("click");
    await flushPromises();
  }
  const action = (text: string) =>
    body()
      .findAll(".app-action")
      .find((b) => b.text() === text);

  it("verwaiste Einträge: als Abschnitt vorne, Rezept gilt nicht als geändert (E-12)", async () => {
    const w = await render(
      {
        sections: [{ section: "Teig" }],
        ingredients: [ing("Mehl", "Teig"), ing("Perlen", "Deko")],
        steps: [{ step: "Backen", section: "Teig" }],
      },
      false,
      "",
      true,
    );
    expect(headers(w)).toEqual(["Deko", "Teig"]);
    expect(rowNames(w, "Deko")).toEqual(["Perlen"]);
    expect(statusText(w)).toBe("Gespeichert");
    expect(saveButton(w).attributes("disabled")).toBeDefined();
  });

  it("ohne Abschnitte: schlichte Listen ohne Rahmen, „In Abschnitte aufteilen …“", async () => {
    const w = await render(plain, false, "", true);
    expect(w.find(".section-header").exists()).toBe(false);
    expect(w.find(".section-card.card").exists()).toBe(false);
    expect(w.find(".section-plain").text()).toContain("Zutaten");
    expect(w.find(".section-split").text()).toBe("In Abschnitte aufteilen …");
    expect(w.find(".section-add").exists()).toBe(false);
  });

  it("Aufteilen: beide Namen Pflicht und verschieden, dann zwei benannte Abschnitte", async () => {
    const w = await render(plain, false, "", true);
    await w.find(".section-split").trigger("click");
    await flushPromises();
    const labels = body()
      .findAll(".app-sheet label")
      .map((l) => l.text());
    expect(labels).toEqual(["Bisheriger Teil heißt", "Neuer Abschnitt"]);

    await fillNames("Teig", "teig");
    expect(body().find(".app-sheet .invalid-feedback").text()).toBe(
      "„teig“ gibt es schon.",
    );
    expect(headers(w)).toEqual([]);

    await fillNames("Teig", "Füllung");
    expect(body().find(".app-sheet").exists()).toBe(false);
    expect(headers(w)).toEqual(["Teig", "Füllung"]);
    expect(rowNames(w, "Teig")).toEqual(["Mehl", "Zucker"]);
    expect(rowNames(w, "Füllung")).toEqual([]);
    expect(w.find(".section-add").exists()).toBe(true);
  });

  it("Umbenennen auf vorhandenen Namen: abgelehnt, Sheet bleibt", async () => {
    const w = await render(twoParts, false, "", true);
    await sectionMenu(w, "Füllung", "Umbenennen");
    await fillNames("TEIG");
    expect(body().find(".app-sheet .invalid-feedback").text()).toBe(
      "„TEIG“ gibt es schon.",
    );
    await fillNames("Quarkfüllung");
    expect(headers(w)).toEqual(["Teig", "Quarkfüllung"]);
    expect(rowNames(w, "Quarkfüllung")).toEqual(["Quark"]);
  });

  it("+ Abschnitt verlangt einen Namen; neben unbenanntem keine Kopie (E-13)", async () => {
    const w = await render(
      {
        sections: [{ section: "" }, { section: "Deko" }],
        ingredients: [ing("Mehl", ""), ing("Perlen", "Deko")],
        steps: [],
      },
      false,
      "",
      true,
    );
    expect(headers(w)).toEqual(["Ohne Überschrift", "Deko"]);
    await w.find(".section-add").trigger("click");
    await flushPromises();
    await fillNames("");
    expect(body().find(".app-sheet .invalid-feedback").text()).toBe(
      "Bitte einen Namen eingeben.",
    );
    await fillNames("Füllung");
    expect(headers(w)).toEqual(["Ohne Überschrift", "Deko", "Füllung"]);
    expect(rowNames(w, "Ohne Überschrift")).toEqual(["Mehl"]);
    expect(rowNames(w, "Füllung")).toEqual([]);
  });

  it("Menü: Nach unten verschiebt den Abschnitt", async () => {
    const w = await render(twoParts, false, "", true);
    await sectionMenu(w, "Teig", "Nach unten");
    expect(headers(w)).toEqual(["Füllung", "Teig"]);
  });

  it("Löschen mit Übernehmen: Wahl im Sheet, Rückgängig im Toast", async () => {
    const w = await render(twoParts, false, "", true);
    await sectionMenu(w, "Füllung", "Löschen");
    expect(body().find(".app-sheet-title").text()).toBe("„Füllung“ löschen?");
    expect(body().find(".app-action-text").text()).toContain(
      "Danach bleibt nur „Teig“",
    );
    expect(action("Abschnitt mit 1 Zutat und 1 Schritt löschen")).toBeDefined();
    await action("Inhalt in „Teig“ übernehmen")!.trigger("click");
    await flushPromises();

    // ein Abschnitt übrig: unbenannt, Gliederung weg
    expect(headers(w)).toEqual([]);
    expect(vmOf(w).current_recipe.ingredients.map((i) => i.section)).toEqual([
      "",
      "",
    ]);
    const [text, , options] = lastToast();
    expect(text).toBe("Abschnitt „Füllung“ gelöscht, Inhalt in „Teig“.");
    options!.action!.onClick();
    await flushPromises();
    expect(headers(w)).toEqual(["Teig", "Füllung"]);
    expect(rowNames(w, "Füllung")).toEqual(["Quark"]);
  });

  it("Mitlöschen kann das Rezept leeren: Speichern läuft in die Sperre", async () => {
    const w = await render(
      {
        sections: [{ section: "Teig" }, { section: "Füllung" }],
        ingredients: [ing("Quark", "Füllung")],
        steps: [],
      },
      false,
      "",
      true,
    );
    await sectionMenu(w, "Füllung", "Löschen");
    await action("Abschnitt mit 1 Zutat löschen")!.trigger("click");
    await flushPromises();
    expect(lastToast()[0]).toBe("Abschnitt „Füllung“ gelöscht.");
    expect(vmOf(w).current_recipe.ingredients).toEqual([]);

    await saveButton(w).trigger("click");
    await flushPromises();
    expect(store.setRecipe).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      "Ein Rezept braucht mindestens eine Zutat oder einen Schritt. Zum Entfernen das Rezept löschen.",
      "warning",
    );
  });

  /** Altbestand: Abschnitt „Deko“ fehlt in `sections`, „“ doppelt */
  const legacy = {
    sections: [{ section: "" }, { section: "" }],
    ingredients: [ing("Mehl", ""), ing("Perlen", "Deko")],
    steps: [{ step: "Backen", section: "" }],
  } as Partial<Recipe>;

  it("alter Entwurf: normalisiert, Zeitpunkt bleibt, Status „Entwurf gesichert“", async () => {
    const stored = {
      savedAt: "2026-11-16T08:00:00Z",
      recipe: { ...ORIGINAL, ...legacy, recipe_name: "Entwurf" },
    };
    localStorage.setItem("draft:r1", JSON.stringify(stored));
    const w = await render(legacy, false, "", true);
    expect(headers(w)).toEqual(["Deko", "Ohne Überschrift"]);
    expect(rowNames(w, "Deko")).toEqual(["Perlen"]);
    expect(w.find("[data-testid=draft-banner]").exists()).toBe(true);
    expect(statusText(w)).toBe("Entwurf gesichert");
    await new Promise((r) => setTimeout(r, 0));
    w.unmount();
    // nichts neu geschrieben: Normalisierung zählt nicht als Änderung
    expect(draft()!.savedAt).toBe("2026-11-16T08:00:00Z");
  });

  it("alter Entwurf, der nur durch die Normalisierung abweicht: „Gespeichert“", async () => {
    localStorage.setItem(
      "draft:r1",
      JSON.stringify({
        savedAt: "2026-11-16T08:00:00Z",
        recipe: { ...ORIGINAL, ...legacy },
      }),
    );
    const w = await render(legacy, false, "", true);
    expect(headers(w)).toEqual(["Deko", "Ohne Überschrift"]);
    expect(statusText(w)).toBe("Gespeichert");
    expect(saveButton(w).attributes("disabled")).toBeDefined();
  });

  it("KI-Import: Ergebnis (initRecipe) mit verwaistem Abschnitt, nicht geändert", async () => {
    // wie useImportPages: initRecipe(data.recipe), dann /edit
    const imported = initRecipe({
      recipe_uuid: "r1",
      recipe_name: "Lasagne",
      sections: [{ section: "Ragù" }],
      ingredients: [
        ing("Hack", "Ragù"),
        ing("Milch", "Béchamel"),
      ] as Recipe["ingredients"],
      steps: [{ step: "Schichten", section: "Schichten" }],
    });
    const w = await render(imported, false, "", true);
    expect(headers(w)).toEqual(["Béchamel", "Schichten", "Ragù"]);
    expect(rowNames(w, "Béchamel")).toEqual(["Milch"]);
    expect(statusText(w)).toBe("Gespeichert");
  });

  it("Duplikat (Kopie mit neuer ID) eines Altrezepts: normalisiert, nicht geändert", async () => {
    // wie Recipe.vue copyRecipe: deepCopyJSON, neue UUID, dann /edit
    const copy = deepCopyJSON({ ...ORIGINAL, ...legacy }) as Recipe;
    copy.recipe_uuid = "r1";
    const w = await render(copy, false, "", true);
    expect(headers(w)).toEqual(["Deko", "Ohne Überschrift"]);
    expect(vmOf(w).current_recipe.sections).toEqual([
      { section: "Deko" },
      { section: "" },
    ]);
    expect(statusText(w)).toBe("Gespeichert");
  });
  it("Speichern und Laden: Einträge bleiben in ihrem Abschnitt", async () => {
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const w = await render(plain, false, "", true);
    await w.find(".section-split").trigger("click");
    await flushPromises();
    await fillNames("Teig", "Füllung");
    await sectionOf(w, "Füllung")
      .find(".section-ingredients .row-add")
      .trigger("click");
    await flushPromises();
    await sectionOf(w, "Füllung")
      .find(".ingredient-row [data-field=name]")
      .setValue("Quark");
    await saveButton(w).trigger("click");
    await flushPromises();

    const sent = store.setRecipe.mock.calls[0]![0] as Recipe;
    expect(sent.sections).toEqual([
      { section: "Teig" },
      { section: "Füllung" },
    ]);
    w.unmount();

    const again = await render(
      JSON.parse(JSON.stringify(sent)) as Recipe,
      false,
      "",
      true,
    );
    expect(headers(again)).toEqual(["Teig", "Füllung"]);
    expect(rowNames(again, "Teig")).toEqual(["Mehl", "Zucker"]);
    expect(rowNames(again, "Füllung")).toEqual(["Quark"]);
    expect(statusText(again)).toBe("Gespeichert");
  });
});

describe("Edit: Bild nur verlinkt (E6, U.22)", () => {
  const LINK = "https://example.org/a.jpg";
  beforeEach(() => {
    (store as { canEdit?: boolean }).canEdit = true;
  });
  afterEach(() => {
    delete (store as { canEdit?: boolean }).canEdit;
  });
  const hint = (w: VueWrapper) => w.findComponent({ name: "LinkedImageHint" });

  it("http-Link ohne Foto: Hinweis unter dem Bild mit Rezept-ID", async () => {
    const w = await render({ imageurl: LINK }, false, LINK);
    expect(hint(w).exists()).toBe(true);
    expect(hint(w).props("recipeId")).toBe("r1");
    expect(hint(w).text()).toContain("Bild übernehmen");
  });

  it.each([
    ["eigenes Foto", { imageurl: LINK, first_image_id: "img-1" }],
    ["kein Link", { imageurl: null }],
  ] as const)("kein Hinweis: %s", async (_label, over) => {
    const w = await render(over);
    expect(hint(w).exists()).toBe(false);
  });

  it("ohne Bearbeitungsrecht bzw. nur auf diesem Gerät: kein Hinweis", async () => {
    delete (store as { canEdit?: boolean }).canEdit;
    expect(hint(await render({ imageurl: LINK })).exists()).toBe(false);
    (store as { canEdit?: boolean }).canEdit = true;
    store.localStatus = () => "pending";
    expect(hint(await render({ imageurl: LINK })).exists()).toBe(false);
  });

  it("gewähltes Foto blendet den Hinweis aus", async () => {
    const w = await render({ imageurl: LINK }, false, LINK);
    await chooseImage(w);
    expect(hint(w).exists()).toBe(false);
  });

  it("übernommen: Foto statt Link, Editor gilt weiter als unverändert", async () => {
    const w = await render({ imageurl: LINK }, false, LINK);
    hint(w).vm.$emit("adopted", {
      ...ORIGINAL,
      imageurl: null,
      first_image_id: "img-neu",
    });
    await flushPromises();

    expect(vmOf(w).current_recipe.imageurl).toBeNull();
    expect(vmOf(w).current_recipe.first_image_id).toBe("img-neu");
    expect(hint(w).exists()).toBe(false);
    expect(saveButton(w).attributes("disabled")).toBeDefined();
    expect(statusText(w)).toBe("Gespeichert");
  });

  it("übernommen bei offenen Änderungen: Speichern schickt keinen Link mehr", async () => {
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const w = await render({ imageurl: LINK }, false, LINK);
    await edit(w);
    hint(w).vm.$emit("adopted", {
      ...ORIGINAL,
      imageurl: null,
      first_image_id: "img-neu",
    });
    await flushPromises();
    expect(saveButton(w).attributes("disabled")).toBeUndefined();

    await saveButton(w).trigger("click");
    await flushPromises();
    expect(store.setRecipe).toHaveBeenCalledWith(
      expect.objectContaining({
        recipe_name: "Birnenkuchen",
        imageurl: null,
        first_image_id: "img-neu",
      }),
      expect.anything(),
    );
  });
});

describe("12.4: Basis im Editor und Konflikt", () => {
  const current = (over: Partial<RecipeDetail> = {}): RecipeDetail =>
    ({
      id: "r1",
      recipe_name: "Apfelkuchen (anderswo)",
      data: { sections: [{ section: "" }], ingredients: [], steps: [] },
      tags: [],
      first_image_id: null,
      created_by: "user-b",
      updated_by: "user-b",
      created_at: "2026-11-20T10:00:00Z",
      updated_at: "2026-11-24T10:00:00Z",
      revision: "rev-fremd",
      ...over,
    }) as RecipeDetail;
  const conflict = (detail = current()) =>
    ({ status: "failed", error: new ConflictError(null, detail) }) as const;
  const condition = (call: number) =>
    store.setRecipe.mock.calls[call]![1] as {
      baseRevision: string | null;
      revision: string;
    };
  /** Rückfrage zum Konflikt (nicht das Verlassen-Sheet) */
  const conflictSheets = () =>
    choose.mock.calls
      .map((c) => c[0] as { title: string; actions: { key: string }[] })
      .filter((o) => o.title.includes("inzwischen geändert"));

  it("speichert gegen die geladene Revision, frisch je Versuch, nie im Rezept", async () => {
    store.setRecipe.mockResolvedValue({
      status: "saved",
      detail: { ...current(), revision: "rev-2" },
    });
    const w = await render();
    await editAndSave(w);
    await edit(w, "Zweiter Stand");
    await saveButton(w).trigger("click");
    await flushPromises();

    expect(condition(0).baseRevision).toBe("rev-1");
    // Antwort-Revision wird Basis des nächsten Speicherns
    expect(condition(1).baseRevision).toBe("rev-2");
    expect(condition(0).revision).not.toBe(condition(1).revision);
    expect(condition(0).revision).not.toBe("rev-1");
    const sent = store.setRecipe.mock.calls[0]![0] as Recipe;
    expect(sent).not.toHaveProperty("revision");
  });

  it("409: Minimal-Sheet mit Titel; Abbrechen lässt Editor und Entwurf", async () => {
    store.setRecipe.mockResolvedValue(conflict());
    choose.mockResolvedValue(null);
    const w = await render();
    await edit(w);
    w.unmount(); // Entwurf sichern
    const w2 = await render();
    await saveButton(w2).trigger("click");
    await flushPromises();

    expect(choose).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "„Birnenkuchen“ wurde inzwischen geändert",
        actions: [
          { key: "mine", label: "Meine übernehmen", variant: "primary" },
          { key: "theirs", label: "Meine verwerfen", variant: "danger" },
        ],
        cancelLabel: "Abbrechen",
      }),
    );
    expect(toast).not.toHaveBeenCalledWith("Gespeichert.", "success");
    expect(vmOf(w2).current_recipe.recipe_name).toBe("Birnenkuchen");
    expect(draft()?.recipe.recipe_name).toBe("Birnenkuchen");
    expect(statusText(w2)).not.toBe("Gespeichert");
  });

  it("„Meine übernehmen“: PUT mit Basis current.revision, danach gespeichert", async () => {
    store.setRecipe.mockResolvedValueOnce(conflict()).mockResolvedValueOnce({
      status: "saved",
      detail: { ...current(), revision: "rev-meins" },
    });
    choose.mockResolvedValue("mine");
    const w = await render();
    await editAndSave(w);

    expect(store.setRecipe).toHaveBeenCalledTimes(2);
    expect(condition(1).baseRevision).toBe("rev-fremd");
    expect((store.setRecipe.mock.calls[1]![0] as Recipe).recipe_name).toBe(
      "Birnenkuchen",
    );
    expect(toast).toHaveBeenCalledWith("Gespeichert.", "success");
    expect(statusText(w)).toBe("Gespeichert");
    expect(draft()).toBeNull();
  });

  it("„Meine verwerfen“: Editor zeigt den Server, Entwurf weg, nicht geändert", async () => {
    store.setRecipe.mockResolvedValue(conflict());
    choose.mockResolvedValue("theirs");
    const w = await render();
    await edit(w);
    w.unmount();
    const w2 = await render();
    await saveButton(w2).trigger("click");
    await flushPromises();

    expect(vmOf(w2).current_recipe.recipe_name).toBe("Apfelkuchen (anderswo)");
    expect(vmOf(w2).current_recipe).not.toHaveProperty("revision");
    expect(draft()).toBeNull();
    expect(statusText(w2)).toBe("Gespeichert");
    expect(saveButton(w2).attributes("disabled")).toBeDefined();

    // Nächstes Speichern beruht auf der Serverfassung
    store.setRecipe.mockResolvedValue({ status: "saved" });
    await edit(w2, "Danach");
    await saveButton(w2).trigger("click");
    await flushPromises();
    expect(condition(1).baseRevision).toBe("rev-fremd");
  });

  it("verlorene Antwort: eigene Revision im 409 → kein Sheet, neuer PUT mit dieser Basis", async () => {
    const own: string[] = [];
    store.setRecipe.mockImplementation(
      async (_r: Recipe, c: { revision: string }) => {
        own.push(c.revision);
        if (own.length === 1) {
          // PUT kam an, die Antwort nicht
          return { status: "failed", error: new ApiTimeoutError(15_000) };
        }
        if (own.length === 2) {
          return conflict(current({ revision: own[0]! }));
        }
        return { status: "saved", detail: { ...current(), revision: "rev-3" } };
      },
    );
    const w = await render();
    await editAndSave(w);
    expect(toast).toHaveBeenCalledWith(
      "Rezept nicht gespeichert: keine Verbindung zum Server.",
      "danger",
    );

    await saveButton(w).trigger("click");
    await flushPromises();

    expect(conflictSheets()).toEqual([]);
    expect(store.setRecipe).toHaveBeenCalledTimes(3);
    expect(condition(1).baseRevision).toBe("rev-1");
    expect(condition(2).baseRevision).toBe(own[0]);
    expect(toast).toHaveBeenCalledWith("Gespeichert.", "success");
    expect(statusText(w)).toBe("Gespeichert");
  });

  it("Nacharbeit 1: dreimal eigene Revision im 409 → kein Sheet, Meldung, Basis = Server; nächstes Speichern normal", async () => {
    const own: string[] = [];
    store.setRecipe.mockImplementation(
      async (_r: Recipe, c: { revision: string }) => {
        own.push(c.revision);
        if (own.length === 1) {
          return { status: "failed", error: new ApiTimeoutError(15_000) };
        }
        if (own.length <= 4) {
          // Server meldet jedes Mal den eben gesendeten, eigenen Stand
          // (praktisch nur bei wiederholt verlorenen Antworten; Grenze)
          return conflict(current({ revision: c.revision }));
        }
        return {
          status: "saved",
          detail: { ...current(), revision: "rev-ok" },
        };
      },
    );
    const w = await render();
    await editAndSave(w);
    await saveButton(w).trigger("click");
    await flushPromises();

    expect(store.setRecipe).toHaveBeenCalledTimes(4); // 1 + höchstens 3
    expect(conflictSheets()).toEqual([]);
    expect(toast).toHaveBeenCalledWith(
      "Rezept nicht gespeichert: die Antwort des Servers ging wiederholt verloren, bitte erneut speichern.",
      "danger",
    );

    await saveButton(w).trigger("click");
    await flushPromises();
    expect(condition(4).baseRevision).toBe(own[3]);
    expect(toast).toHaveBeenCalledWith("Gespeichert.", "success");
  });

  it("Nacharbeit 1: neue Basis zieht einen vorhandenen Entwurf nach", async () => {
    const own: string[] = [];
    store.setRecipe.mockImplementation(
      async (_r: Recipe, c: { revision: string }) => {
        own.push(c.revision);
        if (own.length === 1) {
          return { status: "failed", error: new ApiTimeoutError(15_000) };
        }
        if (own.length === 2) return conflict(current({ revision: own[0]! }));
        return { status: "failed", error: new OfflineError() };
      },
    );
    const w = await render();
    await edit(w);
    w.unmount(); // Entwurf mit Basis rev-1
    expect(JSON.parse(localStorage.getItem("draft:r1")!).baseRevision).toBe(
      "rev-1",
    );
    const w2 = await render();
    await saveButton(w2).trigger("click"); // Timeout
    await flushPromises();
    await saveButton(w2).trigger("click"); // eigene Revision, dann offline
    await flushPromises();

    // Der Entwurf beruht jetzt auf dem eigenen Stand des Servers
    expect(JSON.parse(localStorage.getItem("draft:r1")!).baseRevision).toBe(
      own[0],
    );
    expect(conflictSheets()).toEqual([]);
  });

  it("Nacharbeit 1: Sheet-Texte, normal und bei Basis ohne Revision (O17)", async () => {
    choose.mockResolvedValue(null);
    store.setRecipe.mockResolvedValue(conflict());
    const w = await render();
    await editAndSave(w);
    const normal = choose.mock.calls.at(-1)![0] as {
      title: string;
      text: string;
    };
    expect(normal.title).toBe("„Birnenkuchen“ wurde inzwischen geändert");
    expect(normal.text).toContain("Seit du es geöffnet hast");
    expect(normal.text).toContain("überschreibt den neueren Stand");

    store.setRecipe.mockResolvedValue({
      status: "failed",
      error: new ConflictError(null, current(), true),
    });
    await edit(w, "Altentwurf");
    await saveButton(w).trigger("click");
    await flushPromises();
    const o17 = choose.mock.calls.at(-1)![0] as { title: string; text: string };
    expect(o17.title).toBe("„Altentwurf“: Stand auf dem Server weicht ab");
    expect(o17.text).toContain("weicht von deinem Entwurf ab");
    expect(o17.text).not.toContain("anderswo gespeichert");
  });

  it("fremde Revision trotz früher gesendeter: Sheet", async () => {
    store.setRecipe
      .mockResolvedValueOnce({
        status: "failed",
        error: new ApiTimeoutError(15_000),
      })
      .mockResolvedValueOnce(conflict());
    choose.mockResolvedValue(null);
    const w = await render();
    await editAndSave(w);
    await saveButton(w).trigger("click");
    await flushPromises();

    expect(store.setRecipe).toHaveBeenCalledTimes(2);
    expect(conflictSheets()).toHaveLength(1);
  });

  it("wiederhergestellter Entwurf speichert gegen seine Basis; Server inzwischen anders → Sheet", async () => {
    localStorage.setItem(
      "draft:r1",
      JSON.stringify({
        savedAt: "2026-11-20T10:00:00Z",
        recipe: { ...ORIGINAL, recipe_name: "Entwurf" },
        baseRevision: "rev-alt",
      }),
    );
    store.setRecipe.mockResolvedValue(conflict());
    choose.mockResolvedValue(null);
    const w = await render();
    expect(vmOf(w).current_recipe.recipe_name).toBe("Entwurf");

    await saveButton(w).trigger("click");
    await flushPromises();

    expect(condition(0).baseRevision).toBe("rev-alt");
    expect(conflictSheets()).toHaveLength(1);
    // Entwurf behält seine Basis über das Neuladen hinweg
    w.unmount();
    expect(JSON.parse(localStorage.getItem("draft:r1")!).baseRevision).toBe(
      "rev-alt",
    );
  });

  it("Entwurf trägt die Basis; Banner-Verwerfen gilt wieder die geladene", async () => {
    const w = await render();
    await edit(w);
    w.unmount();
    expect(JSON.parse(localStorage.getItem("draft:r1")!).baseRevision).toBe(
      "rev-1",
    );

    localStorage.setItem(
      "draft:r1",
      JSON.stringify({
        savedAt: "2026-11-20T10:00:00Z",
        recipe: { ...ORIGINAL, recipe_name: "Entwurf" },
        baseRevision: "rev-alt",
      }),
    );
    const w2 = await render();
    await w2.find(".draft-banner-discard").trigger("click");
    store.setRecipe.mockResolvedValue({ status: "saved" });
    await edit(w2, "Neu");
    await saveButton(w2).trigger("click");
    await flushPromises();
    expect(condition(0).baseRevision).toBe("rev-1");
  });

  it("Altentwurf ohne Revision: Basis unbekannt (O17), Store entscheidet", async () => {
    localStorage.setItem(
      "draft:r1",
      JSON.stringify({ ...ORIGINAL, recipe_name: "Altentwurf" }),
    );
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const w = await render();
    await saveButton(w).trigger("click");
    await flushPromises();
    expect(condition(0).baseRevision).toBeNull();
    expect(toast).toHaveBeenCalledWith("Gespeichert.", "success");
  });

  it("Altentwurf ohne Revision, Server abweichend: Sheet", async () => {
    localStorage.setItem(
      "draft:r1",
      JSON.stringify({ ...ORIGINAL, recipe_name: "Altentwurf" }),
    );
    store.setRecipe.mockResolvedValue(conflict());
    choose.mockResolvedValue(null);
    const w = await render();
    await saveButton(w).trigger("click");
    await flushPromises();
    expect(conflictSheets()).toHaveLength(1);
  });

  it("lastUpdated nur an der gesendeten Kopie: Entwurf nach failed unverändert", async () => {
    store.setRecipe.mockResolvedValue({
      status: "failed",
      error: new OfflineError(),
    });
    const w = await render({ lastUpdated: "2026-11-01T08:00:00Z" });
    await editAndSave(w);

    const sent = store.setRecipe.mock.calls[0]![0] as Recipe;
    expect(sent.lastUpdated).not.toBe("2026-11-01T08:00:00Z");
    expect(vmOf(w).current_recipe.lastUpdated).toBe("2026-11-01T08:00:00Z");
    w.unmount();
    expect(draft()?.recipe.lastUpdated).toBe("2026-11-01T08:00:00Z");
  });

  it("Verlassen-Sheet „Speichern“ mit 409: Navigation bricht ab, Konflikt-Sheet folgt", async () => {
    store.setRecipe.mockResolvedValue(conflict());
    choose.mockResolvedValueOnce("save").mockResolvedValueOnce(null);
    const w = await render();
    await edit(w);

    expect(await leave.guard!()).toBe(false);
    await flushPromises();

    expect(choose).toHaveBeenCalledTimes(2);
    expect(conflictSheets()).toHaveLength(1);
    expect(vmOf(w).current_recipe.recipe_name).toBe("Birnenkuchen");
  });

  it("Bild übernommen: Revision der Antwort wird Basis (kein Konflikt mit sich selbst)", async () => {
    const LINK = "https://example.org/a.jpg";
    (store as { canEdit?: boolean }).canEdit = true;
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const w = await render({ imageurl: LINK }, false, LINK);
    w.findComponent({ name: "LinkedImageHint" }).vm.$emit(
      "adopted",
      { ...ORIGINAL, imageurl: null, first_image_id: "img-neu" },
      "rev-bild",
    );
    await flushPromises();
    await editAndSave(w);
    expect(condition(0).baseRevision).toBe("rev-bild");
    delete (store as { canEdit?: boolean }).canEdit;
  });
});

describe("12.6: offline speichern im Editor", () => {
  type Condition = {
    baseRevision: string | null;
    revision: string;
    sent?: string[];
    baseRecipe?: Recipe | null;
  };
  const condition = (call: number) =>
    store.setRecipe.mock.calls[call]![1] as Condition;
  /** Wie der Store bei Ausfall: vorgemerkt mit der gesendeten Revision */
  const queuedWithSent = () =>
    store.setRecipe.mockImplementation(async (_r: Recipe, cond: Condition) => ({
      status: "local",
      update: { changeId: cond.revision, queued: "added" },
    }));

  it("Timeout bzw. offline: Toast „wird übertragen“, Vormerkung mit derselben Revision, sie wird Basis", async () => {
    queuedWithSent();
    const w = await render();
    await editAndSave(w);

    // Der Store bekommt gesendete Revisionen und die Basisfassung mit
    const first = condition(0);
    expect(first.baseRevision).toBe("rev-1");
    expect(first.sent).toEqual([first.revision]);
    expect(first.baseRecipe?.recipe_name).toBe("Apfelkuchen");
    expect(toast).toHaveBeenCalledWith(LOCAL_PENDING_TEXT, "warning");
    expect(LOCAL_PENDING_TEXT).toBe(
      "Auf diesem Gerät gespeichert, wird übertragen, sobald eine Verbindung besteht.",
    );
    expect(saveButton(w).attributes("disabled")).toBeDefined();

    // Nächstes Speichern beruht auf der `changeId` des Eintrags
    await edit(w, "Dritter Stand");
    await saveButton(w).trigger("click");
    await flushPromises();
    expect(condition(1).baseRevision).toBe(first.revision);
  });

  it("Kopfleiste: „Geändert auf diesem Gerät“ bei offener Änderung, auch bei Konflikt", async () => {
    store.localStatus = (id) => (id === "r1" ? "changed" : null);
    expect(statusText(await render())).toBe("Geändert auf diesem Gerät");
    store.localStatus = (id) => (id === "r1" ? "updateRejected" : null);
    expect(statusText(await render())).toBe("Geändert auf diesem Gerät");
  });

  it("Bearbeitung bei Konflikt: Hinweis, dass erst nach der Entscheidung übertragen wird", async () => {
    store.setRecipe.mockResolvedValue({
      status: "local",
      update: { changeId: "c9", state: "conflict", queued: "edited" },
    });
    const w = await render();
    await editAndSave(w);
    expect(toast).toHaveBeenCalledWith(LOCAL_DECISION_TEXT, "warning");
  });

  it("Öffnen mit Konflikt: Minimal-Sheet mit drei Optionen; Abbrechen lässt alles", async () => {
    store.localStatus = (id) => (id === "r1" ? "conflict" : null);
    store.updateStates = { r1: { state: "conflict" } };
    store.recipes = [structuredClone(ORIGINAL)];
    choose.mockResolvedValue(null);

    const w = await render();

    expect(choose).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: "„Apfelkuchen“ wurde inzwischen geändert",
        actions: [
          { key: "mine", label: "Meine übernehmen", variant: "primary" },
          { key: "copy", label: "Meine als Kopie behalten" },
          { key: "theirs", label: "Meine verwerfen", variant: "danger" },
        ],
        cancelLabel: "Abbrechen",
      }),
    );
    expect(store.discardMine).not.toHaveBeenCalled();
    expect(store.keepMine).not.toHaveBeenCalled();
    expect(vmOf(w).current_recipe.recipe_name).toBe("Apfelkuchen");
    store.recipes = [];
  });

  it("Öffnen mit „Auf dem Server gelöscht“: Verwerfen führt zur Übersicht", async () => {
    store.localStatus = (id) => (id === "r1" ? "gone" : null);
    store.updateStates = { r1: { state: "gone" } };
    store.recipes = [structuredClone(ORIGINAL)];
    // Verwerfen nimmt das Rezept von diesem Gerät
    store.discardMine.mockImplementation(async () => {
      store.updateStates = {};
      store.recipes = [];
      return { status: "discarded" };
    });
    choose.mockResolvedValue("theirs");

    await render();
    await flushPromises();

    expect(choose).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "„Apfelkuchen“ wurde auf dem Server gelöscht",
        actions: [
          { key: "recreate", label: "Wieder anlegen", variant: "primary" },
          { key: "theirs", label: "Verwerfen", variant: "danger" },
        ],
      }),
    );
    expect(store.discardMine).toHaveBeenCalledWith("r1");
    expect(router.replace).toHaveBeenCalledWith("/");
  });

  it("online mit offenem Eintrag: „wird jetzt übertragen“ statt „sobald eine Verbindung besteht“", async () => {
    store.setRecipe.mockResolvedValue({
      status: "local",
      update: { changeId: "c7", queued: "edited", sending: true },
    });
    const w = await render();
    await editAndSave(w);
    expect(toast).toHaveBeenCalledWith(LOCAL_SENDING_TEXT, "info");
    expect(toast).not.toHaveBeenCalledWith(LOCAL_PENDING_TEXT, "warning");
  });

  it("Entscheidung von außen (Toast „Ansehen“): Editor ohne Änderungen lädt neu bzw. geht zur Übersicht", async () => {
    const status = ref<LocalStatus | null>("changed");
    store.localStatus = (id) => (id === "r1" ? status.value : null);
    store.recipes = [structuredClone(ORIGINAL)];
    await render();
    expect(choose).not.toHaveBeenCalled();
    const loadsBefore = loadCalls.length;

    // Verworfen bzw. übertragen: neu laden
    status.value = null;
    await flushPromises();
    expect(loadCalls.length).toBe(loadsBefore + 1);

    // Konflikt aus der Übertragung: kein Sheet, nichts geladen
    status.value = "changed";
    await flushPromises();
    status.value = "conflict";
    await flushPromises();
    expect(choose).not.toHaveBeenCalled();
    expect(loadCalls.length).toBe(loadsBefore + 1);

    // „gelöscht“ verworfen: Rezept weg → Übersicht
    store.recipes = [];
    status.value = null;
    await flushPromises();
    expect(router.replace).toHaveBeenCalledWith("/");
  });

  it("Entscheidung von außen mit ungesicherten Änderungen: Editor bleibt, nichts geladen", async () => {
    const status = ref<LocalStatus | null>("conflict");
    store.localStatus = (id) => (id === "r1" ? status.value : null);
    store.updateStates = { r1: { state: "conflict" } };
    store.recipes = [structuredClone(ORIGINAL)];
    choose.mockResolvedValue(null);
    const w = await render();
    await edit(w);
    const loadsBefore = loadCalls.length;
    status.value = null;
    await flushPromises();
    expect(loadCalls.length).toBe(loadsBefore);
    expect(vmOf(w).current_recipe.recipe_name).toBe("Birnenkuchen");
    store.recipes = [];
  });
});
