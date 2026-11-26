import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// IndexedDB als Map (wie imageUploads.spec.ts)
const idb = vi.hoisted(() => new Map<string, unknown>());
vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => structuredClone(idb.get(key))),
  set: vi.fn(async (key: string, value: unknown) => {
    idb.set(key, structuredClone(value));
  }),
  del: vi.fn(async (key: string) => {
    idb.delete(key);
  }),
  keys: vi.fn(async () => [...idb.keys()]),
  update: vi.fn(async (key: string, fn: (old: unknown) => unknown) => {
    idb.set(key, structuredClone(fn(structuredClone(idb.get(key)))));
  }),
}));
vi.mock("@/js/offlineCache", () => ({
  readPendingCreates: vi.fn(async () => []),
  // Wie das Original über die (gemockte) idb-keyval
  listRecipeDetailIds: vi.fn(async () => {
    const { keys } = await import("idb-keyval");
    return (await keys())
      .filter((k) => typeof k === "string" && k.startsWith("recipe:"))
      .map((k) => (k as string).slice("recipe:".length));
  }),
  deleteRecipeDetail: vi.fn(async (uuid: string) => {
    const { del } = await import("idb-keyval");
    await del(`recipe:${uuid}`);
  }),
}));
vi.mock("@/store/pendingDeletes", () => ({
  heldDeletions: vi.fn(async () => new Set<string>()),
}));
vi.mock("@/store/serverCreator", () => ({
  serverCreator: vi.fn(async () => "own"),
}));
vi.mock("@/api/favorites", () => ({ favoritesApi: {} }));
vi.mock("@/store/pendingCreates", () => ({
  isForeign: (e: { foreign?: boolean; rejected?: number }) =>
    e.foreign === true || e.rejected === 409,
}));

import { keys } from "idb-keyval";
import { readPendingCreates, type PendingCreate } from "@/js/offlineCache";
import { heldDeletions } from "@/store/pendingDeletes";
import { serverCreator } from "@/store/serverCreator";
import type { PendingUpdate } from "@/store/pendingUpdates";
import type { Recipe } from "@/types/recipe";
import {
  cleanupIdb,
  DRAFT_IMAGE_MIN_AGE_MS,
  resetIdbCleanup,
  scheduleIdbCleanup,
  type CleanupContext,
} from "@/store/idbCleanup";

const NOW = 1_800_000_000_000;
const OLD = NOW - DRAFT_IMAGE_MIN_AGE_MS - 1;
const photo = { type: "image/jpeg", data: new ArrayBuffer(1) };

function putDraftImages(sub: string, uuid: string, savedAt?: number) {
  idb.set(`draftImages:${sub}:${uuid}`, { sub, uuid, savedAt, photo });
}
function putUpload(sub: string, uuid: string) {
  idb.set(`imageUploads:${sub}:${uuid}`, { sub, uuid, photo });
}
function pending(uuid: string, extra: Partial<PendingCreate> = {}) {
  return { recipe: { recipe_uuid: uuid }, sub: "user-a", ...extra };
}
const ctx = (recipeIds: string[] = [], listFromApi = true): CleanupContext => ({
  sub: "user-a",
  listFromApi,
  recipeIds: () => recipeIds,
});
const stored = () => [...idb.keys()].sort();

