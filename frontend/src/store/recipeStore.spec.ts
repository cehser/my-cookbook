import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

// IndexedDB der Vormerkung als Speicher, der einen „Neustart“ übersteht
const idb = vi.hoisted(() => ({ pending: undefined as unknown }));

vi.mock("idb-keyval", () => ({
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@/js/offlineCache", () => {
  const readPendingCreates = vi.fn(async () =>
    structuredClone(idb.pending ?? []),
  );
  return {
    readFavorites: vi.fn(),
    readRecipeDetail: vi.fn(),
    readRecipeDetailEntry: vi.fn(),
    readRecipes: vi.fn(),
    readSettings: vi.fn(),
    writeFavorites: vi.fn(),
    writeRecipeDetail: vi.fn(),
    writeRecipes: vi.fn(),
    writeSettings: vi.fn(),
    readPendingCreates,
    // Wie IndexedDB: Eine readwrite-Transaktion beginnt erst, wenn früher
    // begonnene Lesungen fertig sind, und liest, ändert, schreibt in einem Zug
    updatePendingCreates: vi.fn(
      async (
        change: (entries: unknown[]) => { next?: unknown; result: unknown },
      ) => {
        await Promise.allSettled(
          readPendingCreates.mock.results.map((r) => r.value),
        );
        const { next, result } = change(
          structuredClone((idb.pending ?? []) as unknown[]),
        );
        if (next) idb.pending = structuredClone(next);
        return result;
      },
    ),
  };
});
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: { get: vi.fn(), put: vi.fn() },
}));
vi.mock("@/api/recipes", () => ({
  recipeApi: {
    create: vi.fn(),
    listAll: vi.fn(),
    get: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    adoptImage: vi.fn(),
    estimateNutrition: vi.fn(),
  },
}));
vi.mock("@/api/favorites", () => ({
  favoritesApi: { list: vi.fn(async () => []) },
}));
vi.mock("@/api/images", () => ({
  imageApi: { list: vi.fn(), upload: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/store/idbCleanup", () => ({
  scheduleIdbCleanup: vi.fn(() => null),
}));
vi.mock("@/auth/session", () => ({
  ensureAuth: vi.fn(),
  isAuthenticated: vi.fn(),
  loginFollows: vi.fn(() => false),
  currentUserSub: vi.fn(async () => "user-a"),
}));

import { del } from "idb-keyval";
import { api, ApiError, ConflictError, OfflineError } from "@/api/client";
import { ExistingRecipeError, LocalReadError } from "@/store/pendingCreates";
import { IncompleteRecipeError, listItemToRecipe } from "@/js/recipeMapping";
import {
  recipeApi,
  type RecipeDetail,
  type RecipeListItem,
  type RecipeUpdatePayload,
} from "@/api/recipes";
import {
  readFavorites,
  readRecipeDetailEntry,
  readRecipes,
  readPendingCreates,
  readSettings,
  updatePendingCreates,
  writeRecipeDetail,
  writeRecipes,
  writeSettings,
} from "@/js/offlineCache";
import {
  currentUserSub,
  ensureAuth,
  isAuthenticated,
  loginFollows,
} from "@/auth/session";
import type { PendingCreate } from "@/js/offlineCache";
import { useRecipeStore } from "@/store/recipeStore";
import { scheduleIdbCleanup } from "@/store/idbCleanup";
import { appendFailedMessage } from "@/js/appendFeedback";
import type { Settings } from "@/types/settings";
import type { Recipe } from "@/types/recipe";

// Jeder Test beginnt ohne Altlasten, auch in zufälliger Reihenfolge
// (`vitest run --sequence.shuffle`): `resetAllMocks` setzt Implementierungen
// aus Tests zurück (auf die der Mock-Fabriken oben), `clearAllMocks` in den
// Blöcken nur die Aufrufe.
beforeEach(() => {
  vi.resetAllMocks();
  setActivePinia(createPinia());
  idb.pending = undefined;
  localStorage.clear();
});

describe("recipeStore: Rolle und Bearbeitungsrecht", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
  });

  it("canEdit vor dem ersten Laden: nein (sicherer Vorgabewert)", () => {
    expect(useRecipeStore().canEdit).toBe(false);
  });

  it("canEdit folgt allein der Rolle", () => {
    const store = useRecipeStore();
    const cases: [string, boolean][] = [
      ["admin", true],
      ["editor", true],
      ["readonly", false],
      ["pending", false],
    ];
    for (const [role, expected] of cases) {
      store.settings = { role };
      expect(store.canEdit).toBe(expected);
    }
  });

  it("übernimmt aus /me/settings nur die Rolle, Altfelder nicht", async () => {
    vi.mocked(api.get).mockResolvedValue({
      read_only: false,
      expert_mode: true,
      role: "readonly",
    });
    const store = useRecipeStore();
    await store.loadSettings(true);

    const expected: Settings = { role: "readonly" };
    expect(store.settings).toEqual(expected);
    expect(writeSettings).toHaveBeenCalledWith(expected);
    expect(store.canEdit).toBe(false);
  });

  it("offline: Rolle aus dem Cache", async () => {
    vi.mocked(readSettings).mockResolvedValue({ role: "editor" });
    const store = useRecipeStore();
    expect(await store.loadSettings(false)).toBe("cache");
    expect(store.canEdit).toBe(true);
    expect(store.roleKnown).toBe(true);
  });

  it("roleKnown erst mit Rolle aus Server oder Cache", async () => {
    const store = useRecipeStore();
    expect(store.roleKnown).toBe(false); // Vorgabewert readonly ist keine Rolle

    vi.mocked(readSettings).mockResolvedValue(undefined);
    expect(await store.loadSettings(false)).toBe("none");
    expect(store.roleKnown).toBe(false);

    vi.mocked(api.get).mockResolvedValue({ role: "pending" });
    await store.loadSettings(true);
    expect(store.roleKnown).toBe(true);

    // 4xx: nur der Vorgabewert, die Rolle ist wieder unbekannt
    vi.mocked(api.get).mockRejectedValue(new ApiError(403, "nein"));
    await store.loadSettings(true);
    expect(store.settings.role).toBe("readonly");
    expect(store.roleKnown).toBe(false);
  });

  it("roleKnown beim Start aus dem Cache (Hydration), nicht aus Rezepten allein", async () => {
    // Nur Rezepte im Cache: Datenquelle cache, die Rolle bleibt unbekannt
    vi.mocked(readRecipes).mockResolvedValue([]);
    const onlyRecipes = useRecipeStore();
    await onlyRecipes.showCachedData();
    expect(onlyRecipes.dataSource).toBe("cache");
    expect(onlyRecipes.roleKnown).toBe(false);

    setActivePinia(createPinia());
    vi.mocked(readSettings).mockResolvedValue({ role: "editor" });
    const store = useRecipeStore();
    await store.showCachedData();
    expect(store.dataSource).toBe("cache");
    expect(store.settings.role).toBe("editor");
    expect(store.roleKnown).toBe(true);
  });
});

describe("recipeStore.showCachedData: nur ohne verbindliche Daten (W.82)", () => {
  const cached = { name: "aus dem Cache" } as const;
  const loaded = { name: "geladen" } as const;
  const row = (name: string) =>
    ({
      recipe_uuid: name,
      recipe_name: name,
      ingredients: [],
      steps: [],
    }) as unknown as Recipe;

  it.each(["api", "cache"] as const)(
    "Lesungen enden erst nach dem Laden (%s): nichts übernommen",
    async (source) => {
      const recipes = deferred<Recipe[]>();
      vi.mocked(readRecipes).mockReturnValue(recipes.promise);
      vi.mocked(readSettings).mockResolvedValue({ role: "admin" });
      vi.mocked(readFavorites).mockResolvedValue([cached.name]);
      const store = useRecipeStore();
      const preview = store.showCachedData();

      // Inzwischen verbindlich geladen (API bzw. Cache-Pfad von `loadAll`)
      store.recipes = [row(loaded.name)];
      store.listRevisions = { [loaded.name]: "rev-1" };
      store.settings = { role: "editor" };
      store.roleKnown = true;
      store.favorites = [loaded.name];
      store.dataSource = source;
      recipes.resolve([row(cached.name)]);
      await preview;

      expect(store.recipes.map((r) => r.recipe_name)).toEqual([loaded.name]);
      expect(store.listRevisions).toEqual({ [loaded.name]: "rev-1" });
      expect(store.settings.role).toBe("editor");
      expect(store.favorites).toEqual([loaded.name]);
      expect(store.dataSource).toBe(source);
    },
  );

  it("Gegenstück `none`: übernommen", async () => {
    vi.mocked(readRecipes).mockResolvedValue([row(cached.name)]);
    vi.mocked(readSettings).mockResolvedValue({ role: "admin" });
    vi.mocked(readFavorites).mockResolvedValue([cached.name]);
    const store = useRecipeStore();
    await store.showCachedData();
    expect(store.recipes.map((r) => r.recipe_name)).toEqual([cached.name]);
    expect(store.settings.role).toBe("admin");
    expect(store.favorites).toEqual([cached.name]);
    expect(store.dataSource).toBe("cache");
  });
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

const detail = (
  id: string,
  recipe_name = "Apfelkuchen",
  created_by = "USER-A", // Groß-/Kleinschreibung zählt nicht
  data: Record<string, unknown> = {},
): RecipeDetail =>
  ({
    id,
    recipe_name,
    data,
    created_by,
    tags: [],
    first_image_id: null,
    updated_at: "2026-11-16T12:00:00Z",
    revision: `rev-${id}`,
  }) as unknown as RecipeDetail;
/**
 * Server-Detail, wie das Backend es nach `normalize_recipe_data` liefert:
 * alle Felder gesetzt (`null`, `[]`, `{}`), Einträge ergänzt, Tags sortiert.
 * Nutzdaten weichen deshalb immer vom gesendeten Stand ab (7.1, Nacharbeit 2).
 */
const normalizedDetail = (
  id: string,
  { edited = false, createdBy = "USER-A" } = {},
): RecipeDetail =>
  ({
    id,
    recipe_name: "Apfelkuchen",
    data: {
      subtitle: null,
      author: null,
      source_url: null,
      source_book: null,
      prep_time: null,
      cook_time: null,
      bake_time: null,
      total_time: null,
      notes: null,
      yields: null,
      imageurl: null,
      recalc_exp: null,
      difficulty: null,
      sections: [{ section: "" }],
      ingredients: [],
      steps: [{ step: "", section: "", notes: [], haccp: {} }],
    },
    tags: ["Kuchen", "backen"],
    first_image_id: null,
    created_by: createdBy,
    updated_by: createdBy,
    created_at: "2026-11-24T00:00:00.123456Z",
    updated_at: edited
      ? "2026-11-24T01:00:00.000000Z"
      : "2026-11-24T00:00:00.123456Z",
    revision: `rev-${id}`,
  }) as unknown as RecipeDetail;
const listItem = (id: string, revision = `rev-${id}`): RecipeListItem =>
  ({
    id,
    recipe_name: id,
    tags: [],
    updated_at: "2026-11-16T12:00:00Z",
    revision,
  }) as unknown as RecipeListItem;
const newRecipe = () =>
  ({
    recipe_uuid: "lokal-1",
    recipe_name: "Apfelkuchen",
    ingredients: [],
    steps: [],
    sections: [],
  }) as unknown as Recipe;
const ids = (store: ReturnType<typeof useRecipeStore>) =>
  store.recipes.map((r) => r.recipe_uuid);
const pending = () =>
  ((idb.pending ?? []) as PendingCreate[]).map((e) => ({
    uuid: e.recipe.recipe_uuid,
    name: e.recipe.recipe_name,
    rejected: e.rejected,
  }));
/** Gültige Sitzung (`valid`) bzw. ohne Verbindung (`offline`). */
function session(state: "valid" | "offline" | "rejected") {
  vi.mocked(ensureAuth).mockResolvedValue(state);
  vi.mocked(isAuthenticated).mockResolvedValue(state === "valid");
  vi.mocked(loginFollows).mockReturnValue(state === "rejected");
}

describe("recipeStore.appendRecipe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    idb.pending = undefined;
    session("valid");
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("angelegt: Ergebnis created, Rezept genau einmal in der Liste, ohne Neuladen", async () => {
    vi.mocked(recipeApi.create).mockResolvedValue(detail("lokal-1"));
    vi.mocked(recipeApi.listAll).mockRejectedValue(new Error("Timeout"));
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe());

    expect(result).toEqual({ status: "created", detail: detail("lokal-1") });
    // Die UUID des Clients ist die Backend-ID
    expect(recipeApi.create).toHaveBeenCalledWith(
      "lokal-1",
      expect.objectContaining({ recipe_name: "Apfelkuchen" }),
    );
    expect(ids(store)).toEqual(["lokal-1"]);
    expect(recipeApi.listAll).not.toHaveBeenCalled();
    expect(pending()).toEqual([]);
  });

  it("409, eigenes Rezept, gleicher Stand: Wiederholung, created ohne PUT", async () => {
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, "da"));
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe());

    expect(recipeApi.get).toHaveBeenCalledWith("lokal-1");
    expect(result).toEqual({ status: "created", detail: detail("lokal-1") });
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(ids(store)).toEqual(["lokal-1"]);
  });

  it("409 mit fremdem Rezept: failed, nichts übernommen", async () => {
    const conflict = new ApiError(409, "da");
    vi.mocked(recipeApi.create).mockRejectedValue(conflict);
    vi.mocked(recipeApi.get).mockResolvedValue(
      detail("lokal-1", "Apfelkuchen", "user-b"),
    );
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe());

    expect(result).toEqual({ status: "failed", error: conflict });
    expect(store.recipes).toEqual([]);
    expect(pending()).toEqual([]);
  });

  it("7.1 onlyNew: verlorene Antwort, Server normalisiert: Wiederholung, PUT des gesendeten Stands", async () => {
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, "da"));
    vi.mocked(recipeApi.get).mockResolvedValue(normalizedDetail("lokal-1"));
    vi.mocked(recipeApi.update).mockResolvedValue(normalizedDetail("lokal-1"));
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe(), { onlyNew: true });

    expect(result.status).toBe("created");
    expect(recipeApi.update).toHaveBeenCalledOnce();
    expect(recipeApi.update).toHaveBeenCalledWith(
      "lokal-1",
      expect.objectContaining({
        recipe_name: "Apfelkuchen",
        base_revision: "rev-lokal-1",
      }),
    );
  });

  it("7.1 onlyNew: eigenes, inzwischen bearbeitetes Rezept: failed mit eigenem Grund, kein PUT", async () => {
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, "da"));
    vi.mocked(recipeApi.get).mockResolvedValue(
      normalizedDetail("lokal-1", { edited: true }),
    );
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe(), { onlyNew: true });

    expect(result.status).toBe("failed");
    const error = (result as { error: unknown }).error;
    expect(error).toBeInstanceOf(ExistingRecipeError);
    expect(appendFailedMessage(error)).toBe(
      "Rezept nicht angelegt: ein Rezept mit dieser ID gibt es schon, es wurde inzwischen bearbeitet.",
    );
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(pending()).toEqual([]);
  });

  it("7.1 onlyNew: fremdes Rezept: failed mit dem 409, kein PUT", async () => {
    const conflict = new ApiError(409, "da");
    vi.mocked(recipeApi.create).mockRejectedValue(conflict);
    vi.mocked(recipeApi.get).mockResolvedValue(
      normalizedDetail("lokal-1", { createdBy: "user-b" }),
    );
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe(), { onlyNew: true });

    expect(result).toEqual({ status: "failed", error: conflict });
    expect(recipeApi.update).not.toHaveBeenCalled();
  });
  it("angelegt während eines laufenden Listenabrufs: bleibt, kein Duplikat", async () => {
    const store = useRecipeStore();
    const oldList = deferred<RecipeListItem[]>();
    vi.mocked(recipeApi.listAll).mockReturnValueOnce(oldList.promise);
    const loading = store.loadRecipesFromApi(); // begann vor dem Anlegen

    vi.mocked(recipeApi.create).mockResolvedValue(detail("lokal-1"));
    await store.appendRecipe(newRecipe());
    oldList.resolve([listItem("alt")]);
    await loading;
    expect(ids(store)).toEqual(["alt", "lokal-1"]);

    // Ein späterer Abruf enthält das Rezept: genau einmal
    vi.mocked(recipeApi.listAll).mockResolvedValueOnce([
      listItem("alt"),
      listItem("lokal-1"),
    ]);
    await store.loadRecipesFromApi();
    expect(ids(store)).toEqual(["alt", "lokal-1"]);
  });

  it("veraltete Listenantwort nach einer neueren wird verworfen", async () => {
    const store = useRecipeStore();
    const first = deferred<RecipeListItem[]>();
    vi.mocked(recipeApi.listAll)
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce([listItem("neu")]);
    const older = store.loadRecipesFromApi();
    await store.loadRecipesFromApi();
    first.resolve([listItem("alt")]);
    await older;
    expect(ids(store)).toEqual(["neu"]);
  });

  it("offline: Ergebnis local, vorgemerkt, keine Anfrage", async () => {
    session("offline");
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe());

    expect(result).toEqual({ status: "local" });
    expect(recipeApi.create).not.toHaveBeenCalled();
    expect(ids(store)).toEqual(["lokal-1"]);
    expect(writeRecipes).toHaveBeenCalled();
    expect(pending()).toEqual([
      { uuid: "lokal-1", name: "Apfelkuchen", rejected: undefined },
    ]);
  });

  it("Ausfall (Timeout, 5xx): Ergebnis local, vorgemerkt", async () => {
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(503, ""));
    const store = useRecipeStore();

    expect(await store.appendRecipe(newRecipe())).toEqual({ status: "local" });
    expect(ids(store)).toEqual(["lokal-1"]);
    expect(pending().map((p) => p.uuid)).toEqual(["lokal-1"]);
  });

  it("fetch ohne Netz (TypeError): Ergebnis local", async () => {
    vi.mocked(recipeApi.create).mockRejectedValue(
      new TypeError("Failed to fetch"),
    );
    const store = useRecipeStore();

    expect(await store.appendRecipe(newRecipe())).toEqual({ status: "local" });
    expect(pending().map((p) => p.uuid)).toEqual(["lokal-1"]);
  });

  it("4xx: Ergebnis failed, nichts lokal gespeichert", async () => {
    const error = new ApiError(403, "Rolle");
    vi.mocked(recipeApi.create).mockRejectedValue(error);
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe());

    expect(result).toEqual({ status: "failed", error });
    expect(store.recipes).toEqual([]);
    expect(writeRecipes).not.toHaveBeenCalled();
    expect(pending()).toEqual([]);
  });

  it("Sitzung abgelehnt mit Netz: failed (neu anmelden), nichts gespeichert", async () => {
    session("rejected");
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe());

    expect(result.status).toBe("failed");
    expect(
      result.status === "failed" && (result.error as ApiError).status,
    ).toBe(401);
    expect(recipeApi.create).not.toHaveBeenCalled();
    expect(store.recipes).toEqual([]);
    expect(pending()).toEqual([]);
  });

  it("401 nach gescheiterter Erneuerung: failed statt local", async () => {
    vi.mocked(recipeApi.create).mockImplementation(async () => {
      session("rejected"); // Erneuerung abgelehnt, Sitzung verworfen
      throw new ApiError(401, "abgelaufen");
    });
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe());

    expect(result.status).toBe("failed");
    expect(pending()).toEqual([]);
  });
});

