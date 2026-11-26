import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

// IndexedDB als Map; `update` liest und schreibt in einem Zug wie eine
// readwrite-Transaktion. Zwei Modulinstanzen (Tabs) teilen sie.
const idb = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  sub: "user-a" as string | null,
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn(async (k: string) => structuredClone(idb.data.get(k))),
  set: vi.fn(async (k: string, v: unknown) => {
    idb.data.set(k, structuredClone(v));
  }),
  del: vi.fn(async (k: string) => {
    idb.data.delete(k);
  }),
  delMany: vi.fn(async (keys: string[]) => {
    for (const k of keys) idb.data.delete(k);
  }),
  keys: vi.fn(async () => [...idb.data.keys()]),
  update: vi.fn(async (k: string, fn: (old: unknown) => unknown) => {
    idb.data.set(k, structuredClone(fn(structuredClone(idb.data.get(k)))));
  }),
}));
vi.mock("@/auth/userManager", () => ({
  currentUserSub: vi.fn(async () => idb.sub),
}));
vi.mock("@/auth/session", () => ({
  ensureAuth: vi.fn(async () => "valid"),
  isAuthenticated: vi.fn(async () => true),
  loginFollows: vi.fn(() => false),
  currentUserSub: vi.fn(async () => idb.sub),
}));
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: { get: vi.fn(async () => ({ role: "editor" })) },
}));
vi.mock("@/api/recipes", () => ({
  recipeApi: {
    listAll: vi.fn(async () => []),
    create: vi.fn(),
    get: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(async () => undefined),
  },
}));
vi.mock("@/api/favorites", () => ({
  favoritesApi: { list: vi.fn(async () => []) },
}));
vi.mock("@/api/images", () => ({ imageApi: {} }));
vi.mock("@/store/idbCleanup", () => ({
  scheduleIdbCleanup: vi.fn(() => null),
}));

import { api, ApiError, ConflictError } from "@/api/client";
import {
  recipeApi,
  type RecipeDetail,
  type RecipeUpdatePayload,
} from "@/api/recipes";
import { useRecipeStore } from "@/store/recipeStore";
import {
  changeEntry,
  MAX_SENT_CHANGE_IDS,
  queueTagsEntry,
  queueUpdate,
  readPendingUpdates,
  type PendingUpdate,
} from "@/store/pendingUpdates";
import type { PendingCreate } from "@/js/offlineCache";
import { installLocks, uninstallLocks } from "@/test/fakeLocks";
import { TRANSFER_LOCK } from "@/store/transferLock";
import type { Recipe } from "@/types/recipe";

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

const recipe = (uuid: string, name = uuid, extra: Partial<Recipe> = {}) =>
  ({
    recipe_uuid: uuid,
    recipe_name: name,
    ingredients: [],
    steps: [{ step: "Backen" }],
    sections: [],
    ...extra,
  }) as unknown as Recipe;

/** Antwort des Servers mit Revision `revision`. */
const detail = (uuid: string, revision: string, name = uuid) =>
  ({
    id: uuid,
    recipe_name: name,
    data: { steps: [{ step: "Backen" }] },
    tags: [],
    first_image_id: null,
    created_by: "user-a",
    updated_by: "user-a",
    created_at: "2026-11-24T10:00:00Z",
    updated_at: "2026-11-24T10:00:00Z",
    revision,
  }) as RecipeDetail;

const base = (uuid: string, revision = "b0") => ({
  recipe: recipe(uuid),
  revision,
});

/** Rohe Einträge in der IndexedDB, alle Nutzer. */
const stored = () => (idb.data.get("pendingUpdates") ?? []) as PendingUpdate[];
const entry = (uuid: string) =>
  stored().find((e) => e.recipe.recipe_uuid === uuid);

/** Gesendete PUTs: ID, Basis, neue Revision, Name. */
const puts = () =>
  vi.mocked(recipeApi.update).mock.calls.map(([id, body]) => {
    const b = body as RecipeUpdatePayload;
    return {
      id,
      base: b.base_revision,
      revision: b.revision,
      name: b.recipe_name,
    };
  });

/** Store mit einer Listenzeile je Rezept (wie nach dem Listenabruf). */
function storeWith(...uuids: string[]) {
  const store = useRecipeStore();
  store.recipes = uuids.map((u) => recipe(u, `${u} alt`));
  for (const u of uuids) store.listRevisions[u] = "b0";
  return store;
}

