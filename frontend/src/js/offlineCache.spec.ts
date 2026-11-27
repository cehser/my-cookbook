import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

// IndexedDB als Map, die einen „Neustart“ (neuer Store) übersteht
const idb = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  sub: "user-a" as string | null,
  /** Lesungen antworten erst nach einem Makrotask (echte IndexedDB) */
  slow: false,
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn(async (k: string) => {
    if (idb.slow) await new Promise((resolve) => setTimeout(resolve, 0));
    return structuredClone(idb.data.get(k));
  }),
  set: vi.fn(async (k: string, v: unknown) => {
    idb.data.set(k, structuredClone(v));
  }),
  delMany: vi.fn(async (keys: string[]) => {
    for (const k of keys) idb.data.delete(k);
  }),
  update: vi.fn(async (k: string, fn: (old: unknown) => unknown) => {
    idb.data.set(k, structuredClone(fn(structuredClone(idb.data.get(k)))));
  }),
}));
vi.mock("@/auth/userManager", () => ({
  currentUserSub: vi.fn(async () => idb.sub),
}));
vi.mock("@/auth/session", () => ({
  ensureAuth: vi.fn(async () => "offline"),
  isAuthenticated: vi.fn(async () => false),
  loginFollows: vi.fn(() => false),
  currentUserSub: vi.fn(async () => idb.sub),
}));
vi.mock("@/api/recipes", () => ({ recipeApi: { listAll: vi.fn() } }));
vi.mock("@/api/favorites", () => ({ favoritesApi: { list: vi.fn() } }));
vi.mock("@/api/images", () => ({ imageApi: {} }));

import { get, update } from "idb-keyval";
import { currentUserSub } from "@/auth/userManager";
import {
  clearUserData,
  type PendingCreate,
  readFavorites,
  readPendingCreates,
  readRecipeDetail,
  readRecipeDetailEntry,
  readRecipes,
  readSettings,
  unlockUserData,
  writeFavorites,
  writeRecipeDetail,
  writeRecipes,
  writeSettings,
} from "@/js/offlineCache";
import { useRecipeStore } from "@/store/recipeStore";
import type { Recipe } from "@/types/recipe";

const SUB_A = "0f8fad5b-d9cb-469f-a165-70867728950e";
const SUB_B = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

/** Nutzer A hat online geladen: Rolle `editor`, ein Favorit. */
async function cacheAsUserA(): Promise<void> {
  idb.sub = SUB_A;
  await writeSettings({ role: "editor" });
  await writeFavorites(["r1"]);
}

/** Kaltstart offline: neuer Store, Laden aus dem Cache. */
async function startOffline(sub: string | null) {
  idb.sub = sub;
  setActivePinia(createPinia());
  const store = useRecipeStore();
  await store.loadAll();
  return store;
}

