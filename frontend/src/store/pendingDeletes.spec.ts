import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

// IndexedDB als Speicher, der einen „Neustart“ übersteht: `pendingDeletes`
// über idb-keyval, die Vormerkung der Anlagen über offlineCache
const idb = vi.hoisted(() => ({
  keyval: new Map<string, unknown>(),
  pending: undefined as unknown,
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => structuredClone(idb.keyval.get(key))),
  set: vi.fn(async (key: string, value: unknown) => {
    idb.keyval.set(key, structuredClone(value));
  }),
  // Wie IndexedDB: eine Transaktion liest und schreibt in einem Zug
  update: vi.fn(async (key: string, fn: (old: unknown) => unknown) => {
    idb.keyval.set(
      key,
      structuredClone(fn(structuredClone(idb.keyval.get(key)))),
    );
  }),
}));
vi.mock("@/js/offlineCache", () => ({
  readFavorites: vi.fn(),
  readRecipeDetail: vi.fn(),
  readRecipeDetailEntry: vi.fn(),
  readRecipes: vi.fn(),
  readSettings: vi.fn(),
  writeFavorites: vi.fn(),
  writeRecipeDetail: vi.fn(),
  writeRecipes: vi.fn(async () => undefined),
  writeSettings: vi.fn(),
  readPendingCreates: vi.fn(async () => structuredClone(idb.pending ?? [])),
  updatePendingCreates: vi.fn(
    async (
      change: (entries: unknown[]) => { next?: unknown; result: unknown },
    ) => {
      const { next, result } = change(
        structuredClone((idb.pending ?? []) as unknown[]),
      );
      if (next) idb.pending = structuredClone(next);
      return result;
    },
  ),
}));
vi.mock("@/api/recipes", () => ({
  recipeApi: {
    create: vi.fn(),
    listAll: vi.fn(async () => []),
    get: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(async () => undefined),
  },
}));
vi.mock("@/auth/session", () => ({
  ensureAuth: vi.fn(async () => "valid"),
  isAuthenticated: vi.fn(async () => true),
  loginFollows: vi.fn(() => false),
  currentUserSub: vi.fn(async () => "user-a"),
}));

import { ApiError } from "@/api/client";
import {
  recipeApi,
  type RecipeDetail,
  type RecipeListItem,
} from "@/api/recipes";
import { currentUserSub, ensureAuth, isAuthenticated } from "@/auth/session";
import { readRecipes, type PendingCreate } from "@/js/offlineCache";
import { useRecipeStore } from "@/store/recipeStore";
import { resetScheduledDeletes } from "@/store/scheduledDeletes";
import {
  resetPendingDeletes,
  UNDO_MS,
  type PendingDelete,
} from "@/store/pendingDeletes";
import type { Recipe } from "@/types/recipe";

const NOW = new Date("2026-11-23T12:00:00Z").getTime();

const listItem = (id: string): RecipeListItem =>
  ({
    id,
    recipe_name: id,
    tags: [],
    updated_at: "2026-11-16T12:00:00Z",
  }) as unknown as RecipeListItem;
const row = (id: string) => ({ recipe_uuid: id, recipe_name: id }) as Recipe;
const localRecipe = () =>
  ({
    recipe_uuid: "lokal-1",
    recipe_name: "Apfelkuchen",
    ingredients: [],
    steps: [],
    sections: [],
  }) as unknown as Recipe;
const detail = (id: string, created_by: string): RecipeDetail =>
  ({
    id,
    recipe_name: id,
    data: {},
    created_by,
    tags: [],
    first_image_id: null,
    updated_at: "2026-11-16T12:00:00Z",
  }) as unknown as RecipeDetail;

const ids = (store: ReturnType<typeof useRecipeStore>) =>
  store.recipes.map((r) => r.recipe_uuid);
const scheduled = () =>
  (idb.keyval.get("pendingDeletes") ?? []) as PendingDelete[];