beforeEach(() => {
  vi.resetAllMocks();
  idb.data.clear();
  idb.sub = "user-a";
  setActivePinia(createPinia());
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  uninstallLocks();
});

describe("pendingUpdates: Vormerkung (12.5)", () => {
  it("fasst Bearbeitungen zusammen: Basis bleibt, `changeId` neu je Bearbeitung", async () => {
    expect(
      await queueUpdate("user-a", recipe("r1", "Erst"), base("r1"), 10),
    ).toBe("added");
    const first = entry("r1")!;
    expect(first).toMatchObject({
      sub: "user-a",
      baseRevision: "b0",
      sentChangeIds: [],
      queuedAt: 10,
    });
    expect(first.base.recipe_name).toBe("r1");

    // Zweite Bearbeitung, andere Basis übergeben: bleibt die erste
    expect(
      await queueUpdate("user-a", recipe("r1", "Dann"), base("r1", "b9"), 20),
    ).toBe("edited");
    const second = entry("r1")!;
    expect(stored()).toHaveLength(1);
    expect(second.recipe.recipe_name).toBe("Dann");
    expect(second.baseRevision).toBe("b0");
    expect(second.queuedAt).toBe(10);
    expect(second.changeId).not.toBe(first.changeId);
    expect(second.changeId).not.toBe("b0");

    // Ohne Eintrag und ohne Basis: nichts
    expect(await queueUpdate("user-a", recipe("r2"), null)).toBe("missing");
    expect(stored()).toHaveLength(1);
  });

  it("Tag-Änderung (12.9): Tags in Eintrag bzw. Basis, Basis bleibt, ohne beides nichts", async () => {
    // Ohne Eintrag: Fassung der Basis mit neuen Tags, Basis unverändert
    const added = await queueTagsEntry("user-a", "r1", ["neu"], base("r1"), 10);
    expect(added).toMatchObject({
      outcome: "added",
      recipe: { recipe_name: "r1", tags: ["neu"] },
    });
    expect(entry("r1")).toMatchObject({
      recipe: { tags: ["neu"], steps: [{ step: "Backen" }] },
      baseRevision: "b0",
    });
    expect(entry("r1")!.base.tags).toBeUndefined();

    // Mit Eintrag: nur die Tags im vorgemerkten Stand, übergebene Basis zählt nicht
    await queueUpdate(
      "user-a",
      recipe("r1", "Bearbeitet", { tags: ["neu"] }),
      null,
    );
    const edited = await queueTagsEntry(
      "user-a",
      "r1",
      ["anders"],
      base("r1", "b9"),
    );
    expect(edited).toMatchObject({
      outcome: "edited",
      recipe: { recipe_name: "Bearbeitet", tags: ["anders"] },
    });
    expect(entry("r1")).toMatchObject({
      recipe: { recipe_name: "Bearbeitet", tags: ["anders"] },
      baseRevision: "b0",
    });

    expect((await queueTagsEntry("user-a", "r2", ["x"], null)).outcome).toBe(
      "missing",
    );
    await expect(
      queueTagsEntry("user-a", "r2", ["x"], {
        recipe: { ...recipe("r2"), listOnly: true },
        revision: "b0",
      }),
    ).rejects.toThrow();
    expect(stored()).toHaveLength(1);
  });

  it("Listenzeile wird nie vorgemerkt", async () => {
    await expect(
      queueUpdate("user-a", { ...recipe("r1"), listOnly: true }, base("r1")),
    ).rejects.toThrow();
    expect(stored()).toEqual([]);
  });

  it("Lese- und Schreibfehler werden geworfen", async () => {
    const { get, update } = await import("idb-keyval");
    vi.mocked(get).mockRejectedValueOnce(new Error("IDB gesperrt"));
    await expect(readPendingUpdates("user-a")).rejects.toThrow("IDB gesperrt");

    vi.mocked(update).mockRejectedValueOnce(new Error("Speicher voll"));
    await expect(
      queueUpdate("user-a", recipe("r1"), base("r1")),
    ).rejects.toThrow("Speicher voll");
  });

  it("fremder `sub`: unsichtbar, nicht übertragen, unberührt", async () => {
    await queueUpdate("user-b", recipe("r1", "von B"), base("r1"));
    expect(await readPendingUpdates("user-a")).toEqual([]);
    // Eigene Bearbeitung desselben Rezepts: eigener Eintrag daneben
    await queueUpdate("user-a", recipe("r1", "von A"), base("r1"));
    expect(stored().map((e) => `${e.sub}:${e.recipe.recipe_name}`)).toEqual([
      "user-b:von B",
      "user-a:von A",
    ]);

    idb.sub = "user-a";
    vi.mocked(recipeApi.update).mockResolvedValue(detail("r1", "c1"));
    await storeWith("r1").transferPending();
    expect(puts().map((p) => p.name)).toEqual(["von A"]);
    expect(stored().map((e) => `${e.sub}:${e.recipe.recipe_name}`)).toEqual([
      "user-b:von B",
    ]);
  });

  it("zweiter Tab (eigene Modulinstanz) schreibt ohne Verlust", async () => {
    const tabA = await import("@/store/pendingUpdates");
    vi.resetModules();
    const tabB = await import("@/store/pendingUpdates");
    expect(tabB).not.toBe(tabA);

    await Promise.all([
      tabA.queueUpdate("user-a", recipe("r1", "A1"), base("r1")),
      tabB.queueUpdate("user-a", recipe("r2", "B1"), base("r2")),
      tabA.queueUpdate("user-a", recipe("r2", "A2"), base("r2", "x")),
      tabB.queueUpdate("user-a", recipe("r1", "B2"), base("r1", "x")),
    ]);

    expect(
      stored()
        .map(
          (e) =>
            `${e.recipe.recipe_uuid}:${e.recipe.recipe_name}:${e.baseRevision}`,
        )
        .sort(),
    ).toEqual(["r1:B2:b0", "r2:A2:b0"]);
  });

  it("Bearbeitung hebt `rejected` auf, `conflict` nicht", async () => {
    await queueUpdate("user-a", recipe("r1"), base("r1"));
    await queueUpdate("user-a", recipe("r2"), base("r2"));
    idb.data.set("pendingUpdates", [
      { ...entry("r1")!, state: "rejected", status: 403, reason: "nein" },
      { ...entry("r2")!, state: "conflict", server: recipe("r2", "Server") },
    ]);

    await queueUpdate("user-a", recipe("r1", "neu"), null);
    await queueUpdate("user-a", recipe("r2", "neu"), null);

    expect(entry("r1")!.state).toBeUndefined();
    expect(entry("r1")!.status).toBeUndefined();
    expect(entry("r1")!.reason).toBeUndefined();
    expect(entry("r2")!.state).toBe("conflict");
    expect(entry("r2")!.recipe.recipe_name).toBe("neu");
  });

  it("`changeEntry` ohne `write` schreibt nichts, auch wenn `fn` den Eintrag ändert (W.85)", async () => {
    await queueUpdate("user-a", recipe("r1", "Erst"), base("r1"));
    const before = structuredClone(stored());

    const result = await changeEntry("user-a", "r1", (e) => {
      e!.recipe.recipe_name = "an Ort und Stelle";
      e!.sentChangeIds.push("fremd");
      e!.state = "gone";
      return { result: e!.recipe.recipe_name };
    });

    expect(result).toBe("an Ort und Stelle");
    expect(stored()).toEqual(before);

    // Mit `write` gilt die Änderung
    await changeEntry("user-a", "r1", (e) => {
      e!.recipe.recipe_name = "geschrieben";
      return { write: "update", result: undefined };
    });
    expect(entry("r1")!.recipe.recipe_name).toBe("geschrieben");
    expect(entry("r1")!.state).toBeUndefined();
  });

  it(`\`sentChangeIds\` bleibt auf ${MAX_SENT_CHANGE_IDS} begrenzt`, async () => {
    const store = storeWith("r1");
    vi.mocked(recipeApi.update).mockRejectedValue(new ApiError(503, ""));
    const sent: string[] = [];
    for (let i = 0; i < MAX_SENT_CHANGE_IDS + 2; i++) {
      await queueUpdate("user-a", recipe("r1", `Stand ${i}`), base("r1"));
      sent.push(entry("r1")!.changeId);
      await store.transferPending();
    }
    expect(entry("r1")!.sentChangeIds).toEqual(
      sent.slice(-MAX_SENT_CHANGE_IDS),
    );
    // Jeder PUT ging mit der unveränderten Basis
    expect(new Set(puts().map((p) => p.base))).toEqual(new Set(["b0"]));
  });
});