beforeEach(() => {
  vi.clearAllMocks();
  idb.data.clear();
  idb.sub = "user-a";
  idb.slow = false;
  unlockUserData(); // clearUserData sperrt bis zum Seitenwechsel
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("offlineCache: Settings und Favoriten je Nutzer", () => {
  it("Nutzerwechsel offline: keine Rolle und keine Favoriten des Vorgängers", async () => {
    await cacheAsUserA();

    const store = await startOffline(SUB_B);

    expect(store.canEdit).toBe(false);
    expect(store.settings.role).toBe("readonly");
    expect(store.favorites).toEqual([]);
  });

  it("derselbe Nutzer offline: Rolle und Favoriten aus dem Cache", async () => {
    await cacheAsUserA();

    // IdP liefert den `sub` anders geschrieben: `sameUser` normalisiert
    const store = await startOffline(`{${SUB_A.toUpperCase()}}`);

    expect(store.canEdit).toBe(true);
    expect(store.favorites).toEqual(["r1"]);
    expect(store.dataSource).toBe("cache");
  });

  it("ohne angemeldeten Nutzer kein Cache-Treffer und kein Schreiben", async () => {
    await cacheAsUserA();

    idb.sub = null;
    expect(await readSettings()).toBeUndefined();
    expect(await readFavorites()).toBeUndefined();

    await writeSettings({ role: "admin" });
    idb.sub = SUB_A;
    expect(await readSettings()).toEqual({ role: "editor" });
  });

  it("nicht lesbare Sitzung zählt wie „nicht angemeldet“", async () => {
    await cacheAsUserA();
    vi.mocked(currentUserSub).mockRejectedValueOnce(new Error("storage"));

    expect(await readSettings()).toBeUndefined();
  });

  it("Altbestand ohne `sub` wird nicht übernommen, die erste Antwort ersetzt ihn", async () => {
    idb.data.set("settings", { role: "admin" });
    idb.data.set("favorites", ["alt"]);

    const store = await startOffline(SUB_A);
    expect(store.canEdit).toBe(false);
    expect(store.favorites).toEqual([]);

    await writeSettings({ role: "readonly" });
    await writeFavorites(["neu"]);
    expect(await readSettings()).toEqual({ role: "readonly" });
    expect(await readFavorites()).toEqual(["neu"]);
  });

  it.each([
    ["Altbestand ohne `sub`", () => idb.data.set("favorites", ["alt"])],
    ["leerer Cache", () => undefined],
  ])(
    "Stern offline (%s): Cache aus den Favoriten im Store",
    async (_, prepare) => {
      prepare();
      idb.sub = SUB_A;
      setActivePinia(createPinia());
      const store = useRecipeStore();
      store.favorites = ["a", "b"];

      await store.addFavorite("c");
      await vi.waitFor(async () =>
        expect(await readFavorites()).toEqual(["a", "b", "c"]),
      );

      await store.removeFavorite("b");
      await vi.waitFor(async () =>
        expect(await readFavorites()).toEqual(["a", "c"]),
      );
    },
  );

  it("clearUserData leert Settings und Favoriten, Rezepte bleiben", async () => {
    await cacheAsUserA();
    await writeRecipes([{ recipe_uuid: "r1" } as Recipe]);

    await clearUserData();

    expect(idb.data.has("settings")).toBe(false);
    expect(idb.data.has("favorites")).toBe(false);
    expect(await readRecipes()).toHaveLength(1);
  });
});

describe("Vormerkung tabsicher (W.55)", () => {
  const recipe = (uuid: string) =>
    ({
      recipe_uuid: uuid,
      recipe_name: uuid,
      ingredients: [],
      steps: [],
      sections: [],
    }) as unknown as Recipe;
  const stored = () =>
    ((idb.data.get("pendingCreates") ?? []) as PendingCreate[]).map((e) => ({
      uuid: e.recipe.recipe_uuid,
      name: e.recipe.recipe_name,
      deleted: e.deleted,
    }));

  /** Zwei Modulinstanzen (je Tab), gemeinsam ist nur die IndexedDB. */
  async function twoTabs() {
    const tabA = await import("@/store/pendingCreates");
    vi.resetModules();
    const tabB = await import("@/store/pendingCreates");
    expect(tabB).not.toBe(tabA);
    return { tabA, tabB };
  }

  it("gleichzeitig vormerken: kein Eintrag geht verloren", async () => {
    const { tabA, tabB } = await twoTabs();

    await Promise.all([
      tabA.addPending(recipe("a")),
      tabB.addPending(recipe("b")),
      tabA.addPending(recipe("c")),
      tabB.addPending(recipe("d")),
    ]);

    expect(
      stored()
        .map((e) => e.uuid)
        .sort(),
    ).toEqual(["a", "b", "c", "d"]);
  });

  it("gleichzeitig bearbeiten und löschen: beide Änderungen bleiben", async () => {
    const { tabA, tabB } = await twoTabs();
    await tabA.addPending(recipe("a"));
    await tabA.addPending(recipe("b"));

    const [updated, marked] = await Promise.all([
      tabA.updatePending({ ...recipe("a"), recipe_name: "Birnenkuchen" }),
      tabB.markDeleted("b"),
    ]);

    expect(updated).toEqual({ stillRejected: false });
    expect(marked).toBe("marked");
    expect(stored()).toEqual([
      { uuid: "a", name: "Birnenkuchen", deleted: undefined },
      { uuid: "b", name: "b", deleted: true },
    ]);
  });

  it("Lesefehler: Änderung wirft, nichts geschrieben", async () => {
    const { tabA } = await twoTabs();
    await tabA.addPending(recipe("a"));
    const before = structuredClone(idb.data.get("pendingCreates"));
    vi.mocked(update).mockRejectedValueOnce(new Error("gesperrt"));

    await expect(tabA.markDeleted("a")).rejects.toThrow("gesperrt");
    expect(idb.data.get("pendingCreates")).toEqual(before);
  });
});

describe("offlineCache: Zeiten alter Stände (U.20)", () => {
  it("Liste, Detail und Vormerkung liefern Text als Minuten, nicht Umrechenbares in den Notizen", async () => {
    const old = {
      recipe_uuid: "r1",
      recipe_name: "Alt",
      lastUpdated: "",
      ingredients: [],
      steps: [],
      sections: [],
      prep_time: "15 Minuten",
      bake_time: "130°–150° ca. 25 Min Umluft",
    };
    idb.data.set("recipes", [old]);
    idb.data.set("recipe:r1", old);
    idb.data.set("pendingCreates", [{ recipe: old, sub: SUB_A }]);

    const [listed] = (await readRecipes())!;
    const detail = (await readRecipeDetail("r1"))!;
    const [pending] = await readPendingCreates();
    for (const r of [listed, detail, pending.recipe]) {
      expect(r.prep_time).toBe(15);
      expect(r.bake_time).toBeNull();
      expect(r.notes).toBe("Backzeit: 130°–150° ca. 25 Min Umluft");
    }
  });

  it("Detail in der Hülle mit Revision ebenso", async () => {
    idb.data.set("recipe:r1", {
      recipe: { recipe_uuid: "r1", prep_time: "15 Minuten" },
      revision: "rev-1",
    });

    expect((await readRecipeDetail("r1"))?.prep_time).toBe(15);
  });
});

describe("offlineCache: Detail mit Revision (12.3)", () => {
  const recipe = (extra: Record<string, unknown> = {}) =>
    ({
      recipe_uuid: "r1",
      recipe_name: "Apfelkuchen",
      lastUpdated: "2026-11-24T10:00:00Z",
      ingredients: [{ name: "Mehl", amounts: [], section: "" }],
      steps: [],
      sections: [],
      ...extra,
    }) as unknown as Recipe;

  it("Revision liegt neben dem Rezept, nie darin", async () => {
    await writeRecipeDetail(recipe(), "rev-1");

    expect(idb.data.get("recipe:r1")).toEqual({
      recipe: recipe(),
      revision: "rev-1",
    });
    const entry = await readRecipeDetailEntry("r1");
    expect(entry).toEqual({ recipe: recipe(), revision: "rev-1" });
    expect(entry?.recipe).not.toHaveProperty("revision");
    expect(await readRecipeDetail("r1")).toEqual(recipe());
  });

  it("ein am Rezept hängendes revision wird nicht gespeichert, listOnly ebenso", async () => {
    await writeRecipeDetail(
      recipe({ revision: "angehängt", listOnly: true }),
      "rev-1",
    );

    const stored = idb.data.get("recipe:r1") as { recipe: object };
    expect(stored.recipe).not.toHaveProperty("revision");
    expect(stored.recipe).not.toHaveProperty("listOnly");
  });

  it("Altformat (nacktes Rezept) bleibt lesbar und gilt als ohne Revision", async () => {
    idb.data.set("recipe:r1", recipe());

    const entry = await readRecipeDetailEntry("r1");
    expect(entry).toEqual({ recipe: recipe() });
    expect(entry).not.toHaveProperty("revision");
    expect(await readRecipeDetail("r1")).toEqual(recipe());
  });

  it("kein Eintrag bzw. Lesefehler: undefined", async () => {
    expect(await readRecipeDetailEntry("fehlt")).toBeUndefined();
    vi.mocked(get).mockRejectedValueOnce(new Error("IDB gesperrt"));
    expect(await readRecipeDetail("r1")).toBeUndefined();
  });
});

/** Löst `promise` auf, ohne dass ein Makrotask (IndexedDB, Timer) dazwischen liegt? */
async function settlesWithoutMacrotask(promise: Promise<unknown>) {
  let settled = false;
  void promise.then(() => (settled = true));
  for (let i = 0; i < 20; i++) await Promise.resolve();
  return settled;
}

describe("offlineCache: hasCachedRecipes (Guard, W.99)", () => {
  /** Frisches Modul: der Merker gilt je Seitenaufruf. */
  async function freshCache() {
    vi.resetModules();
    return import("@/js/offlineCache");
  }
  const recipeReads = () =>
    vi.mocked(get).mock.calls.filter(([k]) => k === "recipes").length;

  it("einmal gelesen, danach ohne IndexedDB und ohne Makrotask", async () => {
    idb.data.set("recipes", []);
    const cache = await freshCache();
    expect(await cache.hasCachedRecipes()).toBe(true);
    expect(recipeReads()).toBe(1);

    // IndexedDB antwortet ab jetzt erst nach einem Makrotask: Der Merker
    // darf sie nicht mehr brauchen.
    idb.slow = true;
    expect(await settlesWithoutMacrotask(cache.hasCachedRecipes())).toBe(true);
    expect(await cache.hasCachedRecipes()).toBe(true);
    expect(recipeReads()).toBe(1);
  });

  it("nach writeRecipes ohne Lesung", async () => {
    const cache = await freshCache();
    await cache.writeRecipes([]);
    expect(await settlesWithoutMacrotask(cache.hasCachedRecipes())).toBe(true);
    expect(recipeReads()).toBe(0);
  });

  it("Gegenprobe: ohne Cache liest jede Abfrage neu (wartet auf IndexedDB)", async () => {
    const cache = await freshCache();
    expect(await cache.hasCachedRecipes()).toBe(false);
    idb.slow = true;
    expect(await settlesWithoutMacrotask(cache.hasCachedRecipes())).toBe(false);
    expect(recipeReads()).toBe(2);
  });

  it("Logout lässt Liste und Merker stehen (Liste bleibt im Cache)", async () => {
    idb.data.set("recipes", []);
    const cache = await freshCache();
    expect(await cache.hasCachedRecipes()).toBe(true);
    await cache.clearUserData();
    cache.unlockUserData();
    expect(idb.data.has("recipes")).toBe(true);
    expect(await settlesWithoutMacrotask(cache.hasCachedRecipes())).toBe(true);
  });
});
