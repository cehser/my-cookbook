import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

/**
 * Offline speichern und Entscheidungen zu vorgemerkten Änderungen (12.6):
 * echter Store über einer IndexedDB-Map (Muster `pendingUpdates.spec.ts`),
 * dazu der echte Detail-Cache, Entwurfsfotos und Upload-Vormerkung.
 */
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
vi.mock("@/js/idbUpdate", async () =>
  (await import("@/test/fakeIdbUpdate")).fakeIdbUpdate(idb.data),
);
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
vi.mock("@/api/images", () => ({
  imageApi: {
    list: vi.fn(async () => []),
    upload: vi.fn(async () => ({ id: "img-1" })),
    delete: vi.fn(async () => undefined),
  },
}));
vi.mock("@/store/idbCleanup", () => ({
  scheduleIdbCleanup: vi.fn(() => null),
}));

import { ApiError, ApiTimeoutError, ConflictError } from "@/api/client";
import {
  recipeApi,
  type RecipeDetail,
  type RecipeListItem,
  type RecipeUpdatePayload,
} from "@/api/recipes";
import { imageApi } from "@/api/images";
import { ensureAuth, isAuthenticated, loginFollows } from "@/auth/session";
import { useRecipeStore } from "@/store/recipeStore";
import { LocalSaveError } from "@/store/pendingCreates";
import { queueUpdate, type PendingUpdate } from "@/store/pendingUpdates";
import { COPY_SUFFIX } from "@/store/localUpdates";
import { installLocks, uninstallLocks } from "@/test/fakeLocks";
import { TRANSFER_LOCK } from "@/store/transferLock";
import { scheduleIdbCleanup, type CleanupContext } from "@/store/idbCleanup";
import type { Recipe } from "@/types/recipe";

const recipe = (uuid: string, name = uuid, extra: Partial<Recipe> = {}) =>
  ({
    recipe_uuid: uuid,
    recipe_name: name,
    ingredients: [{ name: "Mehl" }],
    steps: [{ step: "Backen" }],
    sections: [],
    ...extra,
  }) as unknown as Recipe;

/** Antwort des Servers mit Revision `revision`. */
const detail = (
  uuid: string,
  revision: string,
  name = uuid,
  extra: Partial<RecipeDetail> = {},
) =>
  ({
    id: uuid,
    recipe_name: name,
    data: { ingredients: [{ name: "Mehl" }], steps: [{ step: "Backen" }] },
    tags: [],
    first_image_id: null,
    created_by: "user-a",
    updated_by: "user-a",
    created_at: "2026-11-24T10:00:00Z",
    updated_at: "2026-11-24T10:00:00Z",
    revision,
    ...extra,
  }) as RecipeDetail;

/** Listenzeile der API mit Revision. */
const listItem = (uuid: string, revision: string, name = uuid) =>
  ({
    id: uuid,
    recipe_name: name,
    tags: [],
    first_image_id: null,
    updated_at: "2026-11-24T10:00:00Z",
    created_by: "user-a",
    revision,
  }) as unknown as RecipeListItem;

const stored = () => (idb.data.get("pendingUpdates") ?? []) as PendingUpdate[];
const entry = (uuid: string) =>
  stored().find((e) => e.recipe.recipe_uuid === uuid);

const puts = () =>
  vi.mocked(recipeApi.update).mock.calls.map(([id, body]) => {
    const b = body as RecipeUpdatePayload;
    return { id, base: b.base_revision, revision: b.revision };
  });

/** Store mit Serverzeilen (Revision `b0`), Detail-Cache mit Serverfassung. */
function storeWith(...uuids: string[]) {
  const store = useRecipeStore();
  store.recipes = uuids.map((u) => recipe(u, `${u} Server`));
  for (const u of uuids) {
    store.listRevisions[u] = "b0";
    idb.data.set(`recipe:${u}`, {
      recipe: recipe(u, `${u} Server`),
      revision: "b0",
    });
  }
  store.settings = { role: "editor" };
  return store;
}

/** Speichern wie der Editor: Basis `b0`, Revision `c1`. */
function editorSave(store: ReturnType<typeof useRecipeStore>, r: Recipe) {
  return store.setRecipe(r, {
    baseRevision: "b0",
    revision: "c1",
    sent: ["c1"],
    baseRecipe: recipe(r.recipe_uuid, `${r.recipe_uuid} Server`),
  });
}

/** Ohne Verbindung (Sitzung `offline`) */
function goOffline() {
  vi.mocked(ensureAuth).mockResolvedValue("offline");
  vi.mocked(isAuthenticated).mockResolvedValue(false);
}

function goOnline() {
  vi.mocked(ensureAuth).mockResolvedValue("valid");
  vi.mocked(isAuthenticated).mockResolvedValue(true);
}

/** Konflikt-Eintrag wie nach einem 409 der Übertragung. */
async function conflictEntry(uuid: string) {
  await queueUpdate("user-a", recipe(uuid, "Meins"), {
    recipe: recipe(uuid, "Basis"),
    revision: "b0",
  });
  const e = entry(uuid)!;
  idb.data.set("pendingUpdates", [
    {
      ...e,
      state: "conflict",
      server: recipe(uuid, "Von anderem Gerät"),
      serverRevision: "fremd",
    },
  ]);
}

beforeEach(() => {
  vi.resetAllMocks();
  idb.data.clear();
  idb.sub = "user-a";
  setActivePinia(createPinia());
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  localStorage.clear();
});