describe("pendingUpdates: Übertragung (12.5)", () => {
  it("Erfolg: nach `queuedAt` nacheinander, mit Basis; Liste und Detail-Cache mit Revision der Antwort", async () => {
    await queueUpdate("user-a", recipe("r2", "Zwei"), base("r2"), 20);
    await queueUpdate("user-a", recipe("r1", "Eins"), base("r1"), 10);
    const changeIds = [entry("r1")!.changeId, entry("r2")!.changeId];
    vi.mocked(recipeApi.update).mockImplementation(async (id, body) =>
      detail(id, `server-${id}`, body.recipe_name),
    );
    const store = storeWith("r1", "r2");

    await store.transferPending();

    expect(puts()).toEqual([
      { id: "r1", base: "b0", revision: changeIds[0], name: "Eins" },
      { id: "r2", base: "b0", revision: changeIds[1], name: "Zwei" },
    ]);
    expect(stored()).toEqual([]);
    expect(store.recipes.map((r) => r.recipe_name)).toEqual(["Eins", "Zwei"]);
    expect(store.listRevisions).toEqual({ r1: "server-r1", r2: "server-r2" });
    await vi.waitFor(() =>
      expect(idb.data.get("recipe:r1")).toMatchObject({
        recipe: { recipe_name: "Eins" },
        revision: "server-r1",
      }),
    );
  });

  it("Ausfall beendet den Lauf: Eintrag bleibt, `changeId` als gesendet gemerkt", async () => {
    await queueUpdate("user-a", recipe("r1"), base("r1"), 10);
    await queueUpdate("user-a", recipe("r2"), base("r2"), 20);
    vi.mocked(recipeApi.update).mockRejectedValue(new TypeError("offline"));

    await storeWith("r1", "r2").transferPending();

    expect(puts().map((p) => p.id)).toEqual(["r1"]);
    expect(entry("r1")!.state).toBeUndefined();
    expect(entry("r1")!.sentChangeIds).toEqual([entry("r1")!.changeId]);
    expect(entry("r2")!.sentChangeIds).toEqual([]);
  });

  it("`changeId` steht schon während des PUT in `sentChangeIds` der IndexedDB (W.82)", async () => {
    await queueUpdate("user-a", recipe("r1"), base("r1"));
    const { changeId } = entry("r1")!;
    const answer = deferred<RecipeDetail>();
    const atSend: string[][] = [];
    vi.mocked(recipeApi.update).mockImplementation(() => {
      // Stand der IndexedDB in dem Moment, in dem der PUT rausgeht: Geht die
      // Antwort verloren und endet der Tab, kennt der nächste Lauf die
      // `changeId` als eigene (409 → neue Basis statt Konflikt)
      atSend.push([...(entry("r1")?.sentChangeIds ?? [])]);
      return answer.promise;
    });

    const run = storeWith("r1").transferPending();
    await vi.waitFor(() => expect(recipeApi.update).toHaveBeenCalledOnce());
    expect(atSend).toEqual([[changeId]]);
    expect(entry("r1")!.sentChangeIds).toEqual([changeId]);

    answer.resolve(detail("r1", changeId));
    await run;
    expect(stored()).toEqual([]);
  });

  it("403: `rejected`, Rolle neu laden, nächstes Rezept wird trotzdem versucht", async () => {
    await queueUpdate("user-a", recipe("r1"), base("r1"), 10);
    await queueUpdate("user-a", recipe("r2"), base("r2"), 20);
    vi.mocked(recipeApi.update).mockRejectedValue(
      new ApiError(403, { detail: "Keine Berechtigung" }),
    );
    vi.mocked(api.get).mockResolvedValue({ role: "readonly" });
    const store = storeWith("r1", "r2");
    store.settings = { role: "editor" };

    await store.transferPending();

    expect(entry("r1")).toMatchObject({
      state: "rejected",
      status: 403,
      reason: "Keine Berechtigung",
    });
    expect(entry("r2")!.state).toBe("rejected");
    await vi.waitFor(() => expect(store.settings.role).toBe("readonly"));
    expect(api.get).toHaveBeenCalledExactlyOnceWith("/me/settings");

    // Markiert: kein weiterer Versuch im nächsten Lauf
    await store.transferPending();
    expect(puts()).toHaveLength(2);
  });

  it("404: `gone`, Eintrag bleibt", async () => {
    await queueUpdate("user-a", recipe("r1", "Meins"), base("r1"));
    vi.mocked(recipeApi.update).mockRejectedValue(new ApiError(404, ""));

    await storeWith("r1").transferPending();

    expect(entry("r1")).toMatchObject({
      state: "gone",
      recipe: { recipe_name: "Meins" },
    });
    expect(api.get).not.toHaveBeenCalled();
  });

  it("409 mit fremder Revision: `conflict` mit Serverfassung, Liste zeigt die eigene Fassung (12.6)", async () => {
    await queueUpdate("user-a", recipe("r1", "Meins"), base("r1"));
    const current = detail("r1", "fremd", "Von anderem Gerät");
    vi.mocked(recipeApi.update).mockRejectedValue(
      new ConflictError({}, current),
    );
    const store = storeWith("r1");

    await store.transferPending();

    expect(entry("r1")).toMatchObject({
      state: "conflict",
      recipe: { recipe_name: "Meins" },
      baseRevision: "b0",
      server: { recipe_name: "Von anderem Gerät" },
      serverRevision: "fremd",
    });
    expect(puts()).toHaveLength(1);
    // 12.6: Liste zeigt die eigene Fassung mit Kennzeichen „Konflikt“, die
    // Serverfassung liegt im Eintrag (und im Detail-Cache)
    expect(store.recipes[0].recipe_name).toBe("Meins");
    expect(store.localStatus("r1")).toBe("conflict");
    expect(store.listRevisions.r1).toBeUndefined();
  });

  it("422: `rejected` mit Klartext des Servers", async () => {
    await queueUpdate("user-a", recipe("r1"), base("r1"));
    vi.mocked(recipeApi.update).mockRejectedValue(
      new ApiError(422, {
        detail: "Zutaten und Schritte dürfen nicht leer sein",
      }),
    );

    await storeWith("r1").transferPending();

    expect(entry("r1")).toMatchObject({
      state: "rejected",
      status: 422,
      reason: "Zutaten und Schritte dürfen nicht leer sein",
    });
    expect(api.get).not.toHaveBeenCalled();
  });

  it("verlorene Antwort mit Weiterbearbeitung: genau ein PUT mit Basis c1, kein `conflict`", async () => {
    await queueUpdate("user-a", recipe("r1", "Erst"), base("r1"));
    const c1 = entry("r1")!.changeId;
    const store = storeWith("r1");
    // PUT c1 kommt an, die Antwort geht verloren (Timeout)
    vi.mocked(recipeApi.update).mockRejectedValueOnce(new TypeError("Timeout"));
    await store.transferPending();
    expect(entry("r1")!.sentChangeIds).toEqual([c1]);

    // Weiterbearbeitung, dann Lauf: Server steht auf c1
    await queueUpdate("user-a", recipe("r1", "Dann"), null);
    const c2 = entry("r1")!.changeId;
    vi.mocked(recipeApi.update).mockClear();
    vi.mocked(recipeApi.update)
      .mockRejectedValueOnce(new ConflictError({}, detail("r1", c1, "Erst")))
      .mockResolvedValueOnce(detail("r1", c2, "Dann"));

    await store.transferPending();

    expect(puts()).toEqual([
      { id: "r1", base: "b0", revision: c2, name: "Dann" },
      { id: "r1", base: c1, revision: c2, name: "Dann" },
    ]);
    expect(puts().filter((p) => p.base === c1)).toHaveLength(1);
    expect(stored()).toEqual([]);
    expect(store.recipes[0].recipe_name).toBe("Dann");
    expect(store.listRevisions.r1).toBe(c2);
  });

  it("Schutz: 409 auf genau diesen Stand (vom Server nicht erzeugt, er antwortet dann 200): neue `changeId`, kein 422", async () => {
    await queueUpdate("user-a", recipe("r1", "Meins"), base("r1"));
    const c1 = entry("r1")!.changeId;
    vi.mocked(recipeApi.update)
      .mockRejectedValueOnce(new ConflictError({}, detail("r1", c1, "Meins")))
      .mockImplementationOnce(async (id, body) =>
        detail(id, body.revision!, body.recipe_name),
      );

    await storeWith("r1").transferPending();

    const [, second] = puts();
    expect(second.base).toBe(c1);
    expect(second.revision).not.toBe(c1);
    expect(stored()).toEqual([]);
  });

  it("während des PUT bearbeitet: neue Basis aus der Antwort, zweiter PUT mit dem neuen Stand", async () => {
    await queueUpdate("user-a", recipe("r1", "Erst"), base("r1"));
    const put = deferred<RecipeDetail>();
    vi.mocked(recipeApi.update)
      .mockReturnValueOnce(put.promise)
      .mockImplementationOnce(async (id, body) =>
        detail(id, "s2", body.recipe_name),
      );
    const store = storeWith("r1");

    const run = store.transferPending();
    await vi.waitFor(() => expect(recipeApi.update).toHaveBeenCalledOnce());
    await queueUpdate("user-a", recipe("r1", "Dann"), null);
    const c2 = entry("r1")!.changeId;
    put.resolve(detail("r1", "s1", "Erst"));
    await run;

    expect(puts()).toEqual([
      expect.objectContaining({ base: "b0", name: "Erst" }),
      { id: "r1", base: "s1", revision: c2, name: "Dann" },
    ]);
    expect(stored()).toEqual([]);
    expect(store.recipes[0].recipe_name).toBe("Dann");
    expect(store.listRevisions.r1).toBe("s2");
  });

  it("zum Löschen vorgemerkt: kein PUT; nach bestätigter Löschung ist der Eintrag weg", async () => {
    await queueUpdate("user-a", recipe("r1"), base("r1"));
    idb.data.set("pendingDeletes", [
      { uuid: "r1", sub: "user-a", dueAt: Date.now() + 60_000 },
    ]);
    const store = storeWith("r1");

    await store.transferPending();
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(entry("r1")).toBeDefined();

    // Frist abgelaufen, Löschung bestätigt (`deleteRecipe` → `forgetRecipe`)
    expect((await store.deleteRecipe("r1")).status).toBe("deleted");
    await vi.waitFor(() => expect(stored()).toEqual([]));
    expect(recipeApi.update).not.toHaveBeenCalled();
  });

  it("anderer Tab hält den Lock: kein PUT; danach überträgt der nächste Auslöser", async () => {
    await queueUpdate("user-a", recipe("r1"), base("r1"));
    vi.mocked(recipeApi.update).mockResolvedValue(detail("r1", "s1"));
    const locks = installLocks();
    const release = locks.holdElsewhere(TRANSFER_LOCK);
    const store = storeWith("r1");

    await store.transferPending();
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(entry("r1")!.sentChangeIds).toEqual([]);

    release();
    await vi.waitFor(() => expect(locks.held(TRANSFER_LOCK)).toBe(false));
    await store.transferPending();
    expect(recipeApi.update).toHaveBeenCalledOnce();
    expect(stored()).toEqual([]);
  });
});

