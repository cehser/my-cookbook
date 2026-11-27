import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// IndexedDB als Map; `update` liest und schreibt in einem Zug
const idb = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  failKeys: false,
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
  keys: vi.fn(async () => {
    if (idb.failKeys) throw new Error("IDB nicht verfügbar");
    return [...idb.data.keys()];
  }),
  update: vi.fn(async (k: string, fn: (old: unknown) => unknown) => {
    idb.data.set(k, structuredClone(fn(structuredClone(idb.data.get(k)))));
  }),
}));
vi.mock("@/auth/userManager", () => ({
  currentUserSub: vi.fn(async () => "user-a"),
}));
vi.mock("@/auth/session", () => ({
  currentUserSub: vi.fn(async () => "user-a"),
}));

import { clearUserData, unlockUserData } from "@/js/offlineCache";
import { pendingSummaryOf, readPendingSummary } from "@/store/pendingSummary";

const recipe = (uuid: string) => ({
  recipe_uuid: uuid,
  recipe_name: uuid,
  ingredients: [],
  steps: [],
});

const update = (sub: string, uuid: string, state?: string) => ({
  sub,
  recipe: recipe(uuid),
  base: recipe(uuid),
  baseRevision: "r1",
  changeId: "c1",
  sentChangeIds: [],
  queuedAt: 1,
  ...(state ? { state } : {}),
});

/** Je Art ein Eintrag für `user-a` (in anderer Schreibweise) und `user-b`. */
function fill() {
  // Ersteller-Abgleich über `sameUser` (klein, ohne Bindestriche)
  const a = "USER-A";
  idb.data.set("pendingCreates", [
    { sub: a, recipe: recipe("c-1") },
    { sub: "user-b", recipe: recipe("c-2") },
  ]);
  idb.data.set("pendingUpdates", [
    update(a, "u-1", "conflict"),
    update("user-b", "u-2"),
  ]);
  idb.data.set(`imageUploads:${a}:p-1`, { sub: a, uuid: "p-1", photo: null });
  idb.data.set("imageUploads:user-b:p-2", {
    sub: "user-b",
    uuid: "p-2",
    photo: null,
  });
  idb.data.set("pendingFavorites", [
    { sub: a, uuid: "f-1", action: "add" },
    { sub: "user-b", uuid: "f-2", action: "remove" },
  ]);
  idb.data.set("pendingDeletes", [
    { sub: a, uuid: "d-1", dueAt: 1 },
    { sub: "user-b", uuid: "d-2", dueAt: 1 },
  ]);
}

describe("pendingSummary (12.9)", () => {
  beforeEach(() => {
    idb.data.clear();
    idb.failKeys = false;
  });
  afterEach(() => {
    unlockUserData();
    vi.restoreAllMocks();
  });

  it("zählt je Art einmal, fremden sub nicht", async () => {
    fill();
    expect(await readPendingSummary("user-a")).toEqual({
      creates: 1,
      updates: 1,
      uploads: 1,
      favorites: 1,
      deletes: 1,
      total: 5,
    });
  });

  it("ohne Vormerkungen 0", async () => {
    expect((await readPendingSummary("user-a")).total).toBe(0);
  });

  it("Upload-Vormerkungen nur über die Schlüssel, ohne Einträge samt Fotos zu lesen", async () => {
    fill();
    const { get } = await import("idb-keyval");
    vi.mocked(get).mockClear();
    expect((await readPendingSummary("user-a")).uploads).toBe(1);
    const read = vi.mocked(get).mock.calls.map(([k]) => String(k));
    expect(read.filter((k) => k.startsWith("imageUploads:"))).toEqual([]);
  });

  it("nicht lesbar bzw. ohne sub: null mit Warnung", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    idb.failKeys = true;
    expect(await pendingSummaryOf("user-a")).toBeNull();
    expect(await pendingSummaryOf(null)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("Einträge bleiben nach dem Abmelden (clearUserData) beim sub", async () => {
    fill();
    const before = structuredClone([...idb.data.entries()]);
    await clearUserData();
    expect([...idb.data.entries()]).toEqual(before);
    expect((await readPendingSummary("user-a")).total).toBe(5);
  });
});