afterEach(() => {
  uninstallLocks();
});

describe("recipeStore: Tags an der Karte offline (12.9, T-B)", () => {
  /** Karte: Listenzeile (Revision `b0`) samt Detail-Cache mit `b0`. */
  function cardStore() {
    const store = storeWith("r1");
    store.recipes[0] = {
      recipe_uuid: "r1",
      recipe_name: "r1 Server",
      tags: ["alt"],
      ingredients: [],
      steps: [],
      listOnly: true,
    } as unknown as Recipe;
    return store;
  }

  it("Tag offline mit Detail → `local`: vollständige Fassung vorgemerkt, Basis = Detail-Cache", async () => {
    goOffline();
    const store = cardStore();
    idb.data.set("recipe:r1", {
      recipe: recipe("r1", "r1 Server", { tags: ["alt"] }),
      revision: "d1",
    });

    const result = await store.setRecipeTags("r1", ["alt", "neu"]);

    expect(result).toMatchObject({
      status: "local",
      update: { queued: "added" },
    });
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(entry("r1")).toMatchObject({
      recipe: {
        recipe_name: "r1 Server",
        tags: ["alt", "neu"],
        ingredients: [{ name: "Mehl" }],
        steps: [{ step: "Backen" }],
      },
      base: { tags: ["alt"], ingredients: [{ name: "Mehl" }] },
      baseRevision: "d1",
      sentChangeIds: [],
    });
    expect(entry("r1")!.recipe.listOnly).toBeUndefined();
    // Karte: neue Tags, Kennzeichen „Geändert“, Zeile ist die Vormerkung
    expect(store.recipes[0]).toMatchObject({
      tags: ["alt", "neu"],
      ingredients: [{ name: "Mehl" }],
    });
    expect(store.recipes[0].listOnly).toBeUndefined();
    expect(store.localStatus("r1")).toBe("changed");
    expect(store.listRevisions.r1).toBeUndefined();
  });

  it("Tag offline ohne Detail → `failed`, nichts vorgemerkt, Zeile unverändert", async () => {
    goOffline();
    const store = cardStore();
    idb.data.delete("recipe:r1");

    const result = await store.setRecipeTags("r1", ["neu"]);

    expect(result.status).toBe("failed");
    expect(stored()).toEqual([]);
    expect(store.recipes[0].tags).toEqual(["alt"]);
    expect(store.localStatus("r1")).toBeNull();
  });

  it("Ausfall des Tag-PUT → vorgemerkt mit dessen Revision; später genau ein PUT mit Basis", async () => {
    const store = cardStore();
    vi.mocked(recipeApi.update).mockRejectedValueOnce(new ApiError(503, ""));

    const result = await store.setRecipeTags("r1", ["neu"]);

    expect(result.status).toBe("local");
    const sent = puts()[0];
    expect(sent).toMatchObject({ id: "r1", base: "b0" });
    expect(entry("r1")).toMatchObject({
      baseRevision: "b0",
      changeId: sent.revision,
      sentChangeIds: [sent.revision],
      recipe: { tags: ["neu"], ingredients: [{ name: "Mehl" }] },
    });

    // Übertragung: vollständige Fassung gegen die Basis des Detail-Cache
    vi.mocked(recipeApi.update).mockImplementation(async (id, body) =>
      detail(id, (body as RecipeUpdatePayload).revision!, "r1 Server", {
        tags: ["neu"],
      }),
    );
    await store.transferPending();

    expect(puts()).toHaveLength(2);
    expect(puts()[1]).toEqual({
      id: "r1",
      base: "b0",
      revision: sent.revision,
    });
    const body = vi.mocked(recipeApi.update).mock.calls[1][1];
    expect(body).toMatchObject({
      tags: ["neu"],
      data: { ingredients: [{ name: "Mehl" }] },
    });
    expect(stored()).toEqual([]);
    expect(store.localStatus("r1")).toBeNull();
    expect(store.recipes[0].tags).toEqual(["neu"]);
  });

  /**
   * Nacharbeit 1: Tag-PUT (Basis = Listen-Revision `b0`) kam an, Antwort
   * verloren (503); Detail-Cache trägt Revision `detailRevision`. Danach
   * offline weiterbearbeitet; die Übertragung trifft auf den Stand des
   * Tag-PUT (409 mit dessen Revision).
   */
  async function lostTagPutThenEdit(detailRevision: string) {
    const store = cardStore();
    idb.data.set("recipe:r1", {
      recipe: recipe("r1", "r1 Detail", { tags: ["alt"] }),
      revision: detailRevision,
    });
    vi.mocked(recipeApi.update).mockRejectedValueOnce(new ApiError(503, ""));
    expect((await store.setRecipeTags("r1", ["neu"])).status).toBe("local");
    const tagRevision = puts()[0].revision!;

    goOffline();
    const loaded = await store.loadCompleteEntry(store.recipes[0]);
    await store.setRecipe(
      { ...loaded!.recipe, recipe_name: "Weiter bearbeitet" },
      { baseRevision: loaded!.revision, revision: "c2" },
    );

    goOnline();
    vi.mocked(recipeApi.update).mockImplementation(async (id, body) => {
      const b = body as RecipeUpdatePayload;
      if (b.base_revision !== tagRevision) {
        throw new ConflictError(
          null,
          detail(id, tagRevision, "Fremd geändert", { tags: ["neu"] }),
        );
      }
      return detail(id, b.revision!, "Weiter bearbeitet");
    });
    await store.transferPending();
    return { store, tagRevision };
  }

  it("Ausfall des Tag-PUT, Detail älter als die Zeile: fremder Stand wird `conflict`, nicht überschrieben", async () => {
    const { store, tagRevision } = await lostTagPutThenEdit("d-alt");

    // Basis bleibt das Detail, die Revision des Tag-PUT gilt nicht als eigene
    expect(entry("r1")).toMatchObject({
      baseRevision: "d-alt",
      state: "conflict",
      serverRevision: tagRevision,
      recipe: { recipe_name: "Weiter bearbeitet", tags: ["neu"] },
    });
    expect(entry("r1")!.sentChangeIds).not.toContain(tagRevision);
    // Tag-PUT und genau ein PUT der Übertragung, kein erneutes Senden
    expect(puts()).toHaveLength(2);
    expect(puts()[1].base).toBe("d-alt");
    expect(store.localStatus("r1")).toBe("conflict");
  });

  it("Gegenprobe: Detail gleich der Zeile → Revision des Tag-PUT ist eigene, erneut gesendet ohne Konflikt", async () => {
    const { store, tagRevision } = await lostTagPutThenEdit("b0");

    expect(puts()).toHaveLength(3);
    expect(puts()[1].base).toBe("b0");
    expect(puts()[2].base).toBe(tagRevision);
    expect(stored()).toEqual([]);
    expect(store.localStatus("r1")).toBeNull();
  });

  it("Ausfall des Tag-PUT ohne Listen-Revision (unbedingt gesendet): `failed`, nichts vorgemerkt", async () => {
    const store = cardStore();
    delete store.listRevisions.r1;
    vi.mocked(recipeApi.update).mockRejectedValueOnce(new ApiError(503, ""));

    const result = await store.setRecipeTags("r1", ["neu"]);

    expect(puts()).toEqual([
      { id: "r1", base: undefined, revision: undefined },
    ]);
    expect(result.status).toBe("failed");
    expect(stored()).toEqual([]);
    expect(store.recipes[0].tags).toEqual(["alt"]);
    expect(store.localStatus("r1")).toBeNull();
  });

  it("spätere Vollbearbeitung behält die Basis des Tag-Eintrags", async () => {
    goOffline();
    const store = cardStore();
    await store.setRecipeTags("r1", ["neu"]);
    const before = entry("r1")!;

    // Editor lädt die Fassung des Eintrags und speichert offline
    const loaded = await store.loadCompleteEntry(store.recipes[0]);
    expect(loaded?.recipe.tags).toEqual(["neu"]);
    const result = await store.setRecipe(
      { ...loaded!.recipe, recipe_name: "Umbenannt" },
      { baseRevision: loaded!.revision, revision: "c2" },
    );

    expect(result).toMatchObject({
      status: "local",
      update: { queued: "edited" },
    });
    expect(entry("r1")).toMatchObject({
      recipe: { recipe_name: "Umbenannt", tags: ["neu"] },
      base: before.base,
      baseRevision: "b0",
    });
    expect(entry("r1")!.changeId).not.toBe(before.changeId);
  });

  it("offener Eintrag → Tag nur im Eintrag, mit Sitzung genau ein PUT", async () => {
    goOffline();
    const store = cardStore();
    await editorSave(store, recipe("r1", "Offline"));

    goOnline();
    vi.mocked(recipeApi.update).mockImplementation(async (id, body) =>
      detail(id, (body as RecipeUpdatePayload).revision!, "Offline", {
        tags: ["neu"],
      }),
    );
    const result = await store.setRecipeTags("r1", ["neu"]);

    expect(result).toMatchObject({
      status: "local",
      update: { queued: "edited", sending: true },
    });
    await vi.waitFor(() => expect(stored()).toEqual([]));
    // Kein Tag-PUT ohne `data`: ein einziger PUT mit der Fassung des Eintrags
    expect(puts()).toHaveLength(1);
    expect(puts()[0].base).toBe("b0");
    expect(vi.mocked(recipeApi.update).mock.calls[0][1]).toMatchObject({
      tags: ["neu"],
      recipe_name: "Offline",
    });
  });
});

