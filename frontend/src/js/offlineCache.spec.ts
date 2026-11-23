import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

// IndexedDB als Map, die einen „Neustart“ (neuer Store) übersteht
const idb = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  sub: "user-a" as string | null,
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn(async (k: string) => structuredClone(idb.data.get(k))),
  set: vi.fn(async (k: string, v: unknown) => {
    idb.data.set(k, structuredClone(v));
  }),
  delMany: vi.fn(async (keys: string[]) => {
    for (const k of keys) idb.data.delete(k);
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

import { currentUserSub } from "@/auth/userManager";
import {
  clearUserData,
  readFavorites,
  readPendingCreates,
  readRecipeDetail,
  readRecipes,
  readSettings,
  unlockUserData,
  writeFavorites,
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
});
