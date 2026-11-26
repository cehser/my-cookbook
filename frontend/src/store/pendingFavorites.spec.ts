import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

// IndexedDB als Map, die einen „Neustart“ (neuer Store) übersteht; `update`
// liest und schreibt in einem Zug wie eine readwrite-Transaktion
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
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: { get: vi.fn(async () => ({ role: "readonly" })) },
}));
vi.mock("@/api/recipes", () => ({
  recipeApi: {
    listAll: vi.fn(async () => []),
    create: vi.fn(),
    get: vi.fn(async () => {
      throw new Error("kein Detail im Test");
    }),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));
vi.mock("@/api/favorites", () => ({
  favoritesApi: {
    list: vi.fn(async () => []),
    add: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
  },
}));
vi.mock("@/api/images", () => ({ imageApi: {} }));
vi.mock("@/store/idbCleanup", () => ({
  scheduleIdbCleanup: vi.fn(() => null),
}));

import { ApiError } from "@/api/client";
import { favoritesApi } from "@/api/favorites";
import { recipeApi, type RecipeDetail } from "@/api/recipes";
import { ensureAuth, isAuthenticated } from "@/auth/session";
import { writeFavorites } from "@/js/offlineCache";
import { useRecipeStore } from "@/store/recipeStore";
import {
  resetPendingFavorites,
  type PendingFavorite,
} from "@/store/pendingFavorites";
import { installLocks, uninstallLocks } from "@/test/fakeLocks";
import { TRANSFER_LOCK } from "@/store/transferLock";
import type { Recipe } from "@/types/recipe";

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

const vormerkung = () =>
  (idb.data.get("pendingFavorites") ?? []) as PendingFavorite[];

function session(state: "valid" | "offline") {
  vi.mocked(ensureAuth).mockResolvedValue(state);
  vi.mocked(isAuthenticated).mockResolvedValue(state === "valid");
}

/** Neustart: neuer Store, Laden mit der gegebenen Sitzung. */
async function restart(state: "valid" | "offline") {
  session(state);
  setActivePinia(createPinia());
  const store = useRecipeStore();
  await store.loadAll();
  return store;
}

beforeEach(async () => {
  vi.resetAllMocks();
  idb.data.clear();
  idb.sub = "user-a";
  resetPendingFavorites();
  setActivePinia(createPinia());
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  // Nutzer A hatte online geladen: Favorit r1
  await writeFavorites(["r1"]);
});

afterEach(() => {
  uninstallLocks();
});

describe("Favoriten offline (W.54)", () => {
  it("offline gesetzt: vorgemerkt, sichtbar nach Neuladen, mit Netz übertragen", async () => {
    const offline = await restart("offline");
    await offline.addFavorite("r2");

    expect(vormerkung()).toEqual([
      { uuid: "r2", sub: "user-a", action: "add" },
    ]);
    expect(favoritesApi.add).not.toHaveBeenCalled();

    // Neustart offline: aus dem Cache samt Vormerkung
    expect((await restart("offline")).favorites).toEqual(["r1", "r2"]);

    // Online: Die Serverliste kennt r2 noch nicht, überschreibt es aber nicht
    vi.mocked(favoritesApi.list).mockResolvedValue(["r1"]);
    const online = await restart("valid");

    expect(online.favorites).toEqual(["r1", "r2"]);
    expect(favoritesApi.add).toHaveBeenCalledExactlyOnceWith("r2");
    expect(vormerkung()).toEqual([]);
  });

  it("offline entfernt: bleibt entfernt und wird übertragen", async () => {
    const offline = await restart("offline");
    await offline.removeFavorite("r1");
    expect(offline.favorites).toEqual([]);

    vi.mocked(favoritesApi.list).mockResolvedValue(["r1"]);
    const online = await restart("valid");

    expect(online.favorites).toEqual([]);
    expect(favoritesApi.remove).toHaveBeenCalledExactlyOnceWith("r1");
    expect(vormerkung()).toEqual([]);
  });

  it("setzen und entfernen hintereinander: nur der letzte Zustand", async () => {
    const offline = await restart("offline");
    await offline.addFavorite("r2");
    await offline.removeFavorite("r2");
    await offline.addFavorite("r3");
    await offline.removeFavorite("r3");
    await offline.addFavorite("r3");

    expect(vormerkung()).toEqual([
      { uuid: "r2", sub: "user-a", action: "remove" },
      { uuid: "r3", sub: "user-a", action: "add" },
    ]);

    vi.mocked(favoritesApi.list).mockResolvedValue(["r1", "r2"]);
    const online = await restart("valid");

    expect(online.favorites).toEqual(["r1", "r3"]);
    expect(favoritesApi.remove).toHaveBeenCalledExactlyOnceWith("r2");
    expect(favoritesApi.add).toHaveBeenCalledExactlyOnceWith("r3");
  });

  it("Stern setzen, Senden hängt, Stern wieder entfernen: Endzustand entfernt", async () => {
    const store = await restart("valid");
    const post = deferred();
    vi.mocked(favoritesApi.add).mockReturnValueOnce(post.promise);

    const adding = store.addFavorite("r2");
    await vi.waitFor(() => expect(favoritesApi.add).toHaveBeenCalled());
    const removing = store.removeFavorite("r2");
    await vi.waitFor(() =>
      expect(vormerkung()).toEqual([
        { uuid: "r2", sub: "user-a", action: "remove" },
      ]),
    );
    post.resolve(); // POST kommt erst jetzt an
    await Promise.all([adding, removing]);

    // Server: erst hinzugefügt, dann wieder entfernt; nichts mehr offen
    expect(favoritesApi.remove).toHaveBeenCalledExactlyOnceWith("r2");
    expect(vormerkung()).toEqual([]);
    expect(store.favorites).toEqual([]); // Serverliste leer, r2 entfernt
  });

  it("späterer Stern überholt den früheren vor dem Senden: nur der letzte Zustand geht raus", async () => {
    const store = await restart("valid");
    // Die Sitzungsprüfung des ersten Sterns hängt (z. B. Erneuerung)
    const slowAuth = deferred<boolean>();
    vi.mocked(isAuthenticated).mockClear();
    vi.mocked(isAuthenticated)
      .mockReturnValueOnce(slowAuth.promise)
      .mockResolvedValue(true);

    const adding = store.addFavorite("r2");
    await vi.waitFor(() => expect(isAuthenticated).toHaveBeenCalledOnce());
    await store.removeFavorite("r2");
    slowAuth.resolve(true);
    await adding;

    expect(favoritesApi.add).not.toHaveBeenCalled();
    expect(favoritesApi.remove).toHaveBeenCalledExactlyOnceWith("r2");
    expect(vormerkung()).toEqual([]);
    expect(store.favorites).toEqual([]); // Serverliste leer, r2 entfernt
  });

  it("Ausfall beim Stern: bleibt vorgemerkt; 4xx verwirft", async () => {
    const store = await restart("valid");
    vi.mocked(favoritesApi.add).mockRejectedValueOnce(new ApiError(503, ""));
    await store.addFavorite("r2");
    expect(vormerkung()).toHaveLength(1);

    // Übertragung: Rezept weg (404) → Eintrag entfällt, keine Wiederholung
    vi.mocked(favoritesApi.add).mockRejectedValueOnce(new ApiError(404, ""));
    await store.transferPending();
    expect(vormerkung()).toEqual([]);

    // Sofortiges Senden mit 422: ebenso verworfen
    vi.mocked(favoritesApi.remove).mockRejectedValueOnce(new ApiError(422, ""));
    await store.removeFavorite("r1");
    expect(vormerkung()).toEqual([]);
    expect(favoritesApi.add).toHaveBeenCalledTimes(2);
  });

  it("Vormerkung eines anderen Nutzers: unsichtbar, nicht übertragen, unberührt", async () => {
    const offline = await restart("offline");
    await offline.addFavorite("r2");

    idb.sub = "user-b";
    vi.mocked(favoritesApi.list).mockResolvedValue([]);
    const other = await restart("valid");

    expect(other.favorites).toEqual([]);
    expect(favoritesApi.add).not.toHaveBeenCalled();
    expect(vormerkung()).toEqual([
      { uuid: "r2", sub: "user-a", action: "add" },
    ]);
  });

  it("Favorit eines vorgemerkten Rezepts wartet, bis es angelegt ist", async () => {
    const store = await restart("offline");
    const local = {
      recipe_uuid: "lokal-1",
      recipe_name: "Apfelkuchen",
      ingredients: [],
      steps: [{ step: "Backen" }],
      sections: [],
    } as unknown as Recipe;
    expect((await store.appendRecipe(local)).status).toBe("local");

    session("valid"); // Sitzung wieder gültig, Rezept noch nicht übertragen
    await store.addFavorite("lokal-1");
    expect(favoritesApi.add).not.toHaveBeenCalled();
    expect(vormerkung()).toHaveLength(1);

    // Übertragung: erst anlegen, dann der Favorit
    const order: string[] = [];
    vi.mocked(recipeApi.create).mockImplementation(async () => {
      order.push("create");
      return {
        id: "lokal-1",
        recipe_name: "Apfelkuchen",
        data: {},
        tags: [],
        created_by: "user-a",
      } as unknown as RecipeDetail;
    });
    vi.mocked(favoritesApi.add).mockImplementation(async () => {
      order.push("favorite");
    });
    await store.transferPending();

    expect(order).toEqual(["create", "favorite"]);
    expect(vormerkung()).toEqual([]);
  });
});

describe("Übertragung unter dem Lock (W.55)", () => {
  const created = (id: string) =>
    ({
      id,
      recipe_name: id,
      data: {},
      tags: [],
      created_by: "user-a",
    }) as unknown as RecipeDetail;

  /**
   * Offline vorgemerkt: fällige Löschung von „alt“, Anlage „lokal-1“,
   * Favorit „r2“. Danach Sitzung gültig; Foto-Uploads als Spy.
   */
  async function everythingPending() {
    const store = await restart("offline");
    store.recipes = [{ recipe_uuid: "alt", recipe_name: "alt" } as Recipe];
    idb.data.set("pendingDeletes", [
      { uuid: "alt", sub: "user-a", dueAt: Date.now() - 1 },
    ]);
    const local = {
      recipe_uuid: "lokal-1",
      recipe_name: "Apfelkuchen",
      ingredients: [],
      steps: [{ step: "Backen" }],
      sections: [],
    } as unknown as Recipe;
    expect((await store.appendRecipe(local)).status).toBe("local");
    await store.addFavorite("r2");
    session("valid");
    vi.mocked(recipeApi.get).mockResolvedValue(created("alt"));
    vi.mocked(recipeApi.delete).mockResolvedValue(undefined);
    vi.mocked(recipeApi.create).mockResolvedValue(created("lokal-1"));
    const uploads = vi
      .spyOn(store, "uploadQueuedImages")
      .mockResolvedValue({ uploaded: 0, dropped: 0, remaining: 0 });
    return { store, uploads };
  }

  function expectNothingTransferred(uploads: { mock: { calls: unknown[] } }) {
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(recipeApi.create).not.toHaveBeenCalled();
    expect(favoritesApi.add).not.toHaveBeenCalled();
    expect(uploads.mock.calls).toHaveLength(0);
  }

  it("anderer Tab überträgt gerade: Löschungen, Anlagen, Favoriten und Fotos warten", async () => {
    const { store, uploads } = await everythingPending();
    const locks = installLocks();
    const release = locks.holdElsewhere(TRANSFER_LOCK);

    await store.transferPending();
    expectNothingTransferred(uploads);
    expect(vormerkung()).toHaveLength(1);
    expect(idb.data.get("pendingDeletes")).toHaveLength(1);

    // Lock frei: der nächste Auslöser überträgt alles
    release();
    await vi.waitFor(() => expect(locks.held(TRANSFER_LOCK)).toBe(false));
    await store.transferPending();
    expect(recipeApi.delete).toHaveBeenCalledExactlyOnceWith("alt");
    expect(recipeApi.create).toHaveBeenCalledOnce();
    expect(favoritesApi.add).toHaveBeenCalledExactlyOnceWith("r2");
    expect(uploads).toHaveBeenCalledOnce();
    expect(locks.requests.at(-1)).toEqual({
      name: TRANSFER_LOCK,
      ifAvailable: true,
    });
  });

  it("Aufrufe im selben Tab während des Laufs: genau ein Nachlauf danach (12.6, Nacharbeit 1)", async () => {
    const { store, uploads } = await everythingPending();
    const locks = installLocks();
    const slowCreate = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValueOnce(slowCreate.promise);

    const first = store.transferPending();
    let second: Promise<boolean> | undefined;
    try {
      await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
      const flush = vi.spyOn(store, "flushDueDeletes");
      // Nicht übersprungen: wartet auf den Lauf und bekommt einen Nachlauf
      second = store.transferPending();
      void store.transferPending();
      await Promise.resolve();
      expect(flush).not.toHaveBeenCalled();
      slowCreate.resolve(created("lokal-1"));
      expect(await second).toBe(true);
      expect(flush).toHaveBeenCalledOnce();
    } finally {
      // Immer freigeben: Ein hängender Lauf bliebe als Modulzustand stehen
      slowCreate.resolve(created("lokal-1"));
      await first;
      await second;
    }
    expect(recipeApi.delete).toHaveBeenCalledOnce();
    expect(recipeApi.create).toHaveBeenCalledOnce();
    expect(favoritesApi.add).toHaveBeenCalledOnce();
    expect(uploads).toHaveBeenCalledTimes(2);
    expect(locks.held(TRANSFER_LOCK)).toBe(false);
  });
});