describe("recipeStore: offline speichern (12.6)", () => {
  it("offline speichern → `local`: Vormerkung mit Basis aus dem Editor, kein PUT", async () => {
    goOffline();
    const store = storeWith("r1");

    const result = await editorSave(store, recipe("r1", "Offline"));

    expect(result).toMatchObject({
      status: "local",
      update: { queued: "added" },
    });
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(entry("r1")).toMatchObject({
      recipe: { recipe_name: "Offline" },
      base: { recipe_name: "r1 Server" },
      baseRevision: "b0",
      sentChangeIds: [],
    });
    expect(store.localStatus("r1")).toBe("changed");
    expect(store.listRevisions.r1).toBeUndefined();
  });

  it("Liste und Ansicht zeigen die lokale Fassung, auch nach Listenabruf und Neustart", async () => {
    goOffline();
    const store = storeWith("r1");
    await editorSave(store, recipe("r1", "Offline"));
    expect(store.recipes[0].recipe_name).toBe("Offline");

    // Ansicht bzw. Editor: Fassung des Eintrags, Revision = seine `changeId`
    const shown = await store.loadCompleteEntry(store.recipes[0]);
    expect(shown?.recipe.recipe_name).toBe("Offline");
    expect(shown?.revision).toBe(entry("r1")!.changeId);

    // Listenabruf mit Netz (Übertragung scheitert): Serverzeile ersetzt nicht
    goOnline();
    vi.mocked(recipeApi.listAll).mockResolvedValue([
      listItem("r1", "b0", "r1 Server"),
    ]);
    await store.loadRecipesFromApi();
    expect(store.recipes.map((r) => r.recipe_name)).toEqual(["Offline"]);
    expect(store.localStatus("r1")).toBe("changed");
    expect(store.listRevisions.r1).toBeUndefined();

    // Neustart offline: Cache-Vorschau überlagert ebenso
    setActivePinia(createPinia());
    const restarted = useRecipeStore();
    await restarted.showCachedData();
    expect(restarted.recipes.map((r) => r.recipe_name)).toEqual(["Offline"]);
    expect(restarted.localStatus("r1")).toBe("changed");
  });

  it("Prefetch und Serverantworten überschreiben die angezeigte Fassung nicht", async () => {
    goOffline();
    const store = storeWith("r1");
    await editorSave(store, recipe("r1", "Offline"));

    vi.mocked(recipeApi.get).mockResolvedValue(
      detail("r1", "b2", "Neuer vom Server"),
    );
    await store.prefetchRecipeDetails(new Map([["r1", "b2"]]));
    store.noteServerVersion(detail("r1", "b3", "Noch neuer"));

    // Detail-Cache hält den Server, Liste und Ansicht die lokale Fassung
    await vi.waitFor(() =>
      expect(idb.data.get("recipe:r1")).toMatchObject({ revision: "b3" }),
    );
    expect(store.recipes[0].recipe_name).toBe("Offline");
    const shown = await store.loadCompleteEntry(store.recipes[0]);
    expect(shown?.recipe.recipe_name).toBe("Offline");
  });

  it("W.87: offener Eintrag geht dem Detail-Cache vor, auch bei gleicher Revision wie die Liste", async () => {
    goOffline();
    const store = storeWith("r1");
    await editorSave(store, recipe("r1", "Offline"));

    // Liste und Detail-Cache auf demselben Serverstand (Prefetch)
    goOnline();
    store.listRevisions.r1 = "b0";
    const shown = await store.loadCompleteEntry(store.recipes[0]);

    expect(shown?.recipe.recipe_name).toBe("Offline");
    expect(shown?.revision).toBe(entry("r1")!.changeId);
    expect(recipeApi.get).not.toHaveBeenCalled();
  });

  it("Verwerfen zeigt den Serverstand (Detail-Cache), Eintrag und Fotos weg", async () => {
    goOffline();
    const store = storeWith("r1");
    await editorSave(store, recipe("r1", "Offline"));
    idb.data.set("imageUploads:user-a:r1", { sub: "user-a", uuid: "r1" });

    expect((await store.discardMine("r1")).status).toBe("discarded");

    expect(stored()).toEqual([]);
    expect(store.recipes[0].recipe_name).toBe("r1 Server");
    expect(store.listRevisions.r1).toBe("b0");
    expect(store.localStatus("r1")).toBeNull();
    expect(idb.data.has("imageUploads:user-a:r1")).toBe(false);
  });

  it("Bearbeitung mit offenem Eintrag ändert nur den Eintrag, mit Sitzung geht er gleich raus", async () => {
    goOffline();
    const store = storeWith("r1");
    await editorSave(store, recipe("r1", "Erst"));
    const first = entry("r1")!.changeId;

    goOnline();
    vi.mocked(recipeApi.update).mockImplementation(async (id, body) =>
      detail(id, (body as RecipeUpdatePayload).revision!, "Dann"),
    );
    const result = await editorSave(store, recipe("r1", "Dann"));

    expect(result).toMatchObject({
      status: "local",
      update: { queued: "edited" },
    });
    await vi.waitFor(() => expect(stored()).toEqual([]));
    // Genau ein PUT, gegen die Basis des Eintrags, nicht gegen die des Editors
    expect(puts()).toHaveLength(1);
    expect(puts()[0].base).toBe("b0");
    expect(puts()[0].revision).not.toBe(first);
    await vi.waitFor(() => expect(store.localStatus("r1")).toBeNull());
    expect(store.recipes[0].recipe_name).toBe("Dann");
  });

  it("Timeout im Editor → Vormerkung mit derselben `changeId`; nächster Lauf: genau ein PUT, kein Konflikt", async () => {
    const store = storeWith("r1");
    vi.mocked(recipeApi.update).mockRejectedValueOnce(
      new ApiTimeoutError(30000),
    );

    const result = await editorSave(store, recipe("r1", "Meins"));

    expect(result).toMatchObject({
      status: "local",
      update: { changeId: "c1", queued: "added" },
    });
    expect(entry("r1")).toMatchObject({
      changeId: "c1",
      sentChangeIds: ["c1"],
      baseRevision: "b0",
    });

    // Der erste PUT kam an: Der Server wiederholt (200 mit Revision c1)
    vi.mocked(recipeApi.update).mockResolvedValue(detail("r1", "c1", "Meins"));
    await store.transferPending();

    expect(puts()).toEqual([
      { id: "r1", base: "b0", revision: "c1" },
      { id: "r1", base: "b0", revision: "c1" },
    ]);
    expect(stored()).toEqual([]);
    expect(store.localStatus("r1")).toBeNull();
    expect(store.listRevisions.r1).toBe("c1");
  });

  it("5xx bzw. `rejected` ohne Netz: vorgemerkt; `rejected` mit Netz: `failed`", async () => {
    const store = storeWith("r1", "r2");
    vi.mocked(recipeApi.update).mockRejectedValue(new ApiError(503, ""));
    expect((await editorSave(store, recipe("r1"))).status).toBe("local");

    // Sitzung abgelehnt: auch `isAuthenticated` ist dann `false`. Sonst stieße
    // die Bearbeitung des offenen Eintrags unten eine Übertragung an
    // (`onLocalUpdate`), die niemand abwartet; sie liefe im nächsten Test
    // weiter, dessen `transferPending` sich als Nachlauf an den Lauf mit dem
    // alten Store hängte (W.89)
    vi.mocked(ensureAuth).mockResolvedValue("rejected");
    vi.mocked(isAuthenticated).mockResolvedValue(false);
    expect((await editorSave(store, recipe("r2"))).status).toBe("local");

    vi.mocked(loginFollows).mockReturnValue(true);
    const failed = await editorSave(store, recipe("r2", "neu"));
    // r2 hat schon einen Eintrag: der gilt, auch ohne Sitzung
    expect(failed).toMatchObject({
      status: "local",
      update: { sending: false },
    });
    idb.data.delete("pendingUpdates");
    store.updateStates = {};
    const rejected = await editorSave(store, recipe("r2", "neu"));
    expect(rejected).toMatchObject({ status: "failed" });
    expect(stored()).toEqual([]);
  });

  it("Vormerkung nicht schreibbar → `failed` mit `LocalSaveError`", async () => {
    goOffline();
    const { update } = await import("idb-keyval");
    vi.mocked(update).mockImplementation(async (k, fn) => {
      if (k === "pendingUpdates") throw new Error("Speicher voll");
      idb.data.set(k as string, structuredClone(fn(idb.data.get(k as string))));
    });
    const result = await editorSave(storeWith("r1"), recipe("r1"));
    expect(result.status).toBe("failed");
    expect(result.status === "failed" && result.error).toBeInstanceOf(
      LocalSaveError,
    );
  });

  it("Basis ohne Revision bzw. Listenzeile offline: nicht vormerkbar, `failed` wie bisher", async () => {
    goOffline();
    const store = storeWith("r1");
    const noBase = await store.setRecipe(recipe("r1"), {
      baseRevision: null,
      revision: "c1",
    });
    expect(noBase.status).toBe("failed");
    // Karte: Listenzeile ohne Zutaten, Detail-Cache im Altformat (O17)
    store.recipes[0] = { ...recipe("r1"), ingredients: [], listOnly: true };
    idb.data.set("recipe:r1", recipe("r1", "Altformat"));
    const tags = await store.setRecipeTags("r1", ["neu"]);
    expect(tags.status).toBe("failed");
    expect(stored()).toEqual([]);
  });

  it("Löschen nimmt den Eintrag mit; `canDelete` folgt weiter der Rolle", async () => {
    goOffline();
    const store = storeWith("r1");
    store.userSub = "user-a";
    store.recipes[0].created_by = "user-b";
    await editorSave(store, recipe("r1", "Offline", { created_by: "user-b" }));
    store.settings = { role: "editor" };
    expect(store.canDelete(store.recipes[0])).toBe(false);
    store.settings = { role: "admin" };
    expect(store.canDelete(store.recipes[0])).toBe(true);

    goOnline();
    expect((await store.deleteRecipe("r1")).status).toBe("deleted");
    await vi.waitFor(() => expect(stored()).toEqual([]));
    expect(store.localStatus("r1")).toBeNull();
  });
});