describe("recipeStore: vorgemerkte Rezepte", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    idb.pending = undefined;
    localStorage.clear();
    vi.mocked(api.get).mockResolvedValue({
      role: "editor",
    });
    vi.mocked(readSettings).mockResolvedValue(undefined);
    vi.mocked(readFavorites).mockResolvedValue(undefined);
    vi.mocked(readRecipes).mockResolvedValue(undefined);
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(recipeApi.listAll).mockResolvedValue([listItem("alt")]);
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    vi.mocked(readPendingCreates).mockImplementation(async () =>
      structuredClone((idb.pending ?? []) as PendingCreate[]),
    );
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  /** Offline anlegen, danach „App neu starten“ (neuer Store, gleiche IDB). */
  async function createOfflineAndRestart(onlyNew = false) {
    session("offline");
    await useRecipeStore().appendRecipe(newRecipe(), { onlyNew });
    const cached = useRecipeStore().recipes.map((r) => ({ ...r }));
    setActivePinia(createPinia());
    vi.mocked(readRecipes).mockResolvedValue(cached);
    vi.clearAllMocks();
    return useRecipeStore();
  }

  it("offline angelegt, Neustart, online: genau einmal übertragen", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    vi.mocked(recipeApi.create).mockResolvedValue(detail("lokal-1"));
    expect(store.recipeListSource).toBeNull();

    await store.loadAll();

    expect(store.recipeListSource).toBe("api");
    expect(recipeApi.create).toHaveBeenCalledTimes(1);
    expect(recipeApi.create).toHaveBeenCalledWith(
      "lokal-1",
      expect.objectContaining({ recipe_name: "Apfelkuchen" }),
    );
    expect(ids(store)).toEqual(["alt", "lokal-1"]);
    expect(pending()).toEqual([]);
    expect(store.transferReport).toEqual({
      transferred: 1,
      rejected: [],
      updateRejected: [],
    });

    // Nächstes Laden: Server liefert es, kein zweites Senden, kein Duplikat
    vi.mocked(recipeApi.listAll).mockResolvedValue([
      listItem("alt"),
      listItem("lokal-1"),
    ]);
    await store.loadAll();
    expect(recipeApi.create).toHaveBeenCalledTimes(1);
    expect(ids(store)).toEqual(["alt", "lokal-1"]);
  });

  it("Laden vom Server während der Vormerkung verliert nichts", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(503, ""));

    await store.loadAll();

    // Ausfall beim Übertragen: bleibt vorgemerkt und sichtbar
    expect(ids(store)).toEqual(["alt", "lokal-1"]);
    expect(pending().map((p) => p.uuid)).toEqual(["lokal-1"]);
    expect(store.transferReport).toBeNull();
    const written = vi.mocked(writeRecipes).mock.lastCall?.[0];
    expect(written?.map((r) => r.recipe_uuid)).toEqual(["alt", "lokal-1"]);

    // Offline ohne Listen-Cache: Vorgemerktes trotzdem da
    setActivePinia(createPinia());
    session("offline");
    vi.mocked(readRecipes).mockResolvedValue([]);
    const offline = useRecipeStore();
    await offline.loadAll();
    expect(ids(offline)).toEqual(["lokal-1"]);
  });

  it("4xx beim Übertragen: bleibt vorgemerkt, Hinweis, keine Schleife", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(403, "Rolle"));

    await store.loadAll();

    expect(pending()).toEqual([
      { uuid: "lokal-1", name: "Apfelkuchen", rejected: 403 },
    ]);
    expect(ids(store)).toEqual(["alt", "lokal-1"]);
    expect(store.transferReport?.rejected).toHaveLength(1);

    // Erneutes Laden sendet nicht noch einmal
    store.dataSource = "none";
    await store.loadAll();
    await store.reloadIfStale();
    expect(recipeApi.create).toHaveBeenCalledTimes(1);
    expect(ids(store)).toEqual(["alt", "lokal-1"]);

    // Nach einer Bearbeitung wird es wieder versucht
    const index = store.recipes.findIndex((r) => r.recipe_uuid === "lokal-1");
    await store.setRecipe({ ...store.recipes[index], recipe_name: "Neu" });
    expect(pending()[0].rejected).toBeUndefined();
  });

  it("Bearbeiten: aktualisiert die Vormerkung, kein PUT", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    store.recipes = [newRecipe()];

    await store.setRecipe({ ...newRecipe(), recipe_name: "Birnenkuchen" });

    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(pending()).toEqual([
      { uuid: "lokal-1", name: "Birnenkuchen", rejected: undefined },
    ]);
    expect(store.recipes[0].recipe_name).toBe("Birnenkuchen");
  });

  it("Löschen: aus der Vormerkung, mit Sitzung DELETE (404 egal), kommt nicht zurück", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    // Ersteller-Abgleich vor dem DELETE: eigenes Rezept (verlorene Antwort)
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    vi.mocked(recipeApi.delete).mockRejectedValue(new ApiError(404, "weg"));
    store.recipes = [newRecipe()];
    const running = deferred<RecipeListItem[]>();
    vi.mocked(recipeApi.listAll).mockReturnValueOnce(running.promise);
    const loading = store.loadRecipesFromApi(); // läuft schon

    await store.deleteRecipe("lokal-1");
    running.resolve([listItem("alt")]);
    await loading;

    // Vorgemerkt, aber womöglich schon übertragen: DELETE trotzdem
    expect(recipeApi.delete).toHaveBeenCalledWith("lokal-1");
    expect(pending()).toEqual([]);
    expect(ids(store)).toEqual(["alt"]);
  });

  it("7.1 Löschen bestätigt: Entwurfsfotos und Upload-Vormerkung weg, `sub` aus der Sitzung (userSub noch null)", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    vi.mocked(recipeApi.delete).mockResolvedValue(undefined);
    store.recipes = [newRecipe()];
    expect(store.userSub).toBeNull();

    await store.deleteRecipe("lokal-1");

    expect(
      vi
        .mocked(del)
        .mock.calls.map((c) => c[0])
        .sort(),
    ).toEqual(["draftImages:user-a:lokal-1", "imageUploads:user-a:lokal-1"]);
  });

  it("7.1 Löschen vorgemerkt ohne Bestätigung (offline): Fotos bleiben bis dahin", async () => {
    const store = await createOfflineAndRestart();
    store.recipes = [newRecipe()];
    // Mit bekanntem Nutzer: Vor Nacharbeit 2 räumte forgetRecipe sofort auf
    store.userSub = "user-a";

    await store.deleteRecipe("lokal-1");

    expect(del).not.toHaveBeenCalled();
    expect(pending()).toEqual([
      { uuid: "lokal-1", name: "Apfelkuchen", rejected: undefined },
    ]);
  });

  it("Löschen, während ein Abruf die Vormerkung liest: kommt nicht zurück", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    store.recipes = [newRecipe()];
    const stored = structuredClone(idb.pending) as PendingCreate[];
    const slowRead = deferred<PendingCreate[]>();
    vi.mocked(readPendingCreates).mockReturnValueOnce(slowRead.promise);
    const loading = store.loadRecipesFromApi();
    await vi.waitFor(() => expect(readPendingCreates).toHaveBeenCalled());

    // Ersteller-Abgleich vor dem DELETE: eigenes Rezept (verlorene Antwort)
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    const deleting = store.deleteRecipe("lokal-1");
    slowRead.resolve(stored); // Lesung von vor dem Löschen
    await Promise.all([loading, deleting]);

    expect(ids(store)).toEqual(["alt"]);
    expect(pending()).toEqual([]);
  });

  it("Löschen eines gerade angelegten Rezepts während eines Abrufs", async () => {
    session("valid");
    const store = useRecipeStore();
    const running = deferred<RecipeListItem[]>();
    vi.mocked(recipeApi.listAll).mockReturnValueOnce(running.promise);
    const loading = store.loadRecipesFromApi();
    vi.mocked(recipeApi.create).mockResolvedValue(detail("lokal-1"));
    await store.appendRecipe(newRecipe());

    await store.deleteRecipe("lokal-1");
    running.resolve([listItem("alt")]);
    await loading;

    expect(recipeApi.delete).toHaveBeenCalledWith("lokal-1");
    expect(ids(store)).toEqual(["alt"]);
  });

  it("kein doppeltes Senden bei parallelem Laden", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    const created = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValue(created.promise);

    const first = store.loadAll();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
    // Ab jetzt kennt der Server das Rezept
    vi.mocked(recipeApi.listAll).mockResolvedValue([
      listItem("alt"),
      listItem("lokal-1"),
    ]);
    const second = store.reloadIfStale(); // Daten aktuell: nur Übertragung
    const third = store.loadAll();
    created.resolve(detail("lokal-1"));
    await Promise.all([first, second, third]);

    expect(recipeApi.create).toHaveBeenCalledTimes(1);
    expect(ids(store)).toEqual(["alt", "lokal-1"]);
    expect(pending()).toEqual([]);
  });

  /** Vorgemerktes Rezept offline bearbeiten (nach dem Neustart). */
  async function editOffline(
    store: ReturnType<typeof useRecipeStore>,
    change: Partial<Recipe>,
  ) {
    session("offline");
    await store.loadAll();
    const index = store.recipes.findIndex((r) => r.recipe_uuid === "lokal-1");
    await store.setRecipe({ ...store.recipes[index], ...change });
  }

  it("B1: Bearbeitung nach verlorener Antwort bleibt erhalten (PUT)", async () => {
    const store = await createOfflineAndRestart();
    await editOffline(store, { subtitle: "mit Zimt" });
    // Der erste POST hat angelegt, die Antwort ging verloren: alter Stand
    session("valid");
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, "da"));
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    vi.mocked(recipeApi.update).mockResolvedValue(
      detail("lokal-1", "Apfelkuchen", "user-a", { subtitle: "mit Zimt" }),
    );

    await store.loadAll();

    expect(recipeApi.update).toHaveBeenCalledWith(
      "lokal-1",
      expect.objectContaining({
        data: expect.objectContaining({ subtitle: "mit Zimt" }),
        base_revision: "rev-lokal-1",
      }),
    );
    expect(pending()).toEqual([]);
    expect(
      store.recipes.find((r) => r.recipe_uuid === "lokal-1")?.subtitle,
    ).toBe("mit Zimt");
    expect(store.transferReport).toEqual({
      transferred: 1,
      rejected: [],
      updateRejected: [],
    });
  });

  it("B2: Umbenennung nach verlorener Antwort: eigenes Rezept, bearbeit- und löschbar", async () => {
    const store = await createOfflineAndRestart();
    await editOffline(store, { recipe_name: "Birnenkuchen" });
    session("valid");
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, "da"));
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    vi.mocked(recipeApi.update).mockResolvedValue(
      detail("lokal-1", "Birnenkuchen"),
    );

    await store.loadAll();

    expect(pending()).toEqual([]);
    expect(store.transferReport?.rejected).toEqual([]);
    const index = store.recipes.findIndex((r) => r.recipe_uuid === "lokal-1");
    expect(store.recipes[index].recipe_name).toBe("Birnenkuchen");

    // Jetzt ein gewöhnliches Rezept: PUT und DELETE gehen zum Backend
    vi.mocked(recipeApi.update).mockClear();
    await store.setRecipe({ ...store.recipes[index], subtitle: "neu" });
    expect(recipeApi.update).toHaveBeenCalledTimes(1);
    await store.deleteRecipe("lokal-1");
    expect(recipeApi.delete).toHaveBeenCalledWith("lokal-1");
  });

  it("B3: während des POST gelöscht: DELETE gesendet, kommt nicht zurück", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    const created = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValue(created.promise);

    const loading = store.loadAll();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
    expect(await store.deleteRecipe("lokal-1")).toEqual({ status: "deleted" });
    expect(ids(store)).toEqual(["alt"]); // vorgemerkt: sofort weg
    created.resolve(detail("lokal-1"));
    await loading;

    expect(recipeApi.delete).toHaveBeenCalledWith("lokal-1");
    expect(ids(store)).toEqual(["alt"]);
    expect(pending()).toEqual([]);
  });

  it("B4: Einträge von Nutzer A werden mit Sitzung B weder übertragen noch angezeigt", async () => {
    const storeA = await createOfflineAndRestart(); // als user-a
    expect(storeA).toBeDefined();
    vi.mocked(currentUserSub).mockResolvedValue("user-b");
    vi.mocked(readRecipes).mockResolvedValue([]);
    session("valid");

    await useRecipeStore().loadAll();

    expect(recipeApi.create).not.toHaveBeenCalled();
    expect(ids(useRecipeStore())).toEqual(["alt"]);
    expect(pending()).toEqual([
      { uuid: "lokal-1", name: "Apfelkuchen", rejected: undefined },
    ]);
    expect(updatePendingCreates).not.toHaveBeenCalled();

    // Wieder Nutzer A: wird übertragen
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    vi.mocked(recipeApi.create).mockResolvedValue(detail("lokal-1"));
    setActivePinia(createPinia());
    await useRecipeStore().loadAll();
    expect(recipeApi.create).toHaveBeenCalledTimes(1);
    expect(pending()).toEqual([]);
  });

  it("B5: Schreibfehler der Vormerkung: failed statt local", async () => {
    session("offline");
    vi.mocked(updatePendingCreates).mockRejectedValueOnce(new Error("quota"));
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe());

    expect(result.status).toBe("failed");
    expect(
      appendFailedMessage(result.status === "failed" && result.error),
    ).toBe(
      "Rezept nicht angelegt: konnte auf diesem Gerät nicht gespeichert werden.",
    );
    expect(store.recipes).toEqual([]);
  });

  it("B5: Lesefehler der Vormerkung: kein Überschreiben, Anlegen failed", async () => {
    await createOfflineAndRestart();
    const before = structuredClone(idb.pending);
    // Gesperrte IndexedDB: Lesen und jede Transaktion scheitern
    vi.mocked(readPendingCreates).mockRejectedValue(new Error("gesperrt"));
    vi.mocked(updatePendingCreates).mockRejectedValue(new Error("gesperrt"));
    session("valid");
    const store = useRecipeStore();

    await store.loadAll(); // Liste ohne Vorgemerktes, kein Absturz
    expect(ids(store)).toEqual(["alt"]);
    session("offline");
    const other = { ...newRecipe(), recipe_uuid: "lokal-2" };
    expect((await store.appendRecipe(other)).status).toBe("failed");
    await store.setRecipe(store.recipes[0]);
    await store.deleteRecipe("alt");

    expect(idb.pending).toEqual(before);
  });

  it("B6: PUT nach Bearbeitung scheitert: Eintrag bleibt, nächstes Laden schiebt nach", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    const created = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValueOnce(created.promise);
    vi.mocked(recipeApi.update).mockRejectedValueOnce(new ApiError(503, ""));

    const loading = store.loadAll();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
    const index = store.recipes.findIndex((r) => r.recipe_uuid === "lokal-1");
    await store.setRecipe({
      ...store.recipes[index],
      recipe_name: "Birnenkuchen",
    });
    created.resolve(detail("lokal-1"));
    await loading;

    expect(pending()).toEqual([
      { uuid: "lokal-1", name: "Birnenkuchen", rejected: undefined },
    ]);
    expect(store.transferReport).toBeNull();

    // Nächstes Laden: 409, eigenes Rezept mit altem Stand → PUT
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, "da"));
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    vi.mocked(recipeApi.update).mockResolvedValue(
      detail("lokal-1", "Birnenkuchen"),
    );
    store.dataSource = "none";
    await store.loadAll();
    expect(pending()).toEqual([]);
    expect(store.transferReport?.transferred).toBe(1);
  });

  it("7.1 onlyNew offline vorgemerkt, verlorene Antwort: Übertragung erkennt die Wiederholung (PUT), übertragen", async () => {
    const store = await createOfflineAndRestart(true);
    expect((idb.pending as PendingCreate[])[0].onlyNew).toBe(true);
    session("valid");
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, "da"));
    vi.mocked(recipeApi.get).mockResolvedValue(normalizedDetail("lokal-1"));
    vi.mocked(recipeApi.update).mockResolvedValue(normalizedDetail("lokal-1"));
    store.dataSource = "none";
    await store.loadAll();

    expect(recipeApi.update).toHaveBeenCalledOnce();
    expect(pending()).toEqual([]);
    expect(store.transferReport?.transferred).toBe(1);
  });

  it("7.1 onlyNew offline vorgemerkt, eigenes Rezept inzwischen bearbeitet: abgelehnt, aber nie „fremd“", async () => {
    const store = await createOfflineAndRestart(true);
    session("valid");
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, "da"));
    vi.mocked(recipeApi.get).mockResolvedValue(
      normalizedDetail("lokal-1", { edited: true }),
    );
    store.dataSource = "none";
    await store.loadAll();

    expect(recipeApi.update).not.toHaveBeenCalled();
    const entry = (idb.pending as PendingCreate[])[0];
    expect(entry.rejected).toBe(400);
    expect(entry.foreign).toBeUndefined();
    expect(store.transferReport?.rejected[0].error).toBeInstanceOf(
      ExistingRecipeError,
    );
  });
  it("während der Übertragung bearbeitet: neuerer Stand per PUT", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    const created = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValue(created.promise);
    vi.mocked(recipeApi.update).mockResolvedValue(
      detail("lokal-1", "Birnenkuchen"),
    );

    const loading = store.loadAll();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
    const index = store.recipes.findIndex((r) => r.recipe_uuid === "lokal-1");
    await store.setRecipe({
      ...store.recipes[index],
      recipe_name: "Birnenkuchen",
    });
    created.resolve(detail("lokal-1"));
    await loading;

    expect(recipeApi.update).toHaveBeenCalledWith(
      "lokal-1",
      expect.objectContaining({
        recipe_name: "Birnenkuchen",
        base_revision: "rev-lokal-1",
      }),
    );
    expect(pending()).toEqual([]);
    expect(
      store.recipes.find((r) => r.recipe_uuid === "lokal-1")?.recipe_name,
    ).toBe("Birnenkuchen");
  });

  // --- W.35: Randfälle der Vormerkung ---

  it("ohne sub nicht vormerken: failed „Bitte anmelden“", async () => {
    session("offline");
    vi.mocked(currentUserSub).mockResolvedValue(null);
    const store = useRecipeStore();

    const result = await store.appendRecipe(newRecipe());

    expect(result.status).toBe("failed");
    expect(
      appendFailedMessage(result.status === "failed" && result.error),
    ).toBe("Rezept nicht angelegt: Bitte anmelden.");
    expect(updatePendingCreates).not.toHaveBeenCalled();
    expect(store.recipes).toEqual([]);
  });

  it("currentUserSub wirft: Liste ohne Vorgemerktes, Anlegen LocalSaveError", async () => {
    await createOfflineAndRestart();
    vi.mocked(currentUserSub).mockRejectedValue(new Error("storage"));
    vi.mocked(readRecipes).mockResolvedValue([]);
    session("offline");
    const store = useRecipeStore();

    await store.loadAll();
    expect(ids(store)).toEqual([]);
    expect(store.userSub).toBeNull();

    const other = { ...newRecipe(), recipe_uuid: "lokal-2" };
    const result = await store.appendRecipe(other);
    expect(result.status).toBe("failed");
    expect(
      appendFailedMessage(result.status === "failed" && result.error),
    ).toBe(
      "Rezept nicht angelegt: konnte auf diesem Gerät nicht gespeichert werden.",
    );
    expect(pending()).toEqual([
      { uuid: "lokal-1", name: "Apfelkuchen", rejected: undefined },
    ]);
  });

  it("PUT nach erfolgter Anlage abgelehnt: angelegt, Änderung gemeldet, nicht vorgemerkt", async () => {
    const store = await createOfflineAndRestart();
    await editOffline(store, { subtitle: "mit Zimt" });
    session("valid");
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, "da"));
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    vi.mocked(recipeApi.update).mockRejectedValue(new ApiError(422, "x"));

    await store.loadAll();

    expect(pending()).toEqual([]);
    expect(store.transferReport?.transferred).toBe(1);
    expect(store.transferReport?.rejected).toEqual([]);
    expect(store.transferReport?.updateRejected).toEqual([
      { recipe_name: "Apfelkuchen", error: new ApiError(422, "x") },
    ]);
    // Serverstand in der Liste, kein vorgemerktes Rezept mehr
    expect(
      store.recipes.find((r) => r.recipe_uuid === "lokal-1")?.subtitle,
    ).toBeUndefined();
    expect(store.pendingIds).toEqual([]);
  });

  it("während der Übertragung bearbeitet, PUT abgelehnt: angelegt, nicht vorgemerkt", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    const created = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValue(created.promise);
    vi.mocked(recipeApi.update).mockRejectedValue(new ApiError(403, ""));

    const loading = store.loadAll();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
    const index = store.recipes.findIndex((r) => r.recipe_uuid === "lokal-1");
    await store.setRecipe({
      ...store.recipes[index],
      recipe_name: "Birnenkuchen",
    });
    created.resolve(detail("lokal-1"));
    await loading;

    expect(recipeApi.update).toHaveBeenCalledTimes(1);
    expect(pending()).toEqual([]);
    expect(store.transferReport?.updateRejected).toHaveLength(1);
    expect(store.transferReport?.rejected).toEqual([]);
  });

  it("PUT abgelehnt, erneut bearbeitet, nächster PUT gelingt: normal übertragen", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    const created = deferred<RecipeDetail>();
    let rejectFirstPut!: (e: unknown) => void;
    const firstPut = new Promise<RecipeDetail>((_, reject) => {
      rejectFirstPut = reject;
    });
    vi.mocked(recipeApi.create).mockReturnValue(created.promise);
    vi.mocked(recipeApi.update)
      .mockReturnValueOnce(firstPut)
      .mockResolvedValueOnce(detail("lokal-1", "Quittenkuchen"));
    const edit = async (recipe_name: string) => {
      const index = store.recipes.findIndex((r) => r.recipe_uuid === "lokal-1");
      await store.setRecipe({ ...store.recipes[index], recipe_name });
    };

    const loading = store.loadAll();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
    await edit("Birnenkuchen");
    created.resolve(detail("lokal-1"));
    await vi.waitFor(() => expect(recipeApi.update).toHaveBeenCalled());
    await edit("Quittenkuchen");
    rejectFirstPut(new ApiError(422, "x"));
    await loading;

    expect(recipeApi.update).toHaveBeenCalledTimes(2);
    expect(pending()).toEqual([]);
    expect(store.transferReport).toEqual({
      transferred: 1,
      rejected: [],
      updateRejected: [],
    });
  });

  it("appendRecipe: eigenes 409, PUT abgelehnt → created mit updateError", async () => {
    session("valid");
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, "da"));
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    vi.mocked(recipeApi.update).mockRejectedValue(new ApiError(422, "x"));
    const store = useRecipeStore();

    const result = await store.appendRecipe({
      ...newRecipe(),
      subtitle: "neuer",
    });

    expect(result).toEqual({
      status: "created",
      detail: detail("lokal-1"),
      updateError: new ApiError(422, "x"),
    });
    expect(ids(store)).toEqual(["lokal-1"]);
  });

  it("IDB-Lesefehler bei vorgemerktem Rezept: Bearbeiten und Löschen melden Fehler, keine API", async () => {
    const store = await createOfflineAndRestart();
    session("offline");
    await store.loadAll();
    expect(store.pendingIds).toEqual(["lokal-1"]);
    vi.mocked(readPendingCreates).mockRejectedValue(new Error("gesperrt"));
    vi.mocked(updatePendingCreates).mockRejectedValue(new Error("gesperrt"));
    session("valid");
    const index = store.recipes.findIndex((r) => r.recipe_uuid === "lokal-1");

    const saved = await store.setRecipe({
      ...store.recipes[index],
      recipe_name: "Birnenkuchen",
    });
    expect(saved.status === "failed" && saved.error).toBeInstanceOf(
      LocalReadError,
    );
    // Liste unverändert
    expect(store.recipes[index].recipe_name).toBe("Apfelkuchen");
    const result = await store.deleteRecipe("lokal-1");

    expect(result.status).toBe("failed");
    expect(result.status === "failed" && result.error).toBeInstanceOf(
      LocalReadError,
    );
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(ids(store)).toContain("lokal-1");
  });

  it("Löschen während settle: kein Geist, auch nicht aus einem älteren Abruf", async () => {
    const store = await createOfflineAndRestart();
    session("valid");
    const created = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValue(created.promise);

    const loading = store.loadAll();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
    // settle hält die Vormerkung, während gelöscht wird
    const stored = structuredClone(idb.pending) as PendingCreate[];
    const slowRead = deferred<PendingCreate[]>();
    vi.mocked(readPendingCreates).mockReturnValueOnce(slowRead.promise);
    const reads = vi.mocked(readPendingCreates).mock.calls.length;
    created.resolve(detail("lokal-1"));
    await vi.waitFor(() =>
      expect(vi.mocked(readPendingCreates).mock.calls.length).toBe(reads + 1),
    );
    // Ein Abruf von vor dem Löschen liefert das Rezept noch
    const stale = deferred<RecipeListItem[]>();
    vi.mocked(recipeApi.listAll).mockReturnValueOnce(stale.promise);
    const staleLoad = store.loadRecipesFromApi();

    const deleting = store.deleteRecipe("lokal-1");
    slowRead.resolve(stored);
    await loading;
    expect(await deleting).toEqual({ status: "deleted" });
    stale.resolve([listItem("alt"), listItem("lokal-1")]);
    await staleLoad;

    expect(recipeApi.delete).toHaveBeenCalledWith("lokal-1");
    expect(ids(store)).toEqual(["alt"]);
    expect(pending()).toEqual([]);
  });
});

