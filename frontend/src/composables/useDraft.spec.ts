import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import { mount, type VueWrapper } from "@vue/test-utils";
import { parseDraft, useDraft, type DraftEntry } from "@/composables/useDraft";
import type { Recipe } from "@/types/recipe";

function recipe(name = "A"): Recipe {
  return {
    recipe_uuid: "r1",
    recipe_name: name,
    lastUpdated: "",
    ingredients: [],
    steps: [],
    // wie im Editor (Regel 1): nie ohne Abschnitt
    sections: [{ section: "" }],
  };
}

/** Gespeicherter Entwurf zu r1 im neuen Format */
function stored1(): DraftEntry {
  return JSON.parse(localStorage.getItem("draft:r1")!) as DraftEntry;
}

// Gemountete Instanzen; afterEach baut sie ab, sonst bleiben ihre
// beforeunload-Listener aktiv und machen Tests anderer Instanzen grün.
const mounted: VueWrapper[] = [];

function setup(initial: Recipe | null = recipe(), dirty = true) {
  const uuid = ref("r1");
  const rec = ref<Recipe | null>(initial);
  const isDirty = ref(dirty);
  let api!: ReturnType<typeof useDraft>;
  const wrapper = mount(
    defineComponent({
      setup() {
        api = useDraft(uuid, rec, isDirty);
        return () => h("div");
      },
    }),
  );
  mounted.push(wrapper);
  return { uuid, rec, isDirty, api, wrapper };
}

describe("useDraft", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
    vi.useRealTimers();
  });

  it("erkennt einen vorhandenen Entwurf beim Start", () => {
    localStorage.setItem("draft:r1", JSON.stringify(recipe("alt")));
    expect(setup().api.hasDraft.value).toBe(true);
  });

  it("hat ohne Entwurf hasDraft = false", () => {
    expect(setup().api.hasDraft.value).toBe(false);
  });

  it("sichert nach der Verzögerung, wenn geändert", async () => {
    const { rec } = setup();
    rec.value!.recipe_name = "B";
    await nextTick();
    expect(localStorage.getItem("draft:r1")).toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    const stored = stored1();
    expect(stored.recipe.recipe_name).toBe("B");
  });

  it("sichert nichts, solange das Rezept nicht geändert ist", async () => {
    const { rec } = setup(recipe(), false);
    rec.value!.recipe_name = "B";
    await vi.advanceTimersByTimeAsync(3000);
    expect(localStorage.getItem("draft:r1")).toBeNull();
  });

  it("sichert beim Entfernen der Komponente, wenn geändert", () => {
    const { wrapper } = setup();
    wrapper.unmount();
    expect(localStorage.getItem("draft:r1")).not.toBeNull();
  });

  it("sichert beim Entfernen nicht, wenn nicht geändert", () => {
    const { wrapper } = setup(recipe(), false);
    wrapper.unmount();
    expect(localStorage.getItem("draft:r1")).toBeNull();
  });

  it("sichert bei beforeunload", () => {
    // Eigener Name: Ein übrig gebliebener Listener einer früheren Instanz
    // schriebe denselben Schlüssel, aber nicht diesen Inhalt.
    setup(recipe("aktuell"));
    window.dispatchEvent(new Event("beforeunload"));
    const stored = stored1();
    expect(stored.recipe.recipe_name).toBe("aktuell");
  });

  it("stellt den Entwurf wieder her", () => {
    localStorage.setItem("draft:r1", JSON.stringify(recipe("Entwurf")));
    const { rec, api } = setup(recipe("Original"), false);
    api.restoreDraft();
    expect(rec.value!.recipe_name).toBe("Entwurf");
  });

  it("stellt ohne Entwurf nichts her", () => {
    const { rec, api } = setup(recipe("Original"), false);
    api.restoreDraft();
    expect(rec.value!.recipe_name).toBe("Original");
  });

  it("verwirft einen defekten Entwurf beim Wiederherstellen", () => {
    localStorage.setItem("draft:r1", "{kaputt");
    const { rec, api } = setup(recipe("Original"), false);
    expect(api.hasDraft.value).toBe(true);
    api.restoreDraft();
    expect(rec.value!.recipe_name).toBe("Original");
    expect(api.hasDraft.value).toBe(false);
    expect(localStorage.getItem("draft:r1")).toBeNull();
  });

  it("verwirft den Entwurf", () => {
    localStorage.setItem("draft:r1", JSON.stringify(recipe()));
    const { api } = setup();
    api.discardDraft();
    expect(api.hasDraft.value).toBe(false);
    expect(localStorage.getItem("draft:r1")).toBeNull();
  });

  it("aktualisiert hasDraft beim Wechsel der UUID", async () => {
    localStorage.setItem("draft:r2", JSON.stringify(recipe()));
    const { uuid, api } = setup();
    expect(api.hasDraft.value).toBe(false);
    uuid.value = "r2";
    await nextTick();
    expect(api.hasDraft.value).toBe(true);
  });
});