describe("recipeStore: Uploads warten auf den PUT (12.6, O7)", () => {
  const queued = () =>
    idb.data.set("imageUploads:user-a:r1", {
      sub: "user-a",
      uuid: "r1",
      sources: [{ type: "image/jpeg", data: new ArrayBuffer(3) }],
    });

  it("offener Eintrag: Fotos warten; nach dem PUT werden sie hochgeladen", async () => {
    goOffline();
    const store = storeWith("r1");
    await editorSave(store, recipe("r1", "Offline"));
    queued();

    goOnline();
    vi.mocked(recipeApi.update).mockRejectedValueOnce(new ApiError(503, ""));
    await store.transferPending();
    expect(imageApi.upload).not.toHaveBeenCalled();
    expect(idb.data.has("imageUploads:user-a:r1")).toBe(true);

    vi.mocked(recipeApi.update).mockImplementation(async (id, body) =>
      detail(id, (body as RecipeUpdatePayload).revision!),
    );
    await store.transferPending();
    expect(stored()).toEqual([]);
    expect(imageApi.upload).toHaveBeenCalledOnce();
    expect(idb.data.has("imageUploads:user-a:r1")).toBe(false);
  });

  it("Konflikt: Fotos warten; „Meine verwerfen“ verwirft sie mit", async () => {
    await conflictEntry("r1");
    queued();
    const store = storeWith("r1");
    await store.refreshUpdates();

    await store.transferPending();
    expect(imageApi.upload).not.toHaveBeenCalled();

    expect((await store.discardMine("r1")).status).toBe("discarded");
    expect(idb.data.has("imageUploads:user-a:r1")).toBe(false);
    expect(store.recipes[0].recipe_name).toBe("Von anderem Gerät");
    expect(store.listRevisions.r1).toBe("fremd");
  });
});