const pendingCreates = () => (idb.pending ?? []) as PendingCreate[];

function session(state: "valid" | "offline") {
  vi.mocked(ensureAuth).mockResolvedValue(state);
  vi.mocked(isAuthenticated).mockResolvedValue(state === "valid");
}

/** Store mit Liste; `commit` wartet auf das Senden nach Ablauf. */
function storeWith(recipes: Recipe[]) {
  const store = useRecipeStore();
  store.recipes = recipes;
  const commit = vi.spyOn(store, "commitDelete");
  return { store, commit };
}

/** Frist ablaufen lassen und auf das ausgelöste Senden warten. */
async function expire(commit: ReturnType<typeof storeWith>["commit"]) {
  await vi.advanceTimersByTimeAsync(UNDO_MS);
  expect(commit).toHaveBeenCalled();
  await commit.mock.results.at(-1)!.value;
}

/** Tab bzw. App neu: Speicherzustand weg, IndexedDB bleibt. */
function restart() {
  resetScheduledDeletes();
  resetPendingDeletes();
  setActivePinia(createPinia());
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(NOW);
  idb.keyval.clear();
  idb.pending = undefined;
  restart();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  resetScheduledDeletes();
  vi.useRealTimers();
});

describe("Löschen mit Rückgängig (U.18)", () => {
  it("Löschen, dann Rückgängig: kein DELETE, Rezept an seiner Stelle zurück", async () => {
    const { store, commit } = storeWith([row("a"), row("b"), row("c")]);

    expect(await store.scheduleDelete("b")).toEqual({
      status: "scheduled",
      dueAt: NOW + UNDO_MS,
    });
    expect(ids(store)).toEqual(["a", "c"]);
    expect(scheduled()).toEqual([
      { uuid: "b", sub: "user-a", dueAt: NOW + UNDO_MS },
    ]);

    expect(await store.undoDelete("b")).toBe("undone");
    expect(ids(store)).toEqual(["a", "b", "c"]);
    expect(scheduled()).toEqual([]);

    await vi.advanceTimersByTimeAsync(UNDO_MS * 2);
    expect(commit).not.toHaveBeenCalled();
    expect(recipeApi.delete).not.toHaveBeenCalled();
  });

  it("Löschen, dann Ablauf: genau ein DELETE, Vormerkung weg", async () => {
    const { store, commit } = storeWith([row("a"), row("b")]);

    await store.scheduleDelete("b");
    await vi.advanceTimersByTimeAsync(UNDO_MS - 1);
    expect(recipeApi.delete).not.toHaveBeenCalled();
    await expire(commit);

    expect(recipeApi.delete).toHaveBeenCalledOnce();
    expect(recipeApi.delete).toHaveBeenCalledWith("b");
    expect(ids(store)).toEqual(["a"]);
    expect(scheduled()).toEqual([]);
    // Rückgängig nach Ablauf bewirkt nichts
    expect(await store.undoDelete("b")).toBe("too-late");
    expect(ids(store)).toEqual(["a"]);
  });

  it("App in der Frist geschlossen: ausgeblendet, DELETE beim nächsten Laden nach Ablauf", async () => {
    const { store } = storeWith([row("a"), row("b")]);
    await store.scheduleDelete("b");
    restart();

    // Neustart noch in der Frist (anderer Tab): ausblenden, nicht senden
    vi.mocked(recipeApi.listAll).mockResolvedValue([
      listItem("a"),
      listItem("b"),
    ]);
    const second = useRecipeStore();
    await second.loadRecipesFromApi();
    await second.transferPending();
    expect(ids(second)).toEqual(["a"]);
    expect(recipeApi.delete).not.toHaveBeenCalled();

    // Neustart nach Ablauf: genau ein DELETE, vor den Anlagen
    restart();
    vi.setSystemTime(NOW + UNDO_MS);
    const third = useRecipeStore();
    await third.loadRecipesFromApi();
    expect(ids(third)).toEqual(["a"]);
    await third.transferPending();
    expect(recipeApi.delete).toHaveBeenCalledOnce();
    expect(recipeApi.delete).toHaveBeenCalledWith("b");
    expect(scheduled()).toEqual([]);
  });

  it("offline: bleibt ausgeblendet, DELETE beim nächsten Laden mit Netz", async () => {
    session("offline");
    const { store, commit } = storeWith([row("a"), row("b")]);

    await store.scheduleDelete("b");
    await expire(commit);
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(scheduled()).toHaveLength(1);
    expect(store.deleteRejected).toBeNull();

    // Neues Laden aus dem Cache (der noch die alte Liste hat): ausgeblendet
    vi.mocked(readRecipes).mockResolvedValue([row("a"), row("b")]);
    expect(await store.loadRecipes(false)).toBe("cache");
    expect(ids(store)).toEqual(["a"]);

    // Wieder online
    session("valid");
    vi.mocked(recipeApi.listAll).mockResolvedValue([
      listItem("a"),
      listItem("b"),
    ]);
    await store.loadRecipesFromApi();
    expect(ids(store)).toEqual(["a"]);
    await store.transferPending();
    expect(recipeApi.delete).toHaveBeenCalledOnce();
    expect(scheduled()).toEqual([]);
    expect(ids(store)).toEqual(["a"]);
  });

  it("offline ohne IndexedDB: der Tab wiederholt beim nächsten Laden", async () => {
    session("offline");
    vi.mocked(currentUserSub).mockRejectedValue(new Error("kein Speicher"));
    const { store, commit } = storeWith([row("a"), row("b")]);

    await store.scheduleDelete("b");
    await expire(commit);
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(scheduled()).toEqual([]);

    session("valid");
    await store.transferPending();
    expect(recipeApi.delete).toHaveBeenCalledOnce();
  });

  it("Server 404 gilt als gelöscht", async () => {
    vi.mocked(recipeApi.delete).mockRejectedValue(new ApiError(404, "weg"));
    const { store, commit } = storeWith([row("a"), row("b")]);

    await store.scheduleDelete("b");
    await expire(commit);

    expect(ids(store)).toEqual(["a"]);
    expect(scheduled()).toEqual([]);
    expect(store.deleteRejected).toBeNull();
  });

  it("Server 403: aufgegeben, Meldung, Rezept wieder an seiner Stelle", async () => {
    const error = new ApiError(403, "nein");
    vi.mocked(recipeApi.delete).mockRejectedValue(error);
    const { store, commit } = storeWith([row("a"), row("b"), row("c")]);

    await store.scheduleDelete("b");
    await expire(commit);

    expect(ids(store)).toEqual(["a", "b", "c"]);
    expect(scheduled()).toEqual([]);
    expect(store.deleteRejected).toEqual({ recipe_name: "b", error });
    // Kein zweiter Versuch
    await store.transferPending();
    expect(recipeApi.delete).toHaveBeenCalledOnce();
  });

  it("Server 503: bleibt vorgemerkt und ausgeblendet, nächste Übertragung sendet erneut", async () => {
    vi.mocked(recipeApi.delete).mockRejectedValueOnce(new ApiError(503, ""));
    const { store, commit } = storeWith([row("a"), row("b")]);

    await store.scheduleDelete("b");
    await expire(commit);
    expect(ids(store)).toEqual(["a"]);
    expect(scheduled()).toHaveLength(1);

    await store.transferPending();
    expect(recipeApi.delete).toHaveBeenCalledTimes(2);
    expect(scheduled()).toEqual([]);
  });

  it("Listenabruf während der Frist holt es nicht zurück; Rückgängig zeigt es wieder", async () => {
    const { store } = storeWith([row("a"), row("b")]);
    vi.mocked(recipeApi.listAll).mockResolvedValue([
      listItem("a"),
      listItem("b"),
      listItem("c"),
    ]);

    await store.scheduleDelete("b");
    await store.loadRecipesFromApi();
    expect(ids(store)).toEqual(["a", "c"]);

    await store.undoDelete("b");
    expect(ids(store)).toEqual(["a", "b", "c"]);
    expect(recipeApi.delete).not.toHaveBeenCalled();
  });

  it("Listenabruf, der vor dem Löschen begann, holt es nicht zurück", async () => {
    const { store } = storeWith([row("a"), row("b")]);
    let answer!: (items: RecipeListItem[]) => void;
    vi.mocked(recipeApi.listAll).mockReturnValue(
      new Promise((resolve) => (answer = resolve)),
    );

    const loading = store.loadRecipesFromApi();
    await store.scheduleDelete("b");
    answer([listItem("a"), listItem("b")]);
    await loading;

    expect(ids(store)).toEqual(["a"]);
  });
});