describe("useDraft: draftState und Zeitstempel", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-17T13:20:00Z"));
  });
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("none → pending sofort → saved nach dem Sichern, mit Zeitpunkt", async () => {
    const { rec, api } = setup();
    expect(api.draftState.value).toBe("none");

    rec.value!.recipe_name = "B";
    expect(api.draftState.value).toBe("pending");

    await vi.advanceTimersByTimeAsync(2000);
    expect(api.draftState.value).toBe("saved");
    expect(api.draftSavedAt.value).toBe("2026-11-17T13:20:02.000Z");
    expect(api.hasDraft.value).toBe(true);
    expect(stored1().savedAt).toBe("2026-11-17T13:20:02.000Z");

    rec.value!.recipe_name = "C";
    expect(api.draftState.value).toBe("pending");
  });

  it("bleibt none, solange nichts geändert ist", () => {
    const { rec, api } = setup(recipe(), false);
    rec.value!.recipe_name = "B";
    expect(api.draftState.value).toBe("none");
  });

  it("stellt einen Entwurf mit Zeit her: restoredFrom und saved", () => {
    localStorage.setItem(
      "draft:r1",
      JSON.stringify({
        savedAt: "2026-11-17T13:20:00Z",
        recipe: recipe("Entwurf"),
      }),
    );
    const { rec, api } = setup(recipe("Original"));
    expect(api.restoreDraft()).toBe(true);
    expect(rec.value!.recipe_name).toBe("Entwurf");
    expect(api.restoredFrom.value).toBe("2026-11-17T13:20:00Z");
    expect(api.draftState.value).toBe("saved");
  });

  it("wiederhergestellt und unverändert: Zeitpunkt bleibt (Sichern, Abbau, flushDraft)", async () => {
    const entry = { savedAt: "2026-11-16T08:00:00Z", recipe: recipe("Montag") };
    localStorage.setItem("draft:r1", JSON.stringify(entry));
    const { api, wrapper } = setup(recipe("Original"));
    api.restoreDraft();

    await vi.advanceTimersByTimeAsync(5000);
    expect(stored1()).toEqual(entry);
    expect(api.draftState.value).toBe("saved");

    expect(api.flushDraft()).toBe(true);
    expect(stored1()).toEqual(entry);

    wrapper.unmount();
    expect(stored1()).toEqual(entry);
  });

  it("Änderung zurückgenommen: kein neuer Zeitpunkt, wieder saved", async () => {
    const entry = { savedAt: "2026-11-16T08:00:00Z", recipe: recipe("Montag") };
    localStorage.setItem("draft:r1", JSON.stringify(entry));
    const { rec, api } = setup(recipe("Original"));
    api.restoreDraft();

    rec.value!.recipe_name = "Dienstag";
    expect(api.draftState.value).toBe("pending");
    rec.value!.recipe_name = "Montag";
    await vi.advanceTimersByTimeAsync(2000);
    expect(api.draftState.value).toBe("saved");
    expect(stored1()).toEqual(entry);

    // echte Änderung: neuer Zeitpunkt
    rec.value!.recipe_name = "Dienstag";
    await vi.advanceTimersByTimeAsync(2000);
    expect(stored1().savedAt).toBe("2026-11-17T13:20:04.000Z");
  });

  it("flushDraft schreibt sofort; ohne Änderung nichts zu tun", () => {
    const clean = setup(recipe(), false);
    expect(clean.api.flushDraft()).toBe(true);
    expect(localStorage.getItem("draft:r1")).toBeNull();

    const dirty = setup();
    dirty.rec.value!.recipe_name = "B";
    expect(dirty.api.flushDraft()).toBe(true);
    expect(stored1().recipe.recipe_name).toBe("B");
  });

  it("liest Entwürfe im Altformat (ohne Zeit)", () => {
    localStorage.setItem("draft:r1", JSON.stringify(recipe("Alt")));
    const { rec, api } = setup(recipe("Original"));
    expect(api.peekDraft()).toEqual({ savedAt: null, recipe: recipe("Alt") });
    expect(api.restoreDraft()).toBe(true);
    expect(rec.value!.recipe_name).toBe("Alt");
    expect(api.restoredFrom.value).toBeNull();
  });

  it("restoreDraft ohne Entwurf liefert false", () => {
    expect(setup().api.restoreDraft()).toBe(false);
  });

  it("setItem scheitert: kein Fehler, Zustand bleibt pending", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const real = localStorage;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => real.getItem(k),
      removeItem: (k: string) => real.removeItem(k),
      setItem: () => {
        throw new DOMException("voll", "QuotaExceededError");
      },
    });
    const { rec, api, wrapper } = setup();

    rec.value!.recipe_name = "B";
    await vi.advanceTimersByTimeAsync(2000);
    expect(api.draftState.value).toBe("pending");
    expect(api.hasDraft.value).toBe(false);
    expect(warn).toHaveBeenCalled();
    expect(api.flushDraft()).toBe(false);

    // auch beim Entfernen und bei beforeunload keine Ausnahme
    expect(() => window.dispatchEvent(new Event("beforeunload"))).not.toThrow();
    expect(() => wrapper.unmount()).not.toThrow();
    vi.unstubAllGlobals();
  });

  it("nach dem Abbau schreibt der verzögerte Watcher nicht mehr (W.82)", async () => {
    // Abbau-Schreiben scheitert (Speicher voll); der verzögerte Watcher stand
    // noch aus. Früher schrieb er 2 s später doch, in den dann wieder
    // verfügbaren Speicher, mit neuem Zeitpunkt (wackeliger Edit.spec).
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const real = localStorage;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => real.getItem(k),
      removeItem: (k: string) => real.removeItem(k),
      setItem: () => {
        throw new DOMException("voll", "QuotaExceededError");
      },
    });
    const { rec, wrapper } = setup();
    rec.value!.recipe_name = "B";
    await nextTick();
    wrapper.unmount();
    vi.unstubAllGlobals();

    await vi.advanceTimersByTimeAsync(2000);
    expect(localStorage.getItem("draft:r1")).toBeNull();
  });

  it("discardDraft setzt none; putDraft legt den Entwurf mit seiner Zeit wieder ab", () => {
    const entry = { savedAt: "2026-11-17T13:20:00Z", recipe: recipe("E") };
    localStorage.setItem("draft:r1", JSON.stringify(entry));
    const { api } = setup();
    api.restoreDraft();
    const peeked = api.peekDraft()!;

    api.discardDraft();
    expect(api.draftState.value).toBe("none");
    expect(localStorage.getItem("draft:r1")).toBeNull();

    expect(api.putDraft(peeked)).toBe(true);
    expect(stored1()).toEqual(entry);
    expect(api.draftState.value).toBe("saved");
    expect(api.hasDraft.value).toBe(true);
  });
});