describe("recipeStore.deleteRecipe: Ergebnis und Rechte", () => {
  const SUB = "3f2b8c1e-0a4d-4e5f-9b6a-7c8d9e0f1a2b";
  const own = (id: string, created_by?: string) =>
    ({ ...newRecipe(), recipe_uuid: id, created_by }) as Recipe;

  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    idb.pending = undefined;
    session("valid");
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(readPendingCreates).mockImplementation(async () =>
      structuredClone((idb.pending ?? []) as PendingCreate[]),
    );
    vi.mocked(recipeApi.delete).mockResolvedValue(undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("403: Fehler, Rezept bleibt in der Liste", async () => {
    vi.mocked(recipeApi.delete).mockRejectedValue(new ApiError(403, "nein"));
    const store = useRecipeStore();
    store.recipes = [own("r1"), own("r2")];

    const result = await store.deleteRecipe("r1");

    expect(result).toEqual({
      status: "failed",
      error: new ApiError(403, "nein"),
    });
    expect(ids(store)).toEqual(["r1", "r2"]);
  });

  it("offline: kein API-Aufruf, Fehler, Rezept bleibt", async () => {
    session("offline");
    const store = useRecipeStore();
    store.recipes = [own("r1")];

    const result = await store.deleteRecipe("r1");

    expect(result.status === "failed" && result.error).toBeInstanceOf(
      OfflineError,
    );
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(ids(store)).toEqual(["r1"]);
  });

  it("Sitzung abgelehnt: 401 „Bitte neu anmelden“, kein API-Aufruf", async () => {
    session("rejected");
    const store = useRecipeStore();
    store.recipes = [own("r1")];

    const result = await store.deleteRecipe(0);

    expect(result).toEqual({
      status: "failed",
      error: new ApiError(401, "Sitzung abgelaufen"),
    });
    expect(recipeApi.delete).not.toHaveBeenCalled();
  });

  it("Erfolg und 404: aus der Liste, auch per Index", async () => {
    const store = useRecipeStore();
    store.recipes = [own("r1"), own("r2")];

    expect(await store.deleteRecipe(1)).toEqual({ status: "deleted" });
    vi.mocked(recipeApi.delete).mockRejectedValue(new ApiError(404, "weg"));
    expect(await store.deleteRecipe("r1")).toEqual({ status: "deleted" });

    expect(recipeApi.delete).toHaveBeenNthCalledWith(1, "r2");
    expect(ids(store)).toEqual([]);
  });

  it("bis zur Antwort sichtbar, danach kein Geist aus einem älteren Abruf", async () => {
    const store = useRecipeStore();
    store.recipes = [own("r1"), own("r2")];
    const answer = deferred<void>();
    vi.mocked(recipeApi.delete).mockReturnValue(answer.promise);
    const stale = deferred<RecipeListItem[]>();
    vi.mocked(recipeApi.listAll).mockReturnValueOnce(stale.promise);
    const staleLoad = store.loadRecipesFromApi();

    const deleting = store.deleteRecipe("r1");
    await vi.waitFor(() => expect(recipeApi.delete).toHaveBeenCalled());
    expect(ids(store)).toEqual(["r1", "r2"]);
    answer.resolve();
    await deleting;
    stale.resolve([listItem("r1"), listItem("r2")]);
    await staleLoad;
    expect(ids(store)).toEqual(["r2"]);

    // Ein danach begonnener Abruf gilt wieder
    vi.mocked(recipeApi.listAll).mockResolvedValue([
      listItem("r1"),
      listItem("r2"),
    ]);
    await store.loadRecipesFromApi();
    expect(ids(store)).toEqual(["r1", "r2"]);
  });

  it("canDelete: Admin alle, Editor eigene (normalisiert), readonly nur Vorgemerktes", async () => {
    const store = useRecipeStore();
    store.userSub = `{${SUB.toUpperCase()}}`;
    const mine = own("r1", SUB);
    const foreign = own("r2", "11111111-2222-3333-4444-555555555555");
    const legacy = own("r3");

    store.settings = { role: "editor" };
    expect([mine, foreign, legacy].map((r) => store.canDelete(r))).toEqual([
      true,
      false,
      false,
    ]);
    store.settings = { role: "admin" };
    expect([mine, foreign, legacy].map((r) => store.canDelete(r))).toEqual([
      true,
      true,
      true,
    ]);
    store.settings = { role: "readonly" };
    expect(store.canDelete(mine)).toBe(false);
    session("offline");
    vi.mocked(currentUserSub).mockResolvedValue(SUB);
    await store.appendRecipe(own("lokal-9"));
    expect(store.canDelete(own("lokal-9"))).toBe(true);
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    idb.pending = undefined;
  });
});

describe("recipeStore.loadAll: dataSource", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    localStorage.clear();
    vi.mocked(ensureAuth).mockResolvedValue("offline");
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("offline mit leerem Cache bleibt none (kein „Offline-Daten“ ohne Daten)", async () => {
    vi.mocked(readSettings).mockResolvedValue(undefined);
    vi.mocked(readRecipes).mockResolvedValue(undefined);
    vi.mocked(readFavorites).mockResolvedValue(undefined);
    const store = useRecipeStore();

    expect(store.recipeListSource).toBeNull();

    await store.loadAll();

    expect(store.dataSource).toBe("none");
    // Liste verbindlich, aber nicht vom Server: „nicht verfügbar“ (R-09)
    expect(store.recipeListSource).toBe("none");
  });

  it("offline mit Cache-Daten → cache", async () => {
    vi.mocked(readSettings).mockResolvedValue(undefined);
    vi.mocked(readRecipes).mockResolvedValue([newRecipe()]);
    vi.mocked(readFavorites).mockResolvedValue(undefined);
    const store = useRecipeStore();

    await store.loadAll();

    expect(store.dataSource).toBe("cache");
    expect(store.recipeListSource).toBe("cache");
    expect(ids(store)).toEqual(["lokal-1"]);
    // Aufräumen (W.53) nach dem Laden mit bekanntem sub, ohne Upload-Teil
    expect(scheduleIdbCleanup).toHaveBeenCalledTimes(1);
    const ctx = vi.mocked(scheduleIdbCleanup).mock.calls[0][0];
    expect(ctx).toMatchObject({ sub: "user-a", listFromApi: false });
    expect([...ctx.recipeIds()]).toEqual(["lokal-1"]);
  });

  it("Login folgt: kein Aufräumen (sub und Daten nicht verbindlich)", async () => {
    vi.mocked(ensureAuth).mockResolvedValue("rejected");
    vi.mocked(loginFollows).mockReturnValueOnce(true);
    await useRecipeStore().loadAll();
    expect(scheduleIdbCleanup).not.toHaveBeenCalled();
  });
});