describe("Löschen mit Rückgängig: vorgemerkte Rezepte", () => {
  beforeEach(() => {
    idb.pending = [{ recipe: localRecipe(), sub: "user-a" }];
  });

  function pendingStore() {
    const result = storeWith([row("a"), localRecipe()]);
    result.store.pendingIds = ["lokal-1"];
    return result;
  }

  it("Löschen und Rückgängig: Vormerkung unverändert, kein GET, kein DELETE", async () => {
    const { store } = pendingStore();

    await store.scheduleDelete("lokal-1");
    expect(ids(store)).toEqual(["a"]);
    // In der Frist wird es nicht übertragen
    await store.transferPending();
    expect(recipeApi.create).not.toHaveBeenCalled();

    await store.undoDelete("lokal-1");
    expect(ids(store)).toEqual(["a", "lokal-1"]);
    expect(pendingCreates()).toEqual([
      { recipe: localRecipe(), sub: "user-a" },
    ]);
    expect(recipeApi.get).not.toHaveBeenCalled();
    expect(recipeApi.delete).not.toHaveBeenCalled();
  });

  it("nach Ablauf wie bisher: Ersteller-Abgleich, eigenes Rezept → DELETE", async () => {
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1", "USER-A"));
    const { store, commit } = pendingStore();

    await store.scheduleDelete("lokal-1");
    await expire(commit);

    expect(recipeApi.get).toHaveBeenCalledWith("lokal-1");
    expect(recipeApi.delete).toHaveBeenCalledWith("lokal-1");
    expect(pendingCreates()).toEqual([]);
    expect(scheduled()).toEqual([]);
  });

  it("Ersteller-Abgleich bleibt: fremdes Rezept → kein DELETE", async () => {
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1", "user-b"));
    const { store, commit } = pendingStore();

    await store.scheduleDelete("lokal-1");
    await expire(commit);

    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(pendingCreates()).toEqual([]);
    expect(scheduled()).toEqual([]);
  });

  it("nie übertragen, offline gelöscht: Vormerkung trägt die Löschung weiter", async () => {
    session("offline");
    const { store, commit } = pendingStore();

    await store.scheduleDelete("lokal-1");
    await expire(commit);

    expect(pendingCreates()[0].deleted).toBe(true);
    expect(scheduled()).toEqual([]);
    expect(ids(store)).toEqual(["a"]);
  });
});