describe("recipeStore: Entscheidungen im Minimal-Sheet (12.6)", () => {
  it("Konflikt: Liste zeigt die eigene Fassung mit Kennzeichen, Toast-Bericht nennt die Entscheidung", async () => {
    await queueUpdate("user-a", recipe("r1", "Meins"), {
      recipe: recipe("r1"),
      revision: "b0",
    });
    vi.mocked(recipeApi.update).mockRejectedValue(
      new ConflictError({}, detail("r1", "fremd", "Von anderem Gerät")),
    );
    const store = storeWith("r1");
    await store.refreshUpdates();

    await store.transferPending();

    expect(store.recipes[0].recipe_name).toBe("Meins");
    expect(store.localStatus("r1")).toBe("conflict");
    expect(store.updateReport).toMatchObject({ conflicts: 1, decide: ["r1"] });
  });

  it("Meine übernehmen: PUT gegen die Revision des Servers, Eintrag erledigt", async () => {
    await conflictEntry("r1");
    const store = storeWith("r1");
    await store.refreshUpdates();
    vi.mocked(recipeApi.update).mockImplementation(async (id, body) =>
      detail(id, (body as RecipeUpdatePayload).revision!, "Meins"),
    );

    expect((await store.keepMine("r1")).status).toBe("transferred");

    expect(puts()).toHaveLength(1);
    expect(puts()[0].base).toBe("fremd");
    expect(stored()).toEqual([]);
    expect(store.localStatus("r1")).toBeNull();
    expect(store.recipes[0].recipe_name).toBe("Meins");
  });

  it("Meine übernehmen offline: Eintrag ohne Konflikt, Basis = Server", async () => {
    await conflictEntry("r1");
    goOffline();
    const store = storeWith("r1");
    await store.refreshUpdates();

    expect((await store.keepMine("r1")).status).toBe("queued");
    expect(entry("r1")).toMatchObject({ baseRevision: "fremd" });
    expect(entry("r1")!.state).toBeUndefined();
    expect(store.localStatus("r1")).toBe("changed");
  });

  it("Meine als Kopie behalten: neues Rezept mit eigener ID und Titelzusatz, Server unverändert, Fotos an der Kopie, Eintrag weg", async () => {
    await conflictEntry("r1");
    idb.data.set("imageUploads:user-a:r1", {
      sub: "user-a",
      uuid: "r1",
      sources: [{ type: "image/jpeg", data: new ArrayBuffer(3) }],
    });
    localStorage.setItem(
      "draft:user-a:r1",
      JSON.stringify({
        savedAt: "2026-11-26T10:00:00Z",
        sub: "user-a",
        baseRevision: "b0",
        recipe: recipe("r1", "Entwurf"),
      }),
    );
    vi.mocked(recipeApi.create).mockImplementation(async (id, payload) =>
      detail(id, "k1", payload.recipe_name),
    );
    const store = storeWith("r1");
    await store.refreshUpdates();

    const result = await store.keepAsCopy("r1");

    expect(result.status).toBe("copied");
    const copy = result.status === "copied" ? result.recipe : null;
    expect(copy?.recipe_uuid).not.toBe("r1");
    expect(copy?.recipe_name).toBe(`Meins${COPY_SUFFIX}`);
    expect(recipeApi.create).toHaveBeenCalledOnce();
    expect(vi.mocked(recipeApi.create).mock.calls[0][0]).toBe(
      copy?.recipe_uuid,
    );
    // Server unverändert: kein PUT auf das Original
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(store.recipes.map((r) => r.recipe_name)).toEqual([
      "Von anderem Gerät",
      `Meins${COPY_SUFFIX}`,
    ]);
    expect(store.localStatus("r1")).toBeNull();
    expect(stored()).toEqual([]);
    // Fotos und Entwurf an der Kopie
    expect(idb.data.has("imageUploads:user-a:r1")).toBe(false);
    expect(
      idb.data.get(`imageUploads:user-a:${copy?.recipe_uuid}`),
    ).toMatchObject({ uuid: copy?.recipe_uuid });
    expect(localStorage.getItem("draft:user-a:r1")).toBeNull();
    const moved = JSON.parse(
      localStorage.getItem(`draft:user-a:${copy?.recipe_uuid}`)!,
    ) as { recipe: Recipe; baseRevision: string };
    expect(moved.recipe.recipe_name).toBe(`Entwurf${COPY_SUFFIX}`);
    expect(moved.baseRevision).toBe("k1");
  });

  it("Meine als Kopie offline: Kopie vorgemerkt, Eintrag weg", async () => {
    await conflictEntry("r1");
    goOffline();
    const store = storeWith("r1");
    await store.refreshUpdates();

    const result = await store.keepAsCopy("r1");

    expect(result).toMatchObject({
      status: "copied",
      result: { status: "local" },
    });
    const copyId = result.status === "copied" ? result.recipe.recipe_uuid : "";
    expect(store.localStatus(copyId)).toBe("pending");
    expect(stored()).toEqual([]);
  });

  it("Wieder anlegen: dieselbe ID, angelegt, Eintrag weg", async () => {
    await queueUpdate("user-a", recipe("r1", "Meins"), {
      recipe: recipe("r1"),
      revision: "b0",
    });
    idb.data.set("pendingUpdates", [{ ...entry("r1")!, state: "gone" }]);
    vi.mocked(recipeApi.create).mockImplementation(async (id, payload) =>
      detail(id, "n1", payload.recipe_name),
    );
    // Der Server kennt das Rezept nicht mehr: nicht in der Liste
    const store = storeWith();
    await store.refreshUpdates();
    expect(store.recipes.map((r) => r.recipe_name)).toEqual(["Meins"]);
    expect(store.localStatus("r1")).toBe("gone");

    const result = await store.recreateRecipe("r1");

    expect(result).toMatchObject({
      status: "recreated",
      result: { status: "created" },
    });
    expect(vi.mocked(recipeApi.create).mock.calls[0][0]).toBe("r1");
    expect(stored()).toEqual([]);
    expect(store.localStatus("r1")).toBeNull();
    expect(store.listRevisions.r1).toBe("n1");
  });

  it("Wieder anlegen: 409 eines fremden Rezepts → `failed`, Eintrag bleibt", async () => {
    await queueUpdate("user-a", recipe("r1", "Meins"), {
      recipe: recipe("r1"),
      revision: "b0",
    });
    idb.data.set("pendingUpdates", [{ ...entry("r1")!, state: "gone" }]);
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, ""));
    vi.mocked(recipeApi.get).mockResolvedValue(
      detail("r1", "x", "Fremd", { created_by: "user-b" }),
    );
    const store = storeWith();
    await store.refreshUpdates();

    const result = await store.recreateRecipe("r1");

    expect(result.status).toBe("failed");
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(entry("r1")!.state).toBe("gone");
    expect(store.localStatus("r1")).toBe("gone");
  });

  it("Verwerfen bei `gone`: Rezept verschwindet von diesem Gerät", async () => {
    await queueUpdate("user-a", recipe("r1", "Meins"), {
      recipe: recipe("r1"),
      revision: "b0",
    });
    idb.data.set("pendingUpdates", [{ ...entry("r1")!, state: "gone" }]);
    const store = storeWith();
    await store.refreshUpdates();

    expect((await store.discardMine("r1")).status).toBe("discarded");
    expect(store.recipes).toEqual([]);
    expect(stored()).toEqual([]);
  });
});