describe("parseDraft: Zeiten älterer Entwürfe (U.20)", () => {
  it("rechnet Text in Minuten um, neues und altes Format", () => {
    const old = {
      ...recipe(),
      total_time: "1h 30 Min.",
      bake_time: "ca. 5 Min",
    };
    const wrapped = parseDraft(JSON.stringify({ savedAt: "t", recipe: old }))!;
    const bare = parseDraft(JSON.stringify(old))!;
    for (const { recipe: r } of [wrapped, bare]) {
      expect(r.total_time).toBe(90);
      expect(r.bake_time).toBeNull();
      expect(r.notes).toBe("Backzeit: ca. 5 Min");
    }
  });
});

describe("parseDraft: Abschnitte älterer Entwürfe (U.19)", () => {
  it("verwaiste vorne, doppeltes „“ entfällt, neues und altes Format", () => {
    const old = {
      ...recipe(),
      sections: [{ section: "" }, { section: "" }],
      ingredients: [
        { name: "Mehl", amounts: [], section: "" },
        { name: "Perlen", amounts: [], section: "Deko" },
      ],
      steps: [{ step: "Backen" }],
    };
    const wrapped = parseDraft(JSON.stringify({ savedAt: "t", recipe: old }))!;
    const bare = parseDraft(JSON.stringify(old))!;
    for (const { recipe: r } of [wrapped, bare]) {
      expect(r.sections).toEqual([{ section: "Deko" }, { section: "" }]);
      expect(r.steps[0]!.section).toBe("");
    }
    expect(wrapped.savedAt).toBe("t");
  });
});