describe("pendingUpdates: PUT nach dem Anlegen (12.5)", () => {
  const pendingCreates = () =>
    (idb.data.get("pendingCreates") ?? []) as PendingCreate[];

  it("Übertragung: nachgeschobener PUT mit Basis der POST-Antwort, 409 → `conflict`-Eintrag", async () => {
    idb.data.set("pendingCreates", [
      { recipe: recipe("n1", "Erst"), sub: "user-a" },
    ]);
    const post = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValueOnce(post.promise);
    const current = detail("n1", "fremd", "Von anderem Gerät");
    vi.mocked(recipeApi.update).mockRejectedValueOnce(
      new ConflictError({}, current),
    );
    const store = useRecipeStore();
    store.recipes = [recipe("n1", "Erst")];
    store.pendingIds = ["n1"];

    const run = store.transferPending();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalledOnce());
    // Während des POST bearbeitet: PUT folgt
    idb.data.set("pendingCreates", [
      { recipe: recipe("n1", "Dann"), sub: "user-a" },
    ]);
    post.resolve(detail("n1", "p1", "Erst"));
    await run;

    expect(puts()).toEqual([
      expect.objectContaining({ id: "n1", base: "p1", name: "Dann" }),
    ]);
    expect(pendingCreates()).toEqual([]);
    expect(entry("n1")).toMatchObject({
      sub: "user-a",
      state: "conflict",
      recipe: { recipe_name: "Dann" },
      base: { recipe_name: "Erst" },
      baseRevision: "p1",
      server: { recipe_name: "Von anderem Gerät" },
      serverRevision: "fremd",
    });
    // Liste: nicht mehr vorgemerkt, aber eigene Fassung mit „Konflikt“
    // (12.6); Meldung wie bisher
    expect(store.recipes[0].recipe_name).toBe("Dann");
    expect(store.localStatus("n1")).toBe("conflict");
    expect(store.pendingIds).toEqual([]);
    expect(store.listRevisions.n1).toBeUndefined();
    expect(store.transferReport?.updateRejected).toEqual([
      { recipe_name: "Dann", error: expect.any(ConflictError) },
    ]);
  });

  it("Anlegen online nach eigenem 409: PUT mit Basis des GET, 409 → `conflict`-Eintrag", async () => {
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, ""));
    vi.mocked(recipeApi.get).mockResolvedValue(detail("n1", "g1", "Alt"));
    const current = detail("n1", "fremd", "Von anderem Gerät");
    vi.mocked(recipeApi.update).mockRejectedValue(
      new ConflictError({}, current),
    );
    const store = useRecipeStore();

    const result = await store.appendRecipe(recipe("n1", "Meins"));

    expect(puts()).toEqual([
      expect.objectContaining({ id: "n1", base: "g1", name: "Meins" }),
    ]);
    expect(puts()[0].revision).not.toBe("g1");
    expect(result).toEqual({
      status: "created",
      detail: current,
      updateError: expect.any(ConflictError),
    });
    expect(entry("n1")).toMatchObject({
      state: "conflict",
      recipe: { recipe_name: "Meins" },
      baseRevision: "g1",
      serverRevision: "fremd",
    });
    expect(store.recipes.map((r) => r.recipe_name)).toEqual(["Meins"]);
    expect(store.localStatus("n1")).toBe("conflict");
  });
});