describe("Löschen mit Rückgängig: Nutzerwechsel", () => {
  it("fällige Löschung eines anderen Nutzers bleibt unberührt und blendet nichts aus", async () => {
    const foreign = { uuid: "b", sub: "user-b", dueAt: NOW - 1 };
    idb.keyval.set("pendingDeletes", [foreign]);
    vi.mocked(recipeApi.listAll).mockResolvedValue([
      listItem("a"),
      listItem("b"),
    ]);
    const { store } = storeWith([]);

    await store.loadRecipesFromApi();
    await store.transferPending();

    expect(ids(store)).toEqual(["a", "b"]);
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(scheduled()).toEqual([foreign]);

    // Eigene Löschung daneben: nur sie wird ergänzt und wieder entfernt
    await store.scheduleDelete("a");
    expect(scheduled()).toEqual([
      foreign,
      { uuid: "a", sub: "user-a", dueAt: NOW + UNDO_MS },
    ]);
    await store.undoDelete("a");
    expect(scheduled()).toEqual([foreign]);
  });
});

describe("Löschen mit Rückgängig: Frist (Nacharbeit 1)", () => {
  it("Rückgängig nach Fristablauf, Timer gedrosselt: zu spät, nichts zurück, DELETE geht raus", async () => {
    const { store, commit } = storeWith([row("a"), row("b")]);
    await store.scheduleDelete("b");

    // Uhr über die Frist, der Timer hat (Hintergrund) noch nicht gefeuert
    vi.setSystemTime(NOW + UNDO_MS);
    expect(await store.undoDelete("b")).toBe("too-late");
    expect(ids(store)).toEqual(["a"]);
    expect(scheduled()).toHaveLength(1);

    await expire(commit);
    expect(recipeApi.delete).toHaveBeenCalledOnce();
    expect(ids(store)).toEqual(["a"]);
  });

  it("zwei Tabs: B sendet nach Ablauf, Rückgängig in A danach ist zu spät", async () => {
    const { store: tabA } = storeWith([row("a"), row("b")]);
    await tabA.scheduleDelete("b");

    // Tab B: eigene Modulinstanzen (Timer und Merker von A unbekannt), nur
    // die IndexedDB ist geteilt; A's Timer hat noch nicht gefeuert
    vi.setSystemTime(NOW + UNDO_MS);
    vi.resetModules();
    const piniaB = await import("pinia");
    piniaB.setActivePinia(piniaB.createPinia());
    const { useRecipeStore: useStoreB } = await import("@/store/recipeStore");
    const { recipeApi: apiB } = await import("@/api/recipes");
    await useStoreB().transferPending();
    expect(apiB.delete).toHaveBeenCalledOnce();
    expect(scheduled()).toEqual([]);

    expect(await tabA.undoDelete("b")).toBe("too-late");
    expect(ids(tabA)).toEqual(["a"]);
  });

  it("W.55: zwei Tabs schreiben gleichzeitig: keine Löschung geht verloren", async () => {
    // Zwei Modulinstanzen (je Tab), gemeinsam ist nur die IndexedDB
    const tabA = await import("@/store/pendingDeletes");
    vi.resetModules();
    const tabB = await import("@/store/pendingDeletes");
    expect(tabB).not.toBe(tabA);
    const dueAt = NOW + UNDO_MS;
    const uuids = () => scheduled().map((e) => e.uuid);

    await Promise.all([
      tabA.scheduleDeletion("a", dueAt),
      tabB.scheduleDeletion("b", dueAt),
      tabA.scheduleDeletion("c", dueAt),
      tabB.scheduleDeletion("d", dueAt),
    ]);
    expect(uuids().sort()).toEqual(["a", "b", "c", "d"]);

    await Promise.all([
      tabA.cancelDeletion("a"),
      tabB.clearDeletion("b"),
      tabB.scheduleDeletion("e", dueAt),
    ]);
    expect(uuids().sort()).toEqual(["c", "d", "e"]);
  });

  it("Rückgängig, Vormerkung nicht entfernbar: failed, sofort gelöscht, nichts zurück", async () => {
    const { store, commit } = storeWith([row("a"), row("b")]);
    await store.scheduleDelete("b");
    vi.mocked(currentUserSub).mockRejectedValueOnce(new Error("idb"));

    expect(await store.undoDelete("b")).toBe("failed");
    await commit.mock.results.at(-1)!.value;
    expect(recipeApi.delete).toHaveBeenCalledOnce();
    expect(ids(store)).toEqual(["a"]);
  });
});