beforeEach(() => {
  vi.resetAllMocks();
  idb.clear();
  localStorage.clear();
  resetIdbCleanup();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("cleanupIdb: Entwurfsfotos", () => {
  it("verwaistes Foto wird entfernt, Foto mit Entwurf bleibt", async () => {
    putDraftImages("user-a", "orphan", OLD);
    putDraftImages("user-a", "no-time"); // vor W.53 ohne Zeitpunkt
    putDraftImages("user-a", "with-draft", OLD);
    putDraftImages("user-a", "legacy-draft", OLD);
    putDraftImages("user-a", "young", NOW - 60_000); // anderer Tab schreibt
    localStorage.setItem("draft:user-a:with-draft", "{}");
    localStorage.setItem("draft:legacy-draft", "{}");

    const report = await cleanupIdb(ctx(), { now: NOW });

    expect(report.draftImages).toBe(2);
    expect(stored()).toEqual([
      "draftImages:user-a:legacy-draft",
      "draftImages:user-a:with-draft",
      "draftImages:user-a:young",
    ]);
  });

  it("Entwurf eines fremden Nutzers zählt nicht, seine Fotos bleiben", async () => {
    putDraftImages("user-a", "r1", OLD);
    putDraftImages("user-b", "r1", OLD);
    localStorage.setItem("draft:user-b:r1", "{}");

    await cleanupIdb(ctx(), { now: NOW });

    expect(stored()).toEqual(["draftImages:user-b:r1"]);
  });
});

describe("cleanupIdb: Basis des Entwurfs (12.4, draftBase:)", () => {
  const putBase = (sub: string, uuid: string, savedAt?: number) =>
    idb.set(`draftBase:${sub}:${uuid}`, {
      sub,
      uuid,
      savedAt,
      revision: `rev-${uuid}`,
      recipe: { recipe_uuid: uuid },
    });

  it("verwaiste Basis entfällt; mit Entwurf, jung oder fremd bleibt sie", async () => {
    putBase("user-a", "orphan", OLD);
    putBase("user-a", "with-draft", OLD);
    putBase("user-a", "legacy-draft", OLD);
    putBase("user-a", "young", NOW - 60_000); // anderer Tab schreibt
    putBase("user-b", "other-user", OLD);
    localStorage.setItem("draft:user-a:with-draft", "{}");
    localStorage.setItem("draft:legacy-draft", "{}");

    const report = await cleanupIdb(ctx([], false), { now: NOW });

    expect(report.draftBases).toBe(1);
    expect(stored()).toEqual([
      "draftBase:user-a:legacy-draft",
      "draftBase:user-a:with-draft",
      "draftBase:user-a:young",
      "draftBase:user-b:other-user",
    ]);
  });
});

describe("cleanupIdb: Upload-Vormerkung", () => {
  it("verwaiste Vormerkung wird entfernt, vorgemerktes Rezept bleibt", async () => {
    putUpload("user-a", "listed");
    putUpload("user-a", "pending");
    putUpload("user-a", "pending-other-user");
    putUpload("user-a", "held");
    putUpload("user-a", "deleted");
    putUpload("user-a", "foreign-id");
    putUpload("user-a", "gone");
    putUpload("user-a", "on-server");
    putUpload("user-a", "outage");
    vi.mocked(readPendingCreates).mockResolvedValue([
      pending("pending"),
      pending("pending-other-user", { sub: "user-b" }),
      pending("deleted", { deleted: true }),
      pending("foreign-id", { rejected: 409 }),
    ] as PendingCreate[]);
    vi.mocked(heldDeletions).mockResolvedValue(new Set(["held"]));
    vi.mocked(serverCreator).mockImplementation(async (uuid) => {
      if (uuid === "outage") throw new Error("offline");
      return uuid === "gone" ? "missing" : "own";
    });

    const report = await cleanupIdb(ctx(["listed"]), { now: NOW });

    expect(report.uploads).toBe(3);
    expect(stored()).toEqual([
      "imageUploads:user-a:held",
      "imageUploads:user-a:listed",
      "imageUploads:user-a:on-server",
      "imageUploads:user-a:outage",
      "imageUploads:user-a:pending",
      "imageUploads:user-a:pending-other-user",
    ]);
    // Bekannte Rezepte kosten keine Rückfrage beim Server
    expect(
      vi
        .mocked(serverCreator)
        .mock.calls.map((c) => c[0])
        .sort(),
    ).toEqual(["gone", "on-server", "outage"]);
  });

  it("Rennen: währenddessen lokal angelegtes Rezept behält seine Fotos", async () => {
    // Ein anderer Tab legt offline an, direkt nachdem das Aufräumen die
    // Vormerkung gelesen hat: erst addPending, dann queueImageUploads
    const pendingNow: PendingCreate[] = [];
    vi.mocked(readPendingCreates).mockImplementation(async () => {
      const snapshot = [...pendingNow];
      pendingNow.push(pending("new-offline") as PendingCreate);
      putUpload("user-a", "new-offline");
      return snapshot;
    });
    vi.mocked(serverCreator).mockResolvedValue("missing"); // noch nicht übertragen

    const report = await cleanupIdb(ctx(), { now: NOW });

    expect(report.uploads).toBe(0);
    expect(stored()).toEqual(["imageUploads:user-a:new-offline"]);
  });

  it("löscht den gefundenen Schlüssel, auch wenn der sub anders geschrieben ist", async () => {
    const sub = "AAAA-bbbb";
    idb.set(`imageUploads:${sub}:gone`, { sub, uuid: "gone", photo });
    idb.set(`draftImages:${sub}:orphan`, { sub, uuid: "orphan", photo });
    vi.mocked(serverCreator).mockResolvedValue("missing");

    const report = await cleanupIdb(
      { sub: "aaaabbbb", listFromApi: true, recipeIds: () => [] },
      { now: NOW },
    );

    expect(report).toEqual({
      draftImages: 1,
      draftBases: 0,
      uploads: 1,
      favorites: 0,
      updates: 0,
      details: 0,
    });
    expect(stored()).toEqual([]);
  });

  it("ohne Liste aus der API bleibt die Upload-Vormerkung unberührt", async () => {
    putUpload("user-a", "gone");
    vi.mocked(serverCreator).mockResolvedValue("missing");

    await cleanupIdb(ctx([], false), { now: NOW });

    expect(stored()).toEqual(["imageUploads:user-a:gone"]);
    expect(serverCreator).not.toHaveBeenCalled();
  });

  it("fremder Nutzer bleibt unberührt", async () => {
    putUpload("user-b", "gone");
    putDraftImages("user-b", "orphan", OLD);
    vi.mocked(serverCreator).mockResolvedValue("missing");

    const report = await cleanupIdb(ctx(), { now: NOW });

    expect(report).toEqual({
      draftImages: 0,
      draftBases: 0,
      uploads: 0,
      favorites: 0,
      updates: 0,
      details: 0,
    });
    expect(stored()).toEqual([
      "draftImages:user-b:orphan",
      "imageUploads:user-b:gone",
    ]);
  });
});

describe("cleanupIdb: Favoriten-Vormerkung (W.54)", () => {
  const fav = (uuid: string, sub = "user-a") => ({ uuid, sub, action: "add" });
  const favorites = () =>
    ((idb.get("pendingFavorites") ?? []) as { uuid: string; sub: string }[])
      .map((e) => `${e.sub}:${e.uuid}`)
      .sort();

  it("Rezept, das der Server nicht kennt, entfällt; bekannte und fremde bleiben", async () => {
    idb.set("pendingFavorites", [
      fav("listed"),
      fav("pending"),
      fav("held"),
      fav("deleted"),
      fav("gone"),
      fav("on-server"),
      fav("outage"),
      fav("gone", "user-b"),
    ]);
    vi.mocked(readPendingCreates).mockResolvedValue([
      pending("pending"),
      pending("deleted", { deleted: true }),
    ] as PendingCreate[]);
    vi.mocked(heldDeletions).mockResolvedValue(new Set(["held"]));
    vi.mocked(serverCreator).mockImplementation(async (uuid) => {
      if (uuid === "outage") throw new Error("offline");
      return uuid === "gone" ? "missing" : "own";
    });

    const report = await cleanupIdb(ctx(["listed"]), { now: NOW });

    expect(report.favorites).toBe(2);
    expect(favorites()).toEqual([
      "user-a:held",
      "user-a:listed",
      "user-a:on-server",
      "user-a:outage",
      "user-a:pending",
      "user-b:gone",
    ]);
  });

  it("ohne Liste aus der API oder mit unlesbarer Vormerkung bleibt alles", async () => {
    idb.set("pendingFavorites", [fav("gone")]);
    vi.mocked(serverCreator).mockResolvedValue("missing");

    await cleanupIdb(ctx([], false), { now: NOW });
    vi.mocked(readPendingCreates).mockRejectedValue(new Error("IDB"));
    await cleanupIdb(ctx(), { now: NOW });

    expect(favorites()).toEqual(["user-a:gone"]);
  });
});

describe("cleanupIdb: Detail-Cache (12.3)", () => {
  const putDetail = (uuid: string) =>
    idb.set(`recipe:${uuid}`, {
      recipe: { recipe_uuid: uuid },
      revision: `rev-${uuid}`,
    });
  const details = () =>
    stored()
      .filter((k) => k.startsWith("recipe:"))
      .map((k) => k.slice("recipe:".length));

  it("verwaistes Detail entfällt; Liste, Vormerkungen, Entwürfe und Fotos halten es", async () => {
    for (const uuid of [
      "listed",
      "pending",
      "pending-other-user",
      "held",
      "deleted",
      "draft-other-user",
      "draft-images",
      "upload-other-user",
      "gone",
      "on-server",
      "outage",
    ]) {
      putDetail(uuid);
    }
    vi.mocked(readPendingCreates).mockResolvedValue([
      pending("pending"),
      pending("pending-other-user", { sub: "user-b" }),
      pending("deleted", { deleted: true }),
    ] as PendingCreate[]);
    vi.mocked(heldDeletions).mockResolvedValue(new Set(["held"]));
    localStorage.setItem("draft:user-b:draft-other-user", "{}");
    putDraftImages("user-a", "draft-images", NOW - 60_000);
    putUpload("user-b", "upload-other-user");
    vi.mocked(serverCreator).mockImplementation(async (uuid) => {
      if (uuid === "outage") throw new Error("offline");
      return uuid === "gone" ? "missing" : "own";
    });

    const report = await cleanupIdb(ctx(["listed"]), { now: NOW });

    expect(report.details).toBe(2);
    expect(details()).toEqual([
      "draft-images",
      "draft-other-user",
      "held",
      "listed",
      "on-server",
      "outage",
      "pending",
      "pending-other-user",
      "upload-other-user",
    ]);
  });

  it("nur nach einer Liste aus der API (Liste aus dem Cache räumt nie auf)", async () => {
    putDetail("gone");
    vi.mocked(serverCreator).mockResolvedValue("missing");

    const report = await cleanupIdb(ctx([], false), { now: NOW });

    expect(report.details).toBe(0);
    expect(details()).toEqual(["gone"]);
    expect(serverCreator).not.toHaveBeenCalled();
  });

  it("Vormerkung nicht lesbar: alle Details bleiben", async () => {
    putDetail("maybe-pending");
    vi.mocked(readPendingCreates).mockRejectedValue(new Error("IDB"));
    vi.mocked(serverCreator).mockResolvedValue("missing");

    await cleanupIdb(ctx(), { now: NOW });

    expect(details()).toEqual(["maybe-pending"]);
  });
});

describe("cleanupIdb: vorgemerkte Änderungen (12.5)", () => {
  const update = (
    uuid: string,
    extra: Partial<PendingUpdate> = {},
  ): PendingUpdate => ({
    sub: "user-a",
    recipe: { recipe_uuid: uuid } as Recipe,
    base: { recipe_uuid: uuid } as Recipe,
    baseRevision: `rev-${uuid}`,
    changeId: `c-${uuid}`,
    sentChangeIds: [],
    queuedAt: 1,
    ...extra,
  });
  const updates = () =>
    ((idb.get("pendingUpdates") ?? []) as PendingUpdate[])
      .map((e) => `${e.sub}:${e.recipe.recipe_uuid}:${e.state ?? "offen"}`)
      .sort();

  it("offene Änderung, auch `gone`, hält Upload-Vormerkung, Favorit und Detail", async () => {
    idb.set("pendingUpdates", [
      update("changed"),
      update("gone", { state: "gone" }),
      update("conflict-other-user", { sub: "user-b", state: "conflict" }),
    ]);
    for (const uuid of ["changed", "gone", "conflict-other-user"]) {
      putUpload("user-a", uuid);
      idb.set(`recipe:${uuid}`, { recipe: { recipe_uuid: uuid } });
    }
    idb.set("pendingFavorites", [
      { uuid: "gone", sub: "user-a", action: "add" },
    ]);
    // Der Server kennt keines der Rezepte
    vi.mocked(serverCreator).mockResolvedValue("missing");

    const report = await cleanupIdb(ctx(), { now: NOW });

    expect(report.uploads).toBe(0);
    expect(report.favorites).toBe(0);
    expect(report.details).toBe(0);
    expect(stored()).toEqual([
      "imageUploads:user-a:changed",
      "imageUploads:user-a:conflict-other-user",
      "imageUploads:user-a:gone",
      "pendingFavorites",
      "pendingUpdates",
      "recipe:changed",
      "recipe:conflict-other-user",
      "recipe:gone",
    ]);
    // Die eigene offene Änderung selbst ist verwaist (Server kennt es
    // nicht): `gone`, Inhalt bleibt (PO 2026-11-24)
    expect(updates()).toEqual([
      "user-a:changed:gone",
      "user-a:gone:gone",
      "user-b:conflict-other-user:conflict",
    ]);
    expect(
      (idb.get("pendingUpdates") as PendingUpdate[])[0].recipe.recipe_uuid,
    ).toBe("changed");
  });

  it("verwaiste Änderung wird `gone` statt gelöscht, Inhalt bleibt; bekannte und fremde unberührt", async () => {
    idb.set("pendingUpdates", [
      update("listed"),
      update("held", { state: "rejected", status: 403 }),
      update("orphan", { state: "conflict" }),
      update("gone", { state: "gone" }),
      update("on-server"),
      update("outage"),
      update("orphan", { sub: "user-b" }),
    ]);
    vi.mocked(heldDeletions).mockResolvedValue(new Set(["held"]));
    vi.mocked(serverCreator).mockImplementation(async (uuid) => {
      if (uuid === "outage") throw new Error("offline");
      return uuid === "on-server" ? "own" : "missing";
    });

    const report = await cleanupIdb(ctx(["listed"]), { now: NOW });

    expect(report.updates).toBe(1);
    expect(updates()).toEqual([
      "user-a:gone:gone",
      "user-a:held:rejected",
      "user-a:listed:offen",
      "user-a:on-server:offen",
      "user-a:orphan:gone",
      "user-a:outage:offen",
      "user-b:orphan:offen",
    ]);
    const orphan = (idb.get("pendingUpdates") as PendingUpdate[]).find(
      (e) => e.sub === "user-a" && e.recipe.recipe_uuid === "orphan",
    )!;
    expect(orphan.recipe).toEqual({ recipe_uuid: "orphan" });
    expect(orphan.server).toBeUndefined();
    // `gone` fragt den Server gar nicht erst
    expect(
      vi
        .mocked(serverCreator)
        .mock.calls.map((c) => c[0])
        .sort(),
    ).toEqual(["on-server", "orphan", "outage"]);

    // Zweiter Lauf: schon `gone`, nichts Neues, kein Löschen
    expect((await cleanupIdb(ctx(["listed"]), { now: NOW })).updates).toBe(0);
    expect(updates()).toHaveLength(7);
  });

  it("nur nach einer Liste aus der API; unlesbare Änderungen halten alles", async () => {
    idb.set("pendingUpdates", [update("orphan")]);
    vi.mocked(serverCreator).mockResolvedValue("missing");

    await cleanupIdb(ctx([], false), { now: NOW });
    expect(updates()).toEqual(["user-a:orphan:offen"]);

    // Lesefehler der Änderungen: Upload-Vormerkung bleibt
    idb.set("pendingUpdates", "kaputt");
    putUpload("user-a", "maybe-changed");
    const { get } = await import("idb-keyval");
    vi.mocked(get).mockImplementation(async (key) => {
      if (key === "pendingUpdates") throw new Error("IDB");
      return structuredClone(idb.get(key as string));
    });
    await cleanupIdb(ctx(), { now: NOW });
    expect(stored()).toContain("imageUploads:user-a:maybe-changed");
  });
});

describe("cleanupIdb: Altbestand und Fehler", () => {
  it("recipe_pictures wird gelöscht", async () => {
    idb.set("recipe_pictures", { r1: [] });
    await cleanupIdb(ctx(), { now: NOW });
    expect(idb.has("recipe_pictures")).toBe(false);
  });

  it("ein IDB-Fehler beim Aufräumen bleibt still", async () => {
    putDraftImages("user-a", "orphan", OLD);
    vi.mocked(keys).mockRejectedValue(new Error("IDB gesperrt"));

    await expect(cleanupIdb(ctx(), { now: NOW })).resolves.toEqual({
      draftImages: 0,
      draftBases: 0,
      uploads: 0,
      favorites: 0,
      updates: 0,
      details: 0,
    });
    expect(idb.has("draftImages:user-a:orphan")).toBe(true);
  });

  it("Vormerkung nicht lesbar: keine Upload-Vormerkung wird gelöscht", async () => {
    putUpload("user-a", "maybe-pending");
    vi.mocked(readPendingCreates).mockRejectedValue(new Error("IDB"));
    vi.mocked(serverCreator).mockResolvedValue("missing");

    await cleanupIdb(ctx(), { now: NOW });

    expect(stored()).toEqual(["imageUploads:user-a:maybe-pending"]);
  });
});

describe("scheduleIdbCleanup", () => {
  it("im Leerlauf, je Teil einmal je Seitenaufruf; Upload-Teil erst mit Liste aus der API", async () => {
    const idle = vi.fn((fn: () => void) => fn());
    vi.stubGlobal("requestIdleCallback", idle);
    putUpload("user-a", "gone");
    vi.mocked(serverCreator).mockResolvedValue("missing");

    // Start offline: nur Altbestand und Entwurfsfotos
    await scheduleIdbCleanup(ctx([], false));
    expect(idle).toHaveBeenCalledTimes(1);
    expect(idb.has("imageUploads:user-a:gone")).toBe(true);

    // Später mit Liste aus der API: nur noch die Upload-Vormerkung
    await scheduleIdbCleanup(ctx([], true));
    expect(idb.has("imageUploads:user-a:gone")).toBe(false);

    expect(scheduleIdbCleanup(ctx([], true))).toBeNull();
    expect(idle).toHaveBeenCalledTimes(2);
  });
});