describe("useDraft je Nutzer (7.1)", () => {
  const mountedHere: VueWrapper[] = [];
  beforeEach(() => localStorage.clear());
  afterEach(() => mountedHere.splice(0).forEach((w) => w.unmount()));

  function setupFor(sub: string | null, isNew = false) {
    const rec = ref<Recipe | null>(recipe());
    let api!: ReturnType<typeof useDraft>;
    mountedHere.push(
      mount(
        defineComponent({
          setup() {
            api = useDraft(ref("r1"), rec, ref(true), {
              sub: ref(sub),
              isNew: ref(isNew),
            });
            return () => h("div");
          },
        }),
      ),
    );
    return { rec, api };
  }

  it("schreibt unter dem Schlüssel des Nutzers, mit `sub` und Kennzeichen „neu“", () => {
    const { rec, api } = setupFor("user-a", true);
    rec.value!.recipe_name = "B";
    expect(api.flushDraft()).toBe(true);
    const entry = JSON.parse(localStorage.getItem("draft:user-a:r1")!);
    expect(entry).toMatchObject({ sub: "user-a", isNew: true });
    expect(localStorage.getItem("draft:r1")).toBeNull();
  });

  it("Altbestand ohne Nutzer: wird übernommen und beim Schreiben verschoben", () => {
    localStorage.setItem("draft:r1", JSON.stringify(recipe("alt")));
    const { rec, api } = setupFor("user-a");
    expect(api.restoreDraft()).toBe(true);
    expect(rec.value!.recipe_name).toBe("alt");
    rec.value!.recipe_name = "neu";
    api.flushDraft();
    expect(localStorage.getItem("draft:r1")).toBeNull();
    expect(localStorage.getItem("draft:user-a:r1")).not.toBeNull();
  });

  it("fremder Entwurf: unsichtbar, Verwerfen lässt ihn stehen", () => {
    localStorage.setItem(
      "draft:user-b:r1",
      JSON.stringify({ savedAt: null, sub: "user-b", recipe: recipe("fremd") }),
    );
    const { api } = setupFor("user-a");
    expect(api.hasDraft.value).toBe(false);
    expect(api.restoreDraft()).toBe(false);
    api.discardDraft();
    expect(localStorage.getItem("draft:user-b:r1")).not.toBeNull();
  });

  it("Verwerfen entfernt eigenen Schlüssel und Altschlüssel", () => {
    localStorage.setItem("draft:r1", JSON.stringify(recipe("alt")));
    localStorage.setItem(
      "draft:user-a:r1",
      JSON.stringify({ savedAt: null, sub: "user-a", recipe: recipe("neu") }),
    );
    setupFor("user-a").api.discardDraft();
    expect(Object.keys(localStorage)).toEqual([]);
  });
});