describe("recipeStore.setRecipe: ehrliches Ergebnis", () => {
  const saved = (id = "r1", name = "Apfelkuchen") =>
    ({
      ...newRecipe(),
      recipe_uuid: id,
      recipe_name: name,
      ingredients: [{ name: "Mehl", amounts: [] }],
      tags: ["Kuchen"],
    }) as unknown as Recipe;

  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    idb.pending = undefined;
    session("valid");
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(readPendingCreates).mockImplementation(async () =>
      structuredClone((idb.pending ?? []) as PendingCreate[]),
    );
    vi.mocked(recipeApi.update).mockResolvedValue(detail("r1", "Neu"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("Erfolg: saved, Liste und Detail-Cache erst danach", async () => {
    const store = useRecipeStore();
    store.recipes = [saved()];
    const answer = deferred<RecipeDetail>();
    vi.mocked(recipeApi.update).mockReturnValueOnce(answer.promise);

    const saving = store.setRecipe({ ...saved(), recipe_name: "Neu" });
    await vi.waitFor(() => expect(recipeApi.update).toHaveBeenCalled());
    expect(store.recipes[0].recipe_name).toBe("Apfelkuchen");
    answer.resolve(detail("r1", "Neu"));

    expect((await saving).status).toBe("saved");
    expect(store.recipes[0].recipe_name).toBe("Neu");
    // Inhalt und Revision aus der Antwort (12.3)
    expect(writeRecipeDetail).toHaveBeenCalledWith(
      expect.objectContaining({ recipe_name: "Neu" }),
      "rev-r1",
    );
    expect(writeRecipes).toHaveBeenCalled();
  });

  it.each([403, 422, 500])(
    "PUT %i: failed mit Fehler, Liste und Caches unverändert",
    async (status) => {
      vi.mocked(recipeApi.update).mockRejectedValue(new ApiError(status, ""));
      const store = useRecipeStore();
      store.recipes = [saved()];

      const result = await store.setRecipe({ ...saved(), recipe_name: "Neu" });

      expect(result).toEqual({
        status: "failed",
        error: new ApiError(status, ""),
      });
      expect(store.recipes[0].recipe_name).toBe("Apfelkuchen");
      expect(writeRecipeDetail).not.toHaveBeenCalled();
      expect(writeRecipes).not.toHaveBeenCalled();
    },
  );

  it("offline: failed „keine Verbindung“, kein PUT, nichts lokal", async () => {
    session("offline");
    const store = useRecipeStore();
    store.recipes = [saved()];

    const result = await store.setRecipe({ ...saved(), recipe_name: "Neu" });

    expect(result.status === "failed" && result.error).toBeInstanceOf(
      OfflineError,
    );
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(store.recipes[0].recipe_name).toBe("Apfelkuchen");
    expect(writeRecipes).not.toHaveBeenCalled();
  });

  it("Sitzung abgelehnt: failed 401 „Bitte neu anmelden“, kein PUT", async () => {
    session("rejected");
    const store = useRecipeStore();
    store.recipes = [saved()];

    const result = await store.setRecipe({ ...saved(), recipe_name: "Neu" });

    expect(result).toEqual({
      status: "failed",
      error: new ApiError(401, "Sitzung abgelaufen"),
    });
    expect(recipeApi.update).not.toHaveBeenCalled();
  });

  it("während des Speicherns gelöscht: kommt nicht zurück", async () => {
    const store = useRecipeStore();
    store.recipes = [saved(), saved("r2")];
    const answer = deferred<RecipeDetail>();
    vi.mocked(recipeApi.update).mockReturnValueOnce(answer.promise);
    vi.mocked(recipeApi.delete).mockResolvedValue(undefined);

    const saving = store.setRecipe({ ...saved(), recipe_name: "Neu" });
    await store.deleteRecipe("r1");
    answer.resolve(detail("r1", "Neu"));
    await saving;

    expect(ids(store)).toEqual(["r2"]);
  });

  it("vorgemerkt: local, nur die Vormerkung", async () => {
    const store = useRecipeStore();
    idb.pending = [{ recipe: newRecipe(), sub: "user-a" }];
    store.recipes = [newRecipe()];
    store.pendingIds = ["lokal-1"];

    const result = await store.setRecipe({
      ...newRecipe(),
      recipe_name: "Birnenkuchen",
    });

    expect(result).toEqual({ status: "local" });
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(pending()[0].name).toBe("Birnenkuchen");
    expect(store.recipes[0].recipe_name).toBe("Birnenkuchen");
  });

  it("Tags: PUT nur mit Tags (Listenzeile ohne Zutaten), Liste danach", async () => {
    const store = useRecipeStore();
    const row = { ...saved(), ingredients: [] } as Recipe; // Listenzeile
    store.recipes = [row];

    const result = await store.setRecipeTags("r1", ["Kuchen", "Herbst"]);

    expect(result.status).toBe("saved");
    expect(recipeApi.update).toHaveBeenCalledWith("r1", {
      tags: ["Kuchen", "Herbst"],
    });
    expect(store.recipes[0].tags).toEqual(["Kuchen", "Herbst"]);
    // Detail-Cache aus der Serverantwort, nicht aus der Listenzeile
    expect(writeRecipeDetail).toHaveBeenCalledWith(
      expect.objectContaining({ recipe_uuid: "r1", recipe_name: "Neu" }),
      "rev-r1",
    );
  });

  it("Tags gescheitert: Liste unverändert", async () => {
    vi.mocked(recipeApi.update).mockRejectedValue(new ApiError(403, ""));
    const store = useRecipeStore();
    store.recipes = [saved()];

    const result = await store.setRecipeTags("r1", ["Kuchen", "Herbst"]);

    expect(result.status).toBe("failed");
    expect(store.recipes[0].tags).toEqual(["Kuchen"]);
  });

  it("Tags eines vorgemerkten Rezepts: vollständiges Rezept in der Vormerkung", async () => {
    const store = useRecipeStore();
    const full = {
      ...newRecipe(),
      ingredients: [{ name: "Mehl" }],
    } as unknown as Recipe;
    idb.pending = [{ recipe: full, sub: "user-a" }];
    store.recipes = [full];
    store.pendingIds = ["lokal-1"];

    expect(await store.setRecipeTags("lokal-1", ["Kuchen"])).toEqual({
      status: "local",
    });

    const entry = (idb.pending as PendingCreate[])[0].recipe;
    expect(entry.tags).toEqual(["Kuchen"]);
    expect(entry.ingredients).toHaveLength(1);
  });
});

describe("12.4: bedingtes Speichern", () => {
  const nutrition = { per_portion: { kcal: 420 }, basis: "fp", stale: false };
  const saved = (over: Partial<Recipe> = {}) =>
    ({
      ...newRecipe(),
      recipe_uuid: "r1",
      recipe_name: "Apfelkuchen",
      ingredients: [{ name: "Mehl", amounts: [] }],
      tags: ["Kuchen"],
      ...over,
    }) as unknown as Recipe;
  const conflict = (current: RecipeDetail) =>
    new ConflictError({ detail: { code: "conflict", current } }, current);
  const body = () =>
    vi.mocked(recipeApi.update).mock.calls[0]![1] as RecipeUpdatePayload;

  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    idb.pending = undefined;
    session("valid");
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(readPendingCreates).mockImplementation(async () =>
      structuredClone((idb.pending ?? []) as PendingCreate[]),
    );
    vi.mocked(recipeApi.update).mockResolvedValue({
      ...detail("r1", "Neu"),
      revision: "rev-neu",
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("PUT trägt Basis und neue Revision, nie im Rezept; Nährwerte unberührt", async () => {
    const store = useRecipeStore();
    store.recipes = [saved()];
    const recipe = saved({ recipe_name: "Neu", nutrition } as Partial<Recipe>);

    const result = await store.setRecipe(recipe, {
      baseRevision: "rev-basis",
      revision: "rev-c1",
    });

    expect(result.status).toBe("saved");
    expect(body()).toMatchObject({
      base_revision: "rev-basis",
      revision: "rev-c1",
    });
    expect(body().data).not.toHaveProperty("revision");
    // `nutrition` geht unverändert mit (Backend übernimmt sie nie, 13.2):
    // das bedingte Speichern fügt nichts hinzu und nimmt nichts weg
    expect(body().data!.nutrition).toEqual(nutrition);
    expect(store.listRevisions.r1).toBe("rev-neu");
    expect(store.recipes[0]).not.toHaveProperty("revision");
  });

  it("409: failed mit ConflictError, Liste und Detail-Cache zeigen den Server", async () => {
    const current = { ...detail("r1", "Fremd"), revision: "rev-fremd" };
    vi.mocked(recipeApi.update).mockRejectedValue(conflict(current));
    const store = useRecipeStore();
    store.recipes = [saved()];

    const result = await store.setRecipe(saved({ recipe_name: "Meins" }), {
      baseRevision: "rev-basis",
      revision: "rev-c1",
    });

    expect(result.status === "failed" && result.error).toBeInstanceOf(
      ConflictError,
    );
    expect(store.recipes[0].recipe_name).toBe("Fremd");
    expect(store.listRevisions.r1).toBe("rev-fremd");
    expect(writeRecipeDetail).toHaveBeenCalledWith(
      expect.objectContaining({ recipe_name: "Fremd" }),
      "rev-fremd",
    );
  });

  it("Basis ohne Revision (O17): gleich → speichert gegen die Server-Revision", async () => {
    const server = {
      ...detail("r1", "Apfelkuchen", "USER-A", {
        ingredients: [{ name: "Mehl", amounts: [] }],
        nutrition, // zählt nicht als Abweichung
      }),
      tags: ["Kuchen"],
      revision: "rev-server",
    };
    vi.mocked(recipeApi.get).mockResolvedValue(server);
    const store = useRecipeStore();
    store.recipes = [saved()];

    const result = await store.setRecipe(saved(), {
      baseRevision: null,
      revision: "rev-c1",
    });

    expect(result.status).toBe("saved");
    expect(body()).toMatchObject({
      base_revision: "rev-server",
      revision: "rev-c1",
    });
  });

  it("Nacharbeit 1: Basis ohne Revision, nur Tags anders sortiert → kein Konflikt", async () => {
    vi.mocked(recipeApi.get).mockResolvedValue({
      ...detail("r1", "Apfelkuchen", "USER-A", {
        ingredients: [{ name: "Mehl", amounts: [] }],
      }),
      tags: ["Herbst", "Kuchen"], // Server sortiert nach Namen
      revision: "rev-server",
    });
    const store = useRecipeStore();
    store.recipes = [saved()];

    const result = await store.setRecipe(
      saved({ tags: ["Kuchen", "Herbst"] }),
      { baseRevision: null, revision: "rev-c1" },
    );

    expect(result.status).toBe("saved");
    expect(body()).toMatchObject({ base_revision: "rev-server" });
  });

  it("Basis ohne Revision (O17): abweichend → Konflikt ohne PUT", async () => {
    const server = {
      ...detail("r1", "Apfelkuchen (fremd geändert)", "USER-A", {
        ingredients: [{ name: "Mehl", amounts: [] }],
      }),
      tags: ["Kuchen"],
      revision: "rev-server",
    };
    vi.mocked(recipeApi.get).mockResolvedValue(server);
    const store = useRecipeStore();
    store.recipes = [saved()];

    const result = await store.setRecipe(saved(), {
      baseRevision: null,
      revision: "rev-c1",
    });

    expect(result.status === "failed" && result.error).toBeInstanceOf(
      ConflictError,
    );
    expect(
      result.status === "failed" &&
        (result.error as ConflictError).current.revision,
    ).toBe("rev-server");
    expect(recipeApi.update).not.toHaveBeenCalled();
  });

  it("Nacharbeit 1: vollständige Zeile aus dem Cache → laden → speichern: Basis aus der API, kein Konflikt", async () => {
    vi.mocked(readRecipes).mockResolvedValue([saved()]);
    vi.mocked(recipeApi.get).mockResolvedValue({
      ...detail("r1", "Apfelkuchen", "USER-A", {
        ingredients: [{ name: "Mehl", amounts: [] }],
      }),
      tags: ["Kuchen"],
      revision: "rev-api",
    });
    const store = useRecipeStore();
    await store.showCachedData(); // offline gestartet: keine Listen-Revision
    expect(store.listRevisions).toEqual({});

    const entry = await store.loadCompleteEntry(store.recipes[0]);
    const result = await store.setRecipe(
      { ...entry!.recipe, recipe_name: "Apfelkuchen mit Zimt" },
      { baseRevision: entry!.revision, revision: "rev-c1" },
    );

    expect(entry!.revision).toBe("rev-api");
    expect(result.status).toBe("saved");
    expect(body()).toMatchObject({ base_revision: "rev-api" });
    // Kein zweiter GET für „Basis ohne Revision“ (O17)
    expect(recipeApi.get).toHaveBeenCalledOnce();
  });

  it("Tag-PUT mit Revision der Listenzeile aus der API-Liste", async () => {
    vi.mocked(recipeApi.listAll).mockResolvedValue([listItem("r1", "rev-l1")]);
    const store = useRecipeStore();
    await store.loadRecipesFromApi();
    expect(store.listRevisions).toEqual({ r1: "rev-l1" });

    await store.setRecipeTags("r1", ["Herbst"]);

    expect(body()).toMatchObject({ tags: ["Herbst"], base_revision: "rev-l1" });
    expect(body().revision).toEqual(expect.any(String));
    expect(body().revision).not.toBe("rev-l1");
    expect(body()).not.toHaveProperty("data");
    // Nächster PUT der Karte beruht auf der Antwort
    expect(store.listRevisions.r1).toBe("rev-neu");
  });

  it("Tag-PUT 409: Karte zeigt den Serverstand, bleibt Listenzeile", async () => {
    const current = {
      ...detail("r1", "Apfelkuchen", "USER-A", {
        ingredients: [{ name: "Mehl" }],
      }),
      tags: ["Sommer"],
      revision: "rev-fremd",
    };
    vi.mocked(recipeApi.update).mockRejectedValue(conflict(current));
    const store = useRecipeStore();
    store.recipes = [listItemToRecipe(listItem("r1", "rev-alt"))];
    store.listRevisions = { r1: "rev-alt" };

    const result = await store.setRecipeTags("r1", ["Herbst"]);

    expect(result.status === "failed" && result.error).toBeInstanceOf(
      ConflictError,
    );
    expect(store.recipes[0].tags).toEqual(["Sommer"]);
    expect(store.recipes[0].listOnly).toBe(true);
    expect(store.recipes[0].ingredients).toEqual([]);
    expect(store.listRevisions.r1).toBe("rev-fremd");
  });

  it("Tag-PUT ohne Revision der Zeile (Liste aus dem Cache): ohne Basis wie bisher", async () => {
    const store = useRecipeStore();
    store.recipes = [listItemToRecipe(listItem("r1"))];

    await store.setRecipeTags("r1", ["Herbst"]);

    expect(body()).toEqual({ tags: ["Herbst"] });
    expect(store.listRevisions).toEqual({});
  });
});

describe("recipeStore: gelöschte vorgemerkte Rezepte kehren nicht zurück", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    session("valid");
    idb.pending = [{ recipe: newRecipe(), sub: "user-a" }];
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    vi.mocked(readPendingCreates).mockImplementation(async () =>
      structuredClone((idb.pending ?? []) as PendingCreate[]),
    );
    vi.mocked(recipeApi.delete).mockResolvedValue(undefined);
    // Ersteller-Abgleich vor dem DELETE: eigenes Rezept
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  function storeWithPending() {
    const store = useRecipeStore();
    store.recipes = [newRecipe()];
    store.pendingIds = ["lokal-1"];
    return store;
  }
  const entries = () => (idb.pending ?? []) as PendingCreate[];

  it("Abruf zwischen Ausblenden und DELETE: kein Geist", async () => {
    const store = storeWithPending();
    const answer = deferred<void>();
    vi.mocked(recipeApi.delete).mockReturnValueOnce(answer.promise);

    const deleting = store.deleteRecipe("lokal-1");
    await vi.waitFor(() => expect(recipeApi.delete).toHaveBeenCalled());
    // Der Server hat es schon (Übertragung); der Abruf beginnt nach dem
    // Ausblenden und endet vor der Antwort auf das DELETE
    vi.mocked(recipeApi.listAll).mockResolvedValueOnce([
      listItem("alt"),
      listItem("lokal-1"),
    ]);
    await store.loadRecipesFromApi();
    expect(ids(store)).toEqual(["alt"]);

    // Ein Abruf, der vor der Antwort beginnt und danach endet
    const late = deferred<RecipeListItem[]>();
    vi.mocked(recipeApi.listAll).mockReturnValueOnce(late.promise);
    const lateLoad = store.loadRecipesFromApi();
    answer.resolve();
    expect(await deleting).toEqual({ status: "deleted" });
    late.resolve([listItem("alt"), listItem("lokal-1")]);
    await lateLoad;

    expect(ids(store)).toEqual(["alt"]);
    expect(entries()).toEqual([]);
  });

  it("DELETE scheitert: bleibt als Löschung vorgemerkt, nächste Übertragung wiederholt", async () => {
    const store = storeWithPending();
    vi.mocked(recipeApi.delete).mockRejectedValueOnce(new ApiError(503, ""));

    expect(await store.deleteRecipe("lokal-1")).toEqual({ status: "deleted" });
    expect(entries()).toHaveLength(1);
    expect(entries()[0].deleted).toBe(true);

    // Abruf: Der Server liefert es, die Liste zeigt es nicht
    vi.mocked(recipeApi.listAll).mockResolvedValue([
      listItem("alt"),
      listItem("lokal-1"),
    ]);
    await store.loadRecipesFromApi();
    expect(ids(store)).toEqual(["alt"]);
    expect(store.pendingIds).toEqual([]);

    // Übertragung: DELETE erneut, kein POST, Markierung weg
    await store.transferPending();
    expect(recipeApi.delete).toHaveBeenCalledTimes(2);
    expect(recipeApi.create).not.toHaveBeenCalled();
    expect(entries()).toEqual([]);
  });

  it("offline gelöscht: DELETE beim nächsten Online-Laden, 404 erledigt", async () => {
    session("offline");
    const store = storeWithPending();

    expect(await store.deleteRecipe("lokal-1")).toEqual({ status: "deleted" });
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(ids(store)).toEqual([]);

    session("valid");
    vi.mocked(recipeApi.delete).mockRejectedValue(new ApiError(404, "weg"));
    await store.transferPending();
    expect(recipeApi.delete).toHaveBeenCalledWith("lokal-1");
    expect(recipeApi.create).not.toHaveBeenCalled();
    expect(entries()).toEqual([]);
  });

  it("abgelehntes Rezept: sofort entfernt, kein DELETE", async () => {
    idb.pending = [{ recipe: newRecipe(), sub: "user-a", rejected: 409 }];
    const store = storeWithPending();

    expect(await store.deleteRecipe("lokal-1")).toEqual({ status: "deleted" });

    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(entries()).toEqual([]);
  });

  it("während der eigenen Übertragung gelöscht: erst die Übertragung sendet DELETE", async () => {
    const store = storeWithPending();
    const created = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValueOnce(created.promise);

    const transfer = store.transferPending();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
    expect(await store.deleteRecipe("lokal-1")).toEqual({ status: "deleted" });
    // Kein DELETE, solange offen ist, ob die ID eigen oder fremd ist
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(entries()[0]?.deleted).toBe(true);
    created.resolve(detail("lokal-1"));
    await transfer;

    expect(recipeApi.delete).toHaveBeenCalledTimes(1);
    expect(entries()).toEqual([]);
    expect(ids(store)).toEqual([]);
  });

  it("ungültiger Index: failed, keine Anfrage", async () => {
    const store = storeWithPending();

    const result = await store.deleteRecipe(5);

    expect(result.status).toBe("failed");
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(ids(store)).toEqual(["lokal-1"]);
  });
});

describe("recipeStore.localStatus: Kennzeichnung", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    idb.pending = undefined;
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    vi.mocked(readPendingCreates).mockImplementation(async () =>
      structuredClone((idb.pending ?? []) as PendingCreate[]),
    );
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("vorgemerkt → abgelehnt → bearbeitet → übertragen, ohne Neuladen", async () => {
    session("offline");
    const store = useRecipeStore();
    await store.appendRecipe(newRecipe());
    expect(store.localStatus("lokal-1")).toBe("pending");
    expect(store.localStatus("anderes")).toBeNull();

    session("valid");
    vi.mocked(recipeApi.create).mockRejectedValueOnce(new ApiError(403, ""));
    await store.transferPending();
    expect(store.localStatus("lokal-1")).toBe("rejected");

    await store.setRecipe({ ...newRecipe(), recipe_name: "Birnenkuchen" });
    expect(store.localStatus("lokal-1")).toBe("pending");

    vi.mocked(recipeApi.create).mockResolvedValueOnce(
      detail("lokal-1", "Birnenkuchen"),
    );
    await store.transferPending();
    expect(store.localStatus("lokal-1")).toBeNull();
  });

  it("abgelehnt aus der Vormerkung nach Neustart", async () => {
    idb.pending = [{ recipe: newRecipe(), sub: "user-a", rejected: 403 }];
    session("offline");
    vi.mocked(readRecipes).mockResolvedValue([]);
    vi.mocked(readSettings).mockResolvedValue(undefined);
    vi.mocked(readFavorites).mockResolvedValue(undefined);
    const store = useRecipeStore();

    await store.loadAll();

    expect(store.localStatus("lokal-1")).toBe("rejected");
  });
});

describe("W.38: Listenzeile nie als data speichern", () => {
  const full = (id = "r1") =>
    ({
      ...newRecipe(),
      recipe_uuid: id,
      ingredients: [{ name: "Mehl", amounts: [], section: "" }],
      steps: [{ step: "Backen", section: "" }],
    }) as unknown as Recipe;

  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    idb.pending = undefined;
    session("valid");
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(readSettings).mockResolvedValue(undefined);
    vi.mocked(readFavorites).mockResolvedValue(undefined);
    vi.mocked(readRecipeDetailEntry).mockResolvedValue(undefined);
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    vi.mocked(readPendingCreates).mockImplementation(async () =>
      structuredClone((idb.pending ?? []) as PendingCreate[]),
    );
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("setRecipe lehnt eine Listenzeile ab: failed, kein PUT, Liste unverändert", async () => {
    const store = useRecipeStore();
    const row = listItemToRecipe(listItem("r1"));
    store.recipes = [row];

    const result = await store.setRecipe({ ...row, recipe_name: "Neu" });

    expect(result.status).toBe("failed");
    expect(result.status === "failed" && result.error).toBeInstanceOf(
      IncompleteRecipeError,
    );
    expect(recipeApi.update).not.toHaveBeenCalled();
    expect(writeRecipeDetail).not.toHaveBeenCalled();
    expect(store.recipes[0].recipe_name).toBe("r1");
  });

  it("appendRecipe lehnt eine Listenzeile ab (Duplikat wäre leer)", async () => {
    const store = useRecipeStore();
    const copy = { ...listItemToRecipe(listItem("r1")), recipe_uuid: "neu" };

    const result = await store.appendRecipe(copy);

    expect(result.status).toBe("failed");
    expect(result.status === "failed" && result.error).toBeInstanceOf(
      IncompleteRecipeError,
    );
    expect(appendFailedMessage(new IncompleteRecipeError())).toBe(
      "Rezept nicht angelegt: Rezept nicht vollständig geladen.",
    );
    expect(recipeApi.create).not.toHaveBeenCalled();
    expect(idb.pending).toBeUndefined();
  });

  it("Listen-Cache nach Neustart: Listenzeilen gesperrt, Vorgemerktes nicht", async () => {
    // Im Cache ohne Kennzeichen; das Vorgemerkte hat hier keine Zutaten
    idb.pending = [{ recipe: newRecipe(), sub: "user-a" }];
    const { listOnly: _lo, ...row } = listItemToRecipe(listItem("r1"));
    vi.mocked(readRecipes).mockResolvedValue([row, full("voll"), newRecipe()]);
    session("offline");
    const store = useRecipeStore();

    await store.loadAll();

    const flag = (id: string) =>
      store.recipes.find((r) => r.recipe_uuid === id)?.listOnly;
    expect(flag("r1")).toBe(true);
    expect(flag("voll")).toBeUndefined();
    expect(flag("lokal-1")).toBeUndefined();

    session("valid");
    const cachedRow = store.recipes.find((r) => r.recipe_uuid === "r1")!;
    expect((await store.setRecipe(cachedRow)).status).toBe("failed");
    expect(recipeApi.update).not.toHaveBeenCalled();
    // Vorgemerktes bleibt bearbeitbar
    const local = store.recipes.find((r) => r.recipe_uuid === "lokal-1")!;
    expect((await store.setRecipe({ ...local, recipe_name: "X" })).status).toBe(
      "local",
    );
  });

  it("vorläufige Cache-Daten beim Start sind ebenfalls gekennzeichnet", async () => {
    const { listOnly: _lo, ...row } = listItemToRecipe(listItem("r1"));
    vi.mocked(readRecipes).mockResolvedValue([row]);
    const store = useRecipeStore();

    await store.showCachedData();

    expect(store.recipes[0].listOnly).toBe(true);
  });

  it("loadCompleteRecipe: API, sonst Detail-Cache, nie die Listenzeile", async () => {
    const store = useRecipeStore();
    const row = listItemToRecipe(listItem("r1"));

    vi.mocked(recipeApi.get).mockResolvedValueOnce(
      detail("r1", "Voll", "USER-A", { ingredients: [{ name: "Mehl" }] }),
    );
    const fromApi = await store.loadCompleteRecipe(row);
    expect(fromApi?.listOnly).toBeUndefined();
    expect(fromApi?.ingredients).toHaveLength(1);

    vi.mocked(recipeApi.get).mockRejectedValue(new ApiError(503, ""));
    vi.mocked(readRecipeDetailEntry).mockResolvedValueOnce({ recipe: full() });
    expect((await store.loadCompleteRecipe(row))?.steps).toHaveLength(1);

    // Kein Cache bzw. ein leerer (früher gespeicherte Listenzeile): null
    expect(await store.loadCompleteRecipe(row)).toBeNull();
    vi.mocked(readRecipeDetailEntry).mockResolvedValueOnce({
      recipe: newRecipe(),
    });
    expect(await store.loadCompleteRecipe(row)).toBeNull();

    // Vollständig bzw. vorgemerkt ohne Zutaten: unverändert
    const complete = full();
    expect(await store.loadCompleteRecipe(complete)).toBe(complete);
    const local = newRecipe();
    expect(await store.loadCompleteRecipe(local)).toBe(local);
  });

  it("12.4: loadCompleteEntry liefert die Revision der Fassung, nie am Rezept", async () => {
    const store = useRecipeStore();
    const row = listItemToRecipe(listItem("r1"));

    // API: Revision der Antwort
    vi.mocked(recipeApi.get).mockResolvedValueOnce(
      detail("r1", "Voll", "USER-A", { ingredients: [{ name: "Mehl" }] }),
    );
    const fromApi = await store.loadCompleteEntry(row);
    expect(fromApi?.revision).toBe("rev-r1");
    expect(fromApi?.recipe).not.toHaveProperty("revision");

    // Detail-Cache: Revision der Hülle, Altformat ohne → null (O17)
    vi.mocked(recipeApi.get).mockRejectedValue(new ApiError(503, ""));
    vi.mocked(readRecipeDetailEntry).mockResolvedValueOnce({
      recipe: full(),
      revision: "rev-cache",
    });
    expect((await store.loadCompleteEntry(row))?.revision).toBe("rev-cache");
    vi.mocked(readRecipeDetailEntry).mockResolvedValueOnce({ recipe: full() });
    expect((await store.loadCompleteEntry(row))?.revision).toBeNull();

    // Vollständige Zeile mit Revision der Liste (nach dem Speichern): direkt,
    // der Server erst im Hintergrund (W.87 Nacharbeit 1)
    const complete = full();
    store.listRevisions[complete.recipe_uuid] = "rev-liste";
    vi.mocked(recipeApi.get).mockClear();
    const direct = await store.loadCompleteEntry(complete);
    expect(direct?.revision).toBe("rev-liste");
    expect(direct?.recipe).toBe(complete);
    expect(await direct?.refresh).toBeNull();
    expect(recipeApi.get).toHaveBeenCalledTimes(1);
  });

  it("12.4 Nacharbeit 1: vollständige Zeile ohne Revision lädt wie eine Listenzeile, vorgemerkte direkt", async () => {
    // Vorher (Abnahme 12.4) kam sie mit `null` direkt zurück: Der Editor
    // hätte ohne Basis gespeichert und ohne fremde Änderung gefragt
    session("valid");
    const store = useRecipeStore();
    const complete = full();

    vi.mocked(recipeApi.get).mockResolvedValueOnce({
      ...detail(complete.recipe_uuid, "Voll", "USER-A", {
        ingredients: [{ name: "Mehl" }],
      }),
      revision: "rev-api",
    });
    expect((await store.loadCompleteEntry(complete))?.revision).toBe("rev-api");

    // Ohne API: Revision aus dem Detail-Cache
    vi.mocked(recipeApi.get).mockRejectedValueOnce(new ApiError(503, ""));
    vi.mocked(readRecipeDetailEntry).mockResolvedValueOnce({
      recipe: full(),
      revision: "rev-cache",
    });
    expect((await store.loadCompleteEntry(complete))?.revision).toBe(
      "rev-cache",
    );

    // Vorgemerkt: Der Server hat sie nicht, direkt ohne Abruf
    vi.mocked(recipeApi.get).mockClear();
    store.pendingIds = [complete.recipe_uuid];
    const local = await store.loadCompleteEntry(complete);
    expect(local).toEqual({ recipe: complete, revision: null });
    expect(recipeApi.get).not.toHaveBeenCalled();
  });
});

describe("W.87: Detail-Cache zuerst", () => {
  const cachedRecipe = (name: string) =>
    ({
      ...newRecipe(),
      recipe_uuid: "r1",
      recipe_name: name,
      ingredients: [{ name: "Mehl", amounts: [], section: "" }],
      steps: [{ step: "Backen", section: "" }],
    }) as unknown as Recipe;
  const serverDetail = (revision: string) => ({
    ...detail("r1", "Vom Server", "USER-A", { ingredients: [{ name: "Ei" }] }),
    revision,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    session("valid");
    vi.mocked(readRecipeDetailEntry).mockResolvedValue({
      recipe: cachedRecipe("Aus dem Cache"),
      revision: "rev-1",
    });
  });

  /** Store mit der Listenzeile `r1`, Revision der Liste `listRevision`. */
  function storeWithRow(listRevision?: string) {
    const store = useRecipeStore();
    store.recipes = [listItemToRecipe(listItem("r1"))];
    if (listRevision) store.listRevisions.r1 = listRevision;
    return store;
  }

  it("gleiche Revision wie die Listenzeile: Cache sofort ohne blockierenden Aufruf, danach genau ein Hintergrund-GET (Nacharbeit 1)", async () => {
    // Sitzung noch ungeklärt: Die Anzeige wartet nicht darauf
    let authenticate!: (ok: boolean) => void;
    vi.mocked(isAuthenticated).mockReturnValue(
      new Promise((r) => (authenticate = r)),
    );
    vi.mocked(recipeApi.get).mockResolvedValueOnce(serverDetail("rev-2"));
    const store = storeWithRow("rev-1");

    const entry = await store.loadCompleteEntry(store.recipes[0]);

    expect(entry?.recipe.recipe_name).toBe("Aus dem Cache");
    expect(entry?.recipe.listOnly).toBeUndefined();
    expect(entry?.revision).toBe("rev-1");
    expect(recipeApi.get).not.toHaveBeenCalled();

    authenticate(true);
    expect(await entry?.refresh).toMatchObject({
      recipe: { recipe_name: "Vom Server" },
      revision: "rev-2",
    });
    expect(recipeApi.get).toHaveBeenCalledTimes(1);
  });

  it("gleiche Revision, Server unverändert: Auffrischen liefert nichts zu ersetzen", async () => {
    vi.mocked(recipeApi.get).mockResolvedValueOnce(serverDetail("rev-1"));
    const store = storeWithRow("rev-1");

    const entry = await store.loadCompleteEntry(store.recipes[0]);

    expect(await entry?.refresh).toBeNull();
    expect(recipeApi.get).toHaveBeenCalledTimes(1);
  });

  it("gleiche Revision ohne Sitzung bzw. offline: kein GET", async () => {
    session("offline");
    const store = storeWithRow("rev-1");
    const noSession = await store.loadCompleteEntry(store.recipes[0]);
    expect(noSession?.recipe.recipe_name).toBe("Aus dem Cache");
    expect(await noSession?.refresh).toBeNull();

    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const offline = await store.loadCompleteEntry(store.recipes[0]);
    expect(offline?.refresh).toBeUndefined();
    onLine.mockRestore();

    expect(recipeApi.get).not.toHaveBeenCalled();
  });
  it("Gegenprobe: abweichende Revision lädt von der API", async () => {
    vi.mocked(recipeApi.get).mockResolvedValueOnce(serverDetail("rev-2"));
    const store = storeWithRow("rev-2");

    const entry = await store.loadCompleteEntry(store.recipes[0]);

    expect(recipeApi.get).toHaveBeenCalledWith("r1");
    expect(entry?.recipe.recipe_name).toBe("Vom Server");
    expect(entry?.revision).toBe("rev-2");
    expect(entry?.refresh).toBeUndefined();
  });

  it("abweichende Revision, API fällt aus: Cache als Rückfall", async () => {
    vi.mocked(recipeApi.get).mockRejectedValueOnce(new ApiError(503, ""));
    const store = storeWithRow("rev-2");

    const entry = await store.loadCompleteEntry(store.recipes[0]);

    expect(entry).toMatchObject({
      recipe: { recipe_name: "Aus dem Cache" },
      revision: "rev-1",
    });
  });

  it("Cache im Altformat (ohne Revision) gilt nie als aktuell: API", async () => {
    vi.mocked(readRecipeDetailEntry).mockResolvedValue({
      recipe: cachedRecipe("Altformat"),
    });
    vi.mocked(recipeApi.get).mockResolvedValueOnce(serverDetail("rev-1"));
    const store = storeWithRow();

    const entry = await store.loadCompleteEntry(store.recipes[0]);

    expect(recipeApi.get).toHaveBeenCalledTimes(1);
    expect(entry?.recipe.recipe_name).toBe("Vom Server");
    expect(entry?.refresh).toBeUndefined();
  });

  it("leerer Cache-Eintrag (Listenzeile, W.37) zählt nicht, auch bei gleicher Revision", async () => {
    vi.mocked(readRecipeDetailEntry).mockResolvedValue({
      recipe: newRecipe(),
      revision: "rev-1",
    });
    vi.mocked(recipeApi.get).mockResolvedValueOnce(serverDetail("rev-1"));
    const store = storeWithRow("rev-1");

    const entry = await store.loadCompleteEntry(store.recipes[0]);

    expect(recipeApi.get).toHaveBeenCalledTimes(1);
    expect(entry?.recipe.recipe_name).toBe("Vom Server");
  });

  it("offline: Cache ohne API, auch bei abweichender Revision", async () => {
    session("offline");
    const store = storeWithRow("rev-2");

    const entry = await store.loadCompleteEntry(store.recipes[0]);

    expect(recipeApi.get).not.toHaveBeenCalled();
    expect(entry).toMatchObject({
      recipe: { recipe_name: "Aus dem Cache" },
      revision: "rev-1",
    });
    expect(entry?.refresh).toBeUndefined();
  });

  it("Zeile ohne Revision (Liste aus dem Cache), online: Cache sofort, Auffrischen liefert neuere Serverfassung", async () => {
    vi.mocked(recipeApi.get).mockResolvedValueOnce(serverDetail("rev-2"));
    const store = storeWithRow();

    const entry = await store.loadCompleteEntry(store.recipes[0]);

    expect(entry).toMatchObject({
      recipe: { recipe_name: "Aus dem Cache" },
      revision: "rev-1",
    });
    const fresh = await entry?.refresh;
    expect(fresh).toMatchObject({
      recipe: { recipe_name: "Vom Server" },
      revision: "rev-2",
    });
    // Die Antwort geht wie jede andere samt Revision in den Detail-Cache
    expect(writeRecipeDetail).toHaveBeenCalledWith(
      expect.objectContaining({ recipe_name: "Vom Server" }),
      "rev-2",
    );
  });

  it("Auffrischen mit gleicher Revision bzw. bei Ausfall: nichts zu ersetzen", async () => {
    vi.mocked(recipeApi.get).mockResolvedValueOnce(serverDetail("rev-1"));
    const store = storeWithRow();
    const same = await store.loadCompleteEntry(store.recipes[0]);
    expect(await same?.refresh).toBeNull();

    vi.mocked(recipeApi.get).mockRejectedValueOnce(new ApiError(503, ""));
    const failed = await store.loadCompleteEntry(store.recipes[0]);
    expect(await failed?.refresh).toBeNull();
  });

  it("Duplizieren und Export warten auf das Auffrischen (Serverfassung)", async () => {
    vi.mocked(recipeApi.get).mockResolvedValueOnce(serverDetail("rev-2"));
    const store = storeWithRow();

    const complete = await store.loadCompleteRecipe(store.recipes[0]);

    expect(complete?.recipe_name).toBe("Vom Server");
  });
});

describe("12.3: Prefetch der Details nach Revision", () => {
  // Detail-Cache als Map: Rezept und Revision nebeneinander
  let cache: Map<string, { recipe: Recipe; revision?: string }>;
  const withoutAmounts = (id: string) =>
    ({
      ...newRecipe(),
      recipe_uuid: id,
      ingredients: [{ name: "Salz", amounts: [], section: "" }],
    }) as unknown as Recipe;

  beforeEach(() => {
    cache = new Map();
    session("valid");
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(writeRecipeDetail).mockImplementation(
      async (recipe, revision) => {
        cache.set(recipe.recipe_uuid, { recipe, revision });
      },
    );
    vi.mocked(readRecipeDetailEntry).mockImplementation(async (uuid) =>
      cache.get(uuid),
    );
    vi.mocked(recipeApi.get).mockImplementation(async (id) => detail(id));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("Eintrag ohne Revision (Altformat) wird neu geholt und trägt danach die Revision", async () => {
    cache.set("r1", { recipe: withoutAmounts("r1") });
    const store = useRecipeStore();

    await store.prefetchRecipeDetails(new Map([["r1", "rev-r1"]]));

    expect(recipeApi.get).toHaveBeenCalledWith("r1");
    expect(cache.get("r1")?.revision).toBe("rev-r1");
  });

  it("gleiche Revision: nicht geholt, auch ein Rezept ohne Mengen", async () => {
    cache.set("r1", { recipe: withoutAmounts("r1"), revision: "rev-r1" });
    const store = useRecipeStore();

    await store.prefetchRecipeDetails(new Map([["r1", "rev-r1"]]));
    await store.prefetchRecipeDetails(new Map([["r1", "rev-r1"]]));

    expect(recipeApi.get).not.toHaveBeenCalled();
  });

  it("abweichende Revision bzw. kein Eintrag: geholt", async () => {
    cache.set("r1", { recipe: withoutAmounts("r1"), revision: "rev-alt" });
    const store = useRecipeStore();

    await store.prefetchRecipeDetails(
      new Map([
        ["r1", "rev-r1"],
        ["r2", "rev-r2"],
      ]),
    );

    expect(
      vi
        .mocked(recipeApi.get)
        .mock.calls.map(([id]) => id)
        .sort(),
    ).toEqual(["r1", "r2"]);
    expect(cache.get("r1")?.revision).toBe("rev-r1");
    expect(cache.get("r2")?.revision).toBe("rev-r2");
  });

  it("Revision der Listenzeile kommt aus der API-Liste", async () => {
    cache.set("r1", { recipe: withoutAmounts("r1"), revision: "rev-r1" });
    vi.mocked(recipeApi.listAll).mockResolvedValue([
      listItem("r1"),
      listItem("r2", "rev-r2"),
    ]);
    const store = useRecipeStore();

    await store.loadRecipesFromApi();

    await vi.waitFor(() => expect(cache.get("r2")?.revision).toBe("rev-r2"));
    expect(recipeApi.get).toHaveBeenCalledTimes(1);
    expect(recipeApi.get).toHaveBeenCalledWith("r2");
    // Nie am Rezept der Liste (O16)
    for (const r of store.recipes) expect(r).not.toHaveProperty("revision");
  });

  it("nach erfolgreichem PUT trägt der Eintrag die Revision der Antwort, der nächste Prefetch holt nicht", async () => {
    const full = { ...withoutAmounts("r1"), recipe_name: "Neu" };
    vi.mocked(recipeApi.update).mockResolvedValue({
      ...detail("r1", "Neu"),
      revision: "rev-nach-put",
    });
    const store = useRecipeStore();
    store.recipes = [withoutAmounts("r1")];

    expect((await store.setRecipe(full)).status).toBe("saved");
    expect(cache.get("r1")?.revision).toBe("rev-nach-put");

    await store.prefetchRecipeDetails(new Map([["r1", "rev-nach-put"]]));
    expect(recipeApi.get).not.toHaveBeenCalled();
  });

  it("lokal gespeichert (vorgemerkt, ohne Antwort): kein Detail-Eintrag, also keine Revision zu neuem Inhalt", async () => {
    idb.pending = [{ recipe: withoutAmounts("lokal-1"), sub: "user-a" }];
    const store = useRecipeStore();
    store.recipes = [withoutAmounts("lokal-1")];
    store.pendingIds = ["lokal-1"];

    const result = await store.setRecipe({
      ...withoutAmounts("lokal-1"),
      recipe_name: "Neu",
    });

    expect(result).toEqual({ status: "local" });
    expect(writeRecipeDetail).not.toHaveBeenCalled();
    expect(cache.has("lokal-1")).toBe(false);
  });

  it("angelegtes Rezept: Detail mit Revision aus der POST-Antwort", async () => {
    vi.mocked(recipeApi.create).mockResolvedValue({
      ...detail("neu", "Apfelkuchen"),
      revision: "rev-post",
    });
    const store = useRecipeStore();

    const result = await store.appendRecipe({
      ...withoutAmounts("neu"),
      steps: [{ step: "Backen", section: "" }],
    });

    expect(result.status).toBe("created");
    expect(cache.get("neu")?.revision).toBe("rev-post");
  });
});

describe("W.38: Löschen während der Übertragung", () => {
  const entries = () => (idb.pending ?? []) as PendingCreate[];
  const other = () => ({ ...newRecipe(), recipe_uuid: "lokal-0" });

  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    session("valid");
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    vi.mocked(readPendingCreates).mockImplementation(async () =>
      structuredClone((idb.pending ?? []) as PendingCreate[]),
    );
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("vor seiner Anlage gelöscht (GET 404): kein DELETE, kein POST, kommt nicht zurück", async () => {
    idb.pending = [
      { recipe: other(), sub: "user-a" },
      { recipe: newRecipe(), sub: "user-a" },
    ];
    const store = useRecipeStore();
    store.recipes = [other(), newRecipe()];
    store.pendingIds = ["lokal-0", "lokal-1"];
    const first = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValueOnce(first.promise);
    vi.mocked(recipeApi.get).mockRejectedValue(new ApiError(404, ""));
    vi.mocked(recipeApi.delete).mockRejectedValue(new ApiError(404, ""));

    // Der Lauf hängt am ersten Rezept; das zweite wird gelöscht (GET 404,
    // entfernt, ohne DELETE)
    const transfer = store.transferPending();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalledTimes(1));
    expect(await store.deleteRecipe("lokal-1")).toEqual({ status: "deleted" });
    expect(entries().map((e) => e.recipe.recipe_uuid)).toEqual(["lokal-0"]);
    // Ein nachgesendetes DELETE würde jetzt scheitern
    vi.mocked(recipeApi.delete).mockRejectedValue(new ApiError(503, ""));
    first.resolve(detail("lokal-0"));
    await transfer;

    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(recipeApi.create).toHaveBeenCalledTimes(1);
    expect(vi.mocked(recipeApi.create).mock.calls[0][0]).toBe("lokal-0");
    vi.mocked(recipeApi.listAll).mockResolvedValue([listItem("lokal-0")]);
    await store.loadRecipesFromApi();
    expect(ids(store)).toEqual(["lokal-0"]);
  });

  it("während seiner Anlage gelöscht, DELETE der Übertragung scheitert: bleibt vorgemerkt", async () => {
    idb.pending = [{ recipe: newRecipe(), sub: "user-a" }];
    const store = useRecipeStore();
    store.recipes = [newRecipe()];
    store.pendingIds = ["lokal-1"];
    const created = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValueOnce(created.promise);
    vi.mocked(recipeApi.delete).mockRejectedValue(new ApiError(503, ""));

    const transfer = store.transferPending();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
    await store.deleteRecipe("lokal-1");
    created.resolve(detail("lokal-1"));
    await transfer;

    expect(recipeApi.delete).toHaveBeenCalledTimes(1);
    expect(entries()).toHaveLength(1);
    expect(entries()[0].deleted).toBe(true);
    // Der Server hat es; die Liste zeigt es trotzdem nicht
    vi.mocked(recipeApi.listAll).mockResolvedValue([listItem("lokal-1")]);
    await store.loadRecipesFromApi();
    expect(ids(store)).toEqual([]);
    // Die Übertragung wusste, dass es eigen ist: kein GET
    expect(recipeApi.get).not.toHaveBeenCalled();
    // Nächste Übertragung: Ersteller-Abgleich, DELETE erneut, erledigt
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));
    vi.mocked(recipeApi.delete).mockResolvedValue(undefined);
    await store.transferPending();
    expect(recipeApi.delete).toHaveBeenCalledTimes(2);
    expect(entries()).toEqual([]);
  });
});

describe("W.38: fremdes 409", () => {
  const entries = () => (idb.pending ?? []) as PendingCreate[];

  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    session("valid");
    idb.pending = [{ recipe: newRecipe(), sub: "user-a" }];
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    vi.mocked(readPendingCreates).mockImplementation(async () =>
      structuredClone((idb.pending ?? []) as PendingCreate[]),
    );
    vi.mocked(recipeApi.create).mockRejectedValue(new ApiError(409, ""));
    vi.mocked(recipeApi.get).mockResolvedValue(
      detail("lokal-1", "Fremd", "user-b"),
    );
    vi.mocked(recipeApi.delete).mockResolvedValue(undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("Admin: nach Bearbeitung weiter abgelehnt, keine neue Übertragung, Löschen ohne DELETE", async () => {
    const store = useRecipeStore();
    store.settings = { role: "admin" };
    store.userSub = "user-a";
    store.recipes = [newRecipe()];
    store.pendingIds = ["lokal-1"];

    await store.transferPending();
    expect(entries()[0]).toMatchObject({ rejected: 409, foreign: true });
    expect(store.localStatus("lokal-1")).toBe("rejected");

    const saved = await store.setRecipe({ ...newRecipe(), recipe_name: "Neu" });
    expect(saved).toEqual({ status: "local", stillRejected: true });
    expect(entries()[0]).toMatchObject({ rejected: 409, foreign: true });
    expect(entries()[0].recipe.recipe_name).toBe("Neu");
    expect(store.localStatus("lokal-1")).toBe("rejected");

    await store.transferPending();
    expect(recipeApi.create).toHaveBeenCalledTimes(1);

    expect(store.canDelete(store.recipes[0])).toBe(true);
    expect(await store.deleteRecipe("lokal-1")).toEqual({ status: "deleted" });
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(entries()).toEqual([]);
  });

  it("Altbestand rejected 409 ohne Feld: Bearbeitung hebt nicht auf, kein DELETE", async () => {
    idb.pending = [{ recipe: newRecipe(), sub: "user-a", rejected: 409 }];
    const store = useRecipeStore();
    store.recipes = [newRecipe()];
    store.pendingIds = ["lokal-1"];
    store.rejectedIds = ["lokal-1"];

    await store.setRecipe({ ...newRecipe(), recipe_name: "Neu" });
    expect(entries()[0].rejected).toBe(409);
    expect(store.localStatus("lokal-1")).toBe("rejected");

    await store.deleteRecipe("lokal-1");
    expect(recipeApi.delete).not.toHaveBeenCalled();
  });

  it("Admin löscht während der Übertragung, Server meldet fremdes 409: nie DELETE", async () => {
    const store = useRecipeStore();
    store.settings = { role: "admin" };
    store.recipes = [newRecipe()];
    store.pendingIds = ["lokal-1"];
    const conflict = deferred<RecipeDetail>();
    vi.mocked(recipeApi.create).mockReturnValueOnce(
      conflict.promise.then(() => Promise.reject(new ApiError(409, ""))),
    );

    const transfer = store.transferPending();
    await vi.waitFor(() => expect(recipeApi.create).toHaveBeenCalled());
    await store.deleteRecipe("lokal-1");
    conflict.resolve(detail("lokal-1"));
    await transfer;
    // Nächste Übertragung räumt die Löschung ohne DELETE ab
    await store.transferPending();

    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(entries()).toEqual([]);
  });
});

describe("W.41: Ersteller-Abgleich vor dem DELETE", () => {
  const entries = () => (idb.pending ?? []) as PendingCreate[];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(recipeApi.get).mockReset();
    vi.mocked(recipeApi.delete).mockReset();
    vi.mocked(recipeApi.delete).mockResolvedValue(undefined);
    setActivePinia(createPinia());
    session("valid");
    idb.pending = [{ recipe: newRecipe(), sub: "user-a" }];
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    vi.mocked(readPendingCreates).mockImplementation(async () =>
      structuredClone((idb.pending ?? []) as PendingCreate[]),
    );
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  function pendingStore(role: "editor" | "admin" = "editor") {
    const store = useRecipeStore();
    store.settings = { role };
    store.userSub = "user-a";
    store.recipes = [newRecipe()];
    store.pendingIds = ["lokal-1"];
    return store;
  }

  it("404: Eintrag entfernt, kein DELETE", async () => {
    const store = pendingStore();
    vi.mocked(recipeApi.get).mockRejectedValue(new ApiError(404, ""));

    expect(await store.deleteRecipe("lokal-1")).toEqual({ status: "deleted" });

    expect(recipeApi.get).toHaveBeenCalledWith("lokal-1");
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(entries()).toEqual([]);
  });

  it("eigener Ersteller (verlorene Antwort): DELETE", async () => {
    const store = pendingStore();
    vi.mocked(recipeApi.get).mockResolvedValue(detail("lokal-1"));

    await store.deleteRecipe("lokal-1");

    expect(recipeApi.delete).toHaveBeenCalledWith("lokal-1");
    expect(entries()).toEqual([]);
  });

  it("Admin, fremder Ersteller ohne Markierung: Eintrag entfernt, nie DELETE, fremdes Rezept bleibt sichtbar", async () => {
    const store = pendingStore("admin");
    vi.mocked(recipeApi.get).mockResolvedValue(
      detail("lokal-1", "Fremd", "user-b"),
    );

    expect(await store.deleteRecipe("lokal-1")).toEqual({ status: "deleted" });

    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(entries()).toEqual([]);
    // Das Serverrezept gehört einem anderen; ein neuer Abruf zeigt es
    vi.mocked(recipeApi.listAll).mockResolvedValue([listItem("lokal-1")]);
    await store.loadRecipesFromApi();
    expect(ids(store)).toEqual(["lokal-1"]);
  });

  it("Ausfall beim GET: Markierung bleibt, kein DELETE; nächste Übertragung prüft erneut", async () => {
    const store = pendingStore("admin");
    vi.mocked(recipeApi.get).mockRejectedValue(new ApiError(503, ""));

    await store.deleteRecipe("lokal-1");

    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(entries()).toHaveLength(1);
    expect(entries()[0].deleted).toBe(true);

    // Nächste Übertragung: Server erreichbar, ID fremd → nie DELETE
    vi.mocked(recipeApi.get).mockResolvedValue(
      detail("lokal-1", "Fremd", "user-b"),
    );
    await store.transferPending();
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(recipeApi.create).not.toHaveBeenCalled();
    expect(entries()).toEqual([]);
  });

  it("sonstiges 4xx beim GET (403): Eintrag entfernt, kein DELETE", async () => {
    const store = pendingStore("admin");
    vi.mocked(recipeApi.get).mockRejectedValue(new ApiError(403, ""));

    expect(await store.deleteRecipe("lokal-1")).toEqual({ status: "deleted" });

    expect(recipeApi.get).toHaveBeenCalledWith("lokal-1");
    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(entries()).toEqual([]);
  });

  it("ohne angemeldeten Nutzer nicht entscheidbar: Markierung bleibt", async () => {
    const store = pendingStore();
    vi.mocked(currentUserSub).mockResolvedValue(null);

    await store.deleteRecipe("lokal-1");

    expect(recipeApi.delete).not.toHaveBeenCalled();
    expect(entries()[0].deleted).toBe(true);
  });
});

describe("recipeStore.adoptLinkedImage (U.22)", () => {
  it("übernimmt Foto und leeren Link in Liste und Detail-Cache, Listenzeile bleibt Listenzeile", async () => {
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(recipeApi.adoptImage).mockResolvedValue({
      ...detail("r1", "Apfelkuchen", "USER-A", {
        imageurl: null,
        ingredients: [{ name: "Äpfel", amounts: [], section: "" }],
      }),
      first_image_id: "img-neu",
      updated_at: "2026-11-24T09:00:00Z",
    });
    const store = useRecipeStore();
    store.recipes = [
      listItemToRecipe({
        id: "r1",
        recipe_name: "Apfelkuchen",
        imageurl: "https://example.org/a.jpg",
        first_image_id: null,
      } as RecipeListItem),
    ];

    const { recipe: adopted, conflict } = await store.adoptLinkedImage("r1");

    expect(conflict).toBeNull();

    expect(recipeApi.adoptImage).toHaveBeenCalledWith("r1");
    expect(adopted).toMatchObject({
      first_image_id: "img-neu",
      imageurl: null,
    });
    expect(writeRecipeDetail).toHaveBeenCalledWith(
      expect.objectContaining({ recipe_uuid: "r1", first_image_id: "img-neu" }),
      "rev-r1",
    );
    expect(store.recipes[0]).toMatchObject({
      listOnly: true,
      first_image_id: "img-neu",
      lastUpdated: "2026-11-24T09:00:00Z",
    });
    expect(store.recipes[0].imageurl).toBeUndefined();
    expect(writeRecipes).toHaveBeenCalled();
  });

  it("409 (schon ein Foto, U.25): kein Fehler, Rezept neu geladen samt Foto", async () => {
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    vi.mocked(recipeApi.adoptImage).mockRejectedValue(
      new ApiError(409, '{"detail":"Rezept hat schon ein Foto."}'),
    );
    vi.mocked(recipeApi.get).mockResolvedValue({
      ...detail("r1", "Apfelkuchen", "USER-A", {
        imageurl: "https://example.org/a.jpg",
        ingredients: [{ name: "Äpfel", amounts: [], section: "" }],
      }),
      first_image_id: "img-alt",
    });
    const store = useRecipeStore();
    store.recipes = [
      listItemToRecipe({
        id: "r1",
        recipe_name: "Apfelkuchen",
        imageurl: "https://example.org/a.jpg",
        first_image_id: null,
      } as RecipeListItem),
    ];

    const { recipe, conflict } = await store.adoptLinkedImage("r1");

    expect(conflict?.status).toBe(409);
    expect(recipeApi.get).toHaveBeenCalledWith("r1");
    expect(recipe?.first_image_id).toBe("img-alt");
    expect(writeRecipeDetail).toHaveBeenCalledWith(
      expect.objectContaining({ recipe_uuid: "r1", first_image_id: "img-alt" }),
      "rev-r1",
    );
    expect(store.recipes[0]).toMatchObject({
      listOnly: true,
      first_image_id: "img-alt",
    });
  });

  it("409, Neuladen scheitert (offline): kein Fehler, Liste unverändert", async () => {
    vi.mocked(recipeApi.adoptImage).mockRejectedValue(
      new ApiError(409, '{"detail":"Rezept hat schon ein Foto."}'),
    );
    vi.mocked(recipeApi.get).mockRejectedValue(new OfflineError());
    const store = useRecipeStore();
    const row = {
      recipe_uuid: "r1",
      imageurl: "https://example.org/a.jpg",
    } as Recipe;
    store.recipes = [row];

    const { recipe, conflict } = await store.adoptLinkedImage("r1");

    expect(recipe).toBeNull();
    expect(conflict?.status).toBe(409);
    expect(store.recipes[0]).toEqual(row);
    expect(writeRecipes).not.toHaveBeenCalled();
  });

  it("Fehler: wirft, Liste und Cache unverändert", async () => {
    vi.mocked(recipeApi.adoptImage).mockRejectedValue(
      new ApiError(502, '{"detail":"Bild nicht erreichbar"}'),
    );
    const store = useRecipeStore();
    const row = {
      recipe_uuid: "r1",
      imageurl: "https://example.org/a.jpg",
    } as Recipe;
    store.recipes = [row];

    await expect(store.adoptLinkedImage("r1")).rejects.toBeInstanceOf(ApiError);
    expect(store.recipes[0]).toEqual(row);
    expect(writeRecipeDetail).not.toHaveBeenCalled();
    expect(writeRecipes).not.toHaveBeenCalled();
  });
});

describe("recipeStore.estimateNutrition (13.2)", () => {
  it("Detail-Cache mit der Revision der Antwort, Listenzeile bleibt Listenzeile", async () => {
    vi.mocked(writeRecipes).mockResolvedValue(undefined);
    const nutrition = {
      per_portion: { kcal: 400, protein_g: 1, fat_g: 1, carbs_g: 1 },
      portions: 4,
      items: [],
      basis: "b",
      model: "m",
      estimated_at: "2026-11-24T12:00:00+00:00",
      stale: false,
    };
    vi.mocked(recipeApi.estimateNutrition).mockResolvedValue({
      ...detail("r1", "Apfelkuchen", "USER-A", {
        ingredients: [{ name: "Äpfel", amounts: [], section: "" }],
        nutrition,
      }),
      updated_at: "2026-11-24T12:00:00Z",
    });
    const store = useRecipeStore();
    store.recipes = [
      listItemToRecipe({
        id: "r1",
        recipe_name: "Apfelkuchen",
        first_image_id: null,
      } as RecipeListItem),
    ];

    const recipe = await store.estimateNutrition("r1");

    expect(recipeApi.estimateNutrition).toHaveBeenCalledWith("r1");
    expect(recipe.nutrition).toEqual(nutrition);
    expect(writeRecipeDetail).toHaveBeenCalledWith(
      expect.objectContaining({ recipe_uuid: "r1", nutrition }),
      "rev-r1",
    );
    expect(store.recipes[0]).toMatchObject({
      listOnly: true,
      lastUpdated: "2026-11-24T12:00:00Z",
    });
    expect(store.recipes[0].nutrition).toBeUndefined();
  });

  it("Fehler: geworfen, nichts geschrieben", async () => {
    vi.mocked(recipeApi.estimateNutrition).mockRejectedValue(
      new ApiError(409, '{"detail":"Rezept wurde inzwischen geändert"}'),
    );
    const store = useRecipeStore();
    await expect(store.estimateNutrition("r1")).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(writeRecipeDetail).not.toHaveBeenCalled();
  });
});

describe("recipeStore: Single-Flights je Store (W.93)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Ein nicht abgewarteter Lauf eines früheren Stores (früherer Test) darf
  // den Aufruf eines neuen Stores nicht als Nachlauf aufnehmen (W.89)
  it("transferPending eines neuen Stores startet einen eigenen Lauf", async () => {
    setActivePinia(createPinia());
    const old = useRecipeStore();
    const hanging = deferred<void>();
    vi.spyOn(old, "transferPendingLocked").mockReturnValue(hanging.promise);
    const oldRun = old.transferPending();

    setActivePinia(createPinia());
    const store = useRecipeStore();
    const locked = vi
      .spyOn(store, "transferPendingLocked")
      .mockResolvedValue(undefined);
    expect(await store.transferPending()).toBe(true);
    expect(locked).toHaveBeenCalledTimes(1);

    // Im selben Store bleibt es beim Nachlauf
    const again = old.transferPending();
    hanging.resolve();
    expect(await oldRun).toBe(true);
    expect(await again).toBe(true);
    expect(old.transferPendingLocked).toHaveBeenCalledTimes(2);
  });

  it("loadAll eines neuen Stores startet einen eigenen Lauf", async () => {
    setActivePinia(createPinia());
    const old = useRecipeStore();
    const hanging = deferred<void>();
    vi.spyOn(old, "loadAllOnce").mockReturnValue(hanging.promise);
    const oldRun = old.loadAll();

    setActivePinia(createPinia());
    const store = useRecipeStore();
    const once = vi.spyOn(store, "loadAllOnce").mockResolvedValue(undefined);
    await store.loadAll();
    expect(once).toHaveBeenCalledTimes(1);

    hanging.resolve();
    await oldRun;
  });
});