describe("pendingCreates: verlorene POST-Antwort (12.6, offene Frage aus 12.5)", () => {
  it("fremder `updated_by` im GET → `conflict`-Eintrag statt PUT", async () => {
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, ""));
    vi.mocked(recipeApi.get).mockResolvedValue(
      detail("n1", "g1", "Von Bea", { updated_by: "user-b" }),
    );
    const store = useRecipeStore();

    const result = await store.appendRecipe(recipe("n1", "Meins"));

    expect(result).toMatchObject({ status: "created" });
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(entry("n1")).toMatchObject({
      state: "conflict",
      recipe: { recipe_name: "Meins" },
      baseRevision: "g1",
      serverRevision: "g1",
    });
    expect(store.localStatus("n1")).toBe("conflict");
    expect(store.recipes.map((r) => r.recipe_name)).toEqual(["Meins"]);
  });

  it("eigener `updated_by`: PUT wie bisher", async () => {
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, ""));
    vi.mocked(recipeApi.get).mockResolvedValue(detail("n1", "g1", "Alt"));
    vi.mocked(recipeApi.update).mockResolvedValue(detail("n1", "p1", "Meins"));

    const result = await useRecipeStore().appendRecipe(recipe("n1", "Meins"));

    expect(result).toMatchObject({ status: "created" });
    expect(puts()).toEqual([
      { id: "n1", base: "g1", revision: expect.any(String) },
    ]);
    expect(stored()).toEqual([]);
  });
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