describe("useDraft: Basis im Entwurf (12.4, E-B)", () => {
  function setupWithBase(base: { value: string | null }) {
    const uuid = ref("r1");
    const rec = ref<Recipe | null>(recipe());
    const isDirty = ref(true);
    const onWrite = vi.fn();
    const onDiscard = vi.fn();
    let api!: ReturnType<typeof useDraft>;
    const wrapper = mount(
      defineComponent({
        setup() {
          api = useDraft(uuid, rec, isDirty, {
            baseRevision: () => base.value,
            onWrite,
            onDiscard,
          });
          return () => h("div");
        },
      }),
    );
    mounted.push(wrapper);
    return { rec, api, onWrite, onDiscard };
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
  });

  it("schreibt die Basis-Revision mit, meldet Schreiben und Verwerfen", () => {
    const { api, onWrite, onDiscard } = setupWithBase({ value: "rev-1" });
    expect(api.flushDraft()).toBe(true);
    expect(stored1().baseRevision).toBe("rev-1");
    expect(onWrite).toHaveBeenCalledOnce();

    api.discardDraft();
    expect(localStorage.getItem("draft:r1")).toBeNull();
    expect(onDiscard).toHaveBeenCalledOnce();
  });

  it("neue Basis bei gleichem Rezept: neu geschrieben", () => {
    const base = { value: "rev-1" as string | null };
    const { api, onWrite } = setupWithBase(base);
    api.flushDraft();
    base.value = "rev-2";
    api.flushDraft();
    expect(stored1().baseRevision).toBe("rev-2");
    expect(onWrite).toHaveBeenCalledTimes(2);
  });

  it("wiederhergestellt: restoredBaseRevision, unverändert kein neuer Zeitpunkt", () => {
    localStorage.setItem(
      "draft:r1",
      JSON.stringify({
        savedAt: "t1",
        recipe: recipe("B"),
        baseRevision: "rev-alt",
      }),
    );
    const base = { value: null as string | null };
    const { api, onWrite } = setupWithBase(base);
    expect(api.restoreDraft()).toBe(true);
    expect(api.restoredBaseRevision.value).toBe("rev-alt");
    // Editor übernimmt die Basis des Entwurfs: kein Neuschreiben
    base.value = "rev-alt";
    api.flushDraft();
    expect(stored1().savedAt).toBe("t1");
    expect(onWrite).not.toHaveBeenCalled();
  });

  it("Altformat und Entwurf ohne Revision: restoredBaseRevision null", () => {
    expect(parseDraft(JSON.stringify(recipe()))?.baseRevision).toBeUndefined();
    expect(
      parseDraft(JSON.stringify({ savedAt: "t", recipe: recipe() }))
        ?.baseRevision,
    ).toBeUndefined();
    localStorage.setItem("draft:r1", JSON.stringify(recipe("Alt")));
    const { api } = setupWithBase({ value: null });
    expect(api.restoreDraft()).toBe(true);
    expect(api.restoredBaseRevision.value).toBeNull();
  });

  it("ohne Basis (neues Rezept) kein Feld im Entwurf", () => {
    const { api } = setupWithBase({ value: null });
    api.flushDraft();
    expect(stored1()).not.toHaveProperty("baseRevision");
  });
});