describe("pendingUpdates: Übergabe aus `pendingCreates` (12.5, Nacharbeit 1)", () => {
  const pendingCreates = () =>
    (idb.data.get("pendingCreates") ?? []) as PendingCreate[];
  const current = detail("n1", "fremd", "Von anderem Gerät");

  /**
   * Vorgemerkte Anlage „Meins“; im Lauf: POST 409 (Antwort ging verloren),
   * GET zeigt den eigenen Stand „Alt“ (g1), PUT gegen g1 trifft auf einen
   * fremden Stand.
   */
  function lostPostThenForeignChange() {
    idb.data.set("pendingCreates", [
      { recipe: recipe("n1", "Meins"), sub: "user-a" },
    ]);
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, ""));
    vi.mocked(recipeApi.get).mockResolvedValue(detail("n1", "g1", "Alt"));
    vi.mocked(recipeApi.update).mockRejectedValue(
      new ConflictError({}, current),
    );
    const store = useRecipeStore();
    store.recipes = [recipe("n1", "Meins")];
    store.pendingIds = ["n1"];
    return store;
  }

  /**
   * Vor jedem Schreiben in die IndexedDB `hook(key)` aufrufen; `pendingCreates`
   * nach dem `conflict`-Eintrag (`afterConflict`) ist die Übergabe.
   */
  async function onWrite(hook: (key: string, afterConflict: boolean) => void) {
    const { update } = await import("idb-keyval");
    const original = vi.mocked(update).getMockImplementation()!;
    let afterConflict = false;
    vi.mocked(update).mockImplementation(async (key, change) => {
      if (key === "pendingUpdates") afterConflict = true;
      hook(key as string, afterConflict);
      await original(key, change);
    });
    return () => vi.mocked(update).mockImplementation(original);
  }

  const setPendingCreate = (patch: Partial<PendingCreate>) =>
    idb.data.set("pendingCreates", [{ ...pendingCreates()[0], ...patch }]);

  it("Übertragung: POST 409 → GET → PUT 409 → `conflict`-Eintrag mit Basis des GET", async () => {
    const store = lostPostThenForeignChange();

    await store.transferPending();

    expect(recipeApi.get).toHaveBeenCalledExactlyOnceWith("n1");
    expect(puts()).toEqual([
      expect.objectContaining({ id: "n1", base: "g1", name: "Meins" }),
    ]);
    expect(pendingCreates()).toEqual([]);
    expect(entry("n1")).toMatchObject({
      state: "conflict",
      recipe: { recipe_name: "Meins" },
      base: { recipe_name: "Alt" },
      baseRevision: "g1",
      serverRevision: "fremd",
    });
    expect(store.recipes[0].recipe_name).toBe("Meins");
    expect(store.localStatus("n1")).toBe("conflict");
    expect(store.pendingIds).toEqual([]);
    expect(store.transferReport?.updateRejected).toEqual([
      { recipe_name: "Meins", error: expect.any(ConflictError) },
    ]);
  });

  it("Bearbeitung während der Übergabe: neuer Stand im `conflict`-Eintrag, raus aus `pendingCreates`", async () => {
    const store = lostPostThenForeignChange();
    let edited = false;
    await onWrite((key, afterConflict) => {
      if (key !== "pendingCreates" || !afterConflict || edited) return;
      edited = true;
      setPendingCreate({ recipe: recipe("n1", "Meins 2") });
    });

    await store.transferPending();

    expect(edited).toBe(true);
    expect(pendingCreates()).toEqual([]);
    expect(entry("n1")).toMatchObject({
      state: "conflict",
      recipe: { recipe_name: "Meins 2" },
      baseRevision: "g1",
    });
    expect(store.transferReport?.updateRejected[0].recipe_name).toBe("Meins 2");
  });

  it("Löschung während der Übergabe: auf dem Server gelöscht, `conflict`-Eintrag verworfen", async () => {
    const store = lostPostThenForeignChange();
    let deleted = false;
    await onWrite((key, afterConflict) => {
      if (key !== "pendingCreates" || !afterConflict || deleted) return;
      deleted = true;
      setPendingCreate({ deleted: true });
    });

    await store.transferPending();

    expect(deleted).toBe(true);
    expect(recipeApi.delete).toHaveBeenCalledExactlyOnceWith("n1");
    expect(pendingCreates()).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it("vor dem Schreiben gelöscht (während des PUT): löschen, kein `conflict`-Eintrag", async () => {
    const store = lostPostThenForeignChange();
    vi.mocked(recipeApi.update).mockImplementation(async () => {
      setPendingCreate({ deleted: true });
      throw new ConflictError({}, current);
    });
    const { update } = await import("idb-keyval");

    await store.transferPending();

    expect(recipeApi.delete).toHaveBeenCalledExactlyOnceWith("n1");
    expect(pendingCreates()).toEqual([]);
    expect(stored()).toEqual([]);
    expect(
      vi.mocked(update).mock.calls.filter(([k]) => k === "pendingUpdates"),
    ).toEqual([]);
  });

  it("halbe Übergabe: nächster Lauf sendet nicht erneut, sondern schließt sie ab", async () => {
    const store = lostPostThenForeignChange();
    // Lauf 1: `conflict`-Eintrag geschrieben, Entfernen aus `pendingCreates`
    // scheitert (IndexedDB)
    const restore = await onWrite((key, afterConflict) => {
      if (key === "pendingCreates" && afterConflict) {
        throw new Error("IDB gesperrt");
      }
    });
    await store.transferPending();
    restore();
    expect(pendingCreates()).toHaveLength(1);
    expect(entry("n1")!.state).toBe("conflict");
    const calls = {
      create: vi.mocked(recipeApi.create).mock.calls.length,
      put: puts().length,
    };

    // Dazwischen bearbeitet; Lauf 2: Server steht auf „fremd“. Ein erneutes
    // Senden (POST 409 → GET → PUT gegen „fremd“) überschriebe es still.
    setPendingCreate({ recipe: recipe("n1", "Meins 2") });
    vi.mocked(recipeApi.get).mockResolvedValue(current);
    vi.mocked(recipeApi.update).mockResolvedValue(
      detail("n1", "überschrieben", "Meins 2"),
    );
    await store.transferPending();

    expect(vi.mocked(recipeApi.create).mock.calls).toHaveLength(calls.create);
    expect(puts()).toHaveLength(calls.put);
    expect(pendingCreates()).toEqual([]);
    expect(entry("n1")).toMatchObject({
      state: "conflict",
      recipe: { recipe_name: "Meins 2" },
      baseRevision: "g1",
      serverRevision: "fremd",
    });
    expect(store.pendingIds).toEqual([]);
  });
});