describe("12.6 Nacharbeit 1", () => {
  it("Wieder anlegen: eigenes 409 mit fremdem letzten Stand → Konflikt bleibt, nicht verworfen", async () => {
    await queueUpdate("user-a", recipe("r1", "Meins"), {
      recipe: recipe("r1"),
      revision: "b0",
    });
    idb.data.set("pendingUpdates", [{ ...entry("r1")!, state: "gone" }]);
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, ""));
    vi.mocked(recipeApi.get).mockResolvedValue(
      detail("r1", "g1", "Von Bea", { updated_by: "user-b" }),
    );
    const store = storeWith();
    await store.refreshUpdates();

    const result = await store.recreateRecipe("r1");

    expect(result).toMatchObject({
      status: "recreated",
      result: { status: "created", updateError: expect.any(ConflictError) },
    });
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(entry("r1")).toMatchObject({
      state: "conflict",
      recipe: { recipe_name: "Meins" },
      serverRevision: "g1",
    });
    expect(store.localStatus("r1")).toBe("conflict");
    expect(store.recipes.map((r) => r.recipe_name)).toEqual(["Meins"]);
  });

  it("Bearbeitung während eines laufenden Laufs: Nachlauf überträgt sie (kein Liegenbleiben)", async () => {
    // r2 überträgt gerade (PUT hängt), r1 ist abgelehnt und wird bearbeitet
    await queueUpdate("user-a", recipe("r2", "Zwei"), {
      recipe: recipe("r2"),
      revision: "b0",
    });
    await queueUpdate("user-a", recipe("r1", "Eins"), {
      recipe: recipe("r1"),
      revision: "b0",
    });
    idb.data.set(
      "pendingUpdates",
      stored().map((e) =>
        e.recipe.recipe_uuid === "r1"
          ? { ...e, state: "rejected", status: 403 }
          : e,
      ),
    );
    const slow = deferred<RecipeDetail>();
    vi.mocked(recipeApi.update)
      .mockReturnValueOnce(slow.promise)
      .mockImplementation(async (id, body) =>
        detail(id, (body as RecipeUpdatePayload).revision!),
      );
    const store = storeWith("r1", "r2");
    await store.refreshUpdates();

    const run = store.transferPending();
    await vi.waitFor(() => expect(recipeApi.update).toHaveBeenCalledOnce());
    const saved = await editorSave(store, recipe("r1", "Eins neu"));
    expect(saved).toMatchObject({
      status: "local",
      update: { queued: "edited", sending: true },
    });
    slow.resolve(detail("r2", entry("r2")!.changeId));
    await run;

    await vi.waitFor(() => expect(stored()).toEqual([]));
    expect(puts().map((p) => p.id)).toEqual(["r2", "r1"]);
  });

  it("Meine übernehmen: Ausgang je Lage (übertragen, erneut Konflikt, anderer Tab, offline)", async () => {
    const locks = installLocks();
    const store = storeWith("r1");

    // Anderer Tab hält den Lock: „wird gleich übertragen“
    await conflictEntry("r1");
    await store.refreshUpdates();
    const release = locks.holdElsewhere(TRANSFER_LOCK);
    expect((await store.keepMine("r1")).status).toBe("deferred");
    release();
    expect(recipeApi.update).not.toHaveBeenCalled();

    // Erneut fremder Stand: Konflikt (meldet der Toast der Übertragung)
    await conflictEntry("r1");
    await store.refreshUpdates();
    vi.mocked(recipeApi.update).mockRejectedValueOnce(
      new ConflictError({}, detail("r1", "noch-fremder")),
    );
    expect((await store.keepMine("r1")).status).toBe("conflict");

    // Offline: „sobald eine Verbindung besteht“
    await conflictEntry("r1");
    await store.refreshUpdates();
    goOffline();
    expect((await store.keepMine("r1")).status).toBe("queued");
  });

  it("Meine verwerfen ohne bekannte Basis: lädt vom Server; offline bleibt der Eintrag", async () => {
    goOffline();
    const store = useRecipeStore();
    store.recipes = [recipe("r1", "r1 Server")];
    store.settings = { role: "editor" };
    // Kein Detail-Cache, keine Basis aus dem Editor
    const saved = await store.setRecipe(recipe("r1", "Offline"), {
      baseRevision: "b0",
      revision: "c1",
    });
    expect(saved.status).toBe("local");
    expect(entry("r1")!.baseUnknown).toBe(true);

    // Offline: nicht verwerfbar, die eigene Fassung gilt nie als Serverstand
    const offline = await store.discardMine("r1");
    expect(offline.status).toBe("failed");
    expect(entry("r1")).toBeDefined();
    expect(store.recipes[0].recipe_name).toBe("Offline");

    goOnline();
    vi.mocked(recipeApi.get).mockResolvedValue(
      detail("r1", "b5", "Vom Server"),
    );
    expect((await store.discardMine("r1")).status).toBe("discarded");
    expect(store.recipes[0].recipe_name).toBe("Vom Server");
    expect(store.listRevisions.r1).toBe("b5");
    expect(stored()).toEqual([]);
  });

  it("Meine als Kopie: Fotos nicht lesbar → Konflikt bleibt, Fotos bleiben beim Original", async () => {
    await conflictEntry("r1");
    idb.data.set("imageUploads:user-a:r1", { sub: "user-a", uuid: "r1" });
    vi.mocked(recipeApi.create).mockImplementation(async (id, payload) =>
      detail(id, "k1", payload.recipe_name),
    );
    const { get } = await import("idb-keyval");
    vi.mocked(get).mockImplementation(async (k) => {
      if (k === "imageUploads:user-a:r1") throw new Error("IDB gesperrt");
      return structuredClone(idb.data.get(k as string));
    });
    const store = storeWith("r1");
    await store.refreshUpdates();

    const result = await store.keepAsCopy("r1");

    expect(result).toMatchObject({ status: "copied", incomplete: true });
    expect(entry("r1")!.state).toBe("conflict");
    expect(store.localStatus("r1")).toBe("conflict");
    expect(idb.data.has("imageUploads:user-a:r1")).toBe(true);
  });

  it("Aufräumen: Eintrag zu einem auf dem Server gelöschten Rezept wird `gone`", async () => {
    // r9 hat eine offene Änderung, steht aber nicht mehr in der API-Liste
    await queueUpdate("user-a", recipe("r9", "Weg"), {
      recipe: recipe("r9"),
      revision: "b0",
    });
    vi.mocked(recipeApi.listAll).mockResolvedValue([listItem("r1", "b0")]);
    vi.mocked(recipeApi.update).mockRejectedValue(new ApiError(503, ""));
    vi.mocked(recipeApi.get).mockRejectedValue(new ApiError(404, ""));
    const store = useRecipeStore();
    await store.loadAllOnce();
    // Überlagert: r9 bleibt sichtbar (Kennzeichen „Geändert“)
    expect(store.recipes.map((r) => r.recipe_uuid).sort()).toEqual([
      "r1",
      "r9",
    ]);

    const ctx = vi.mocked(scheduleIdbCleanup).mock
      .calls[0][0] as CleanupContext;
    expect([...ctx.recipeIds()]).toEqual(["r1"]);
    const { cleanupIdb } =
      await vi.importActual<typeof import("@/store/idbCleanup")>(
        "@/store/idbCleanup",
      );
    await cleanupIdb(ctx, { base: false });
    expect(entry("r9")!.state).toBe("gone");
  });
});
