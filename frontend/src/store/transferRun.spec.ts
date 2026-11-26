import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/store/pendingCreates", () => ({
  readPending: vi.fn(async () => ({ pending: [], deleted: new Set() })),
  listPending: vi.fn(async () => []),
}));
vi.mock("@/store/createTransfer", () => ({
  transferPending: vi.fn(async () => ({
    transferred: 0,
    rejected: [],
    updateRejected: [],
  })),
}));
vi.mock("@/store/pendingDeletes", () => ({
  heldDeletions: vi.fn(async () => new Set()),
}));
vi.mock("@/store/pendingFavorites", () => ({
  transferFavorites: vi.fn(async () => undefined),
}));
vi.mock("@/store/pendingUpdates", () => ({
  readPendingUpdates: vi.fn(async () => []),
}));
vi.mock("@/store/updateTransfer", () => ({
  transferUpdates: vi.fn(async () => ({
    transferred: 0,
    rejected: 0,
    conflicts: 0,
    gone: 0,
  })),
}));
vi.mock("@/store/imageUploads", () => ({
  uploadQueuedImages: vi.fn(async () => ({
    uploaded: 0,
    dropped: 0,
    remaining: 0,
  })),
}));

import {
  listPending,
  readPending,
  type PendingState,
} from "@/store/pendingCreates";
import { transferPending } from "@/store/createTransfer";
import { transferFavorites } from "@/store/pendingFavorites";
import { heldDeletions } from "@/store/pendingDeletes";
import { readPendingUpdates } from "@/store/pendingUpdates";
import { transferUpdates } from "@/store/updateTransfer";
import type { PendingUpdate } from "@/store/pendingUpdates";
import { uploadQueuedImages } from "@/store/imageUploads";
import {
  runTransfer,
  transferOwnFavorites,
  transferOwnUpdates,
  uploadOwnImages,
  waitingRecipes,
  type TransferHost,
} from "@/store/transferRun";
import type { PendingCreate } from "@/js/offlineCache";

function pendingState(pending: string[], deleted: string[]): PendingState {
  return {
    pending: pending.map(
      (uuid) => ({ recipe: { recipe_uuid: uuid } }) as PendingCreate,
    ),
    deleted: new Set(deleted),
  };
}

function fakeHost(calls: string[]): TransferHost {
  return {
    flushDueDeletes: vi.fn(async () => {
      calls.push("deletes");
    }),
    onCreated: vi.fn(),
    onTransferReport: vi.fn(),
    notePending: vi.fn(),
    transferUpdates: vi.fn(async () => {
      calls.push("updates");
    }),
    transferFavorites: vi.fn(async () => {
      calls.push("favorites");
    }),
    uploadQueuedImages: vi.fn(async () => {
      calls.push("uploads");
      return { uploaded: 0, dropped: 0, remaining: 0 };
    }),
    onImageUploadReport: vi.fn(),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("waitingRecipes", () => {
  it("vorgemerkte und gelöschte Rezepte, dazu die zusätzlichen IDs", async () => {
    vi.mocked(readPending).mockResolvedValue(pendingState(["p1"], ["d1"]));
    expect(await waitingRecipes(() => ["x1"])).toEqual(
      new Set(["d1", "p1", "x1"]),
    );
    expect(await waitingRecipes()).toEqual(new Set(["d1", "p1"]));
  });

  it("fragt die zusätzlichen IDs erst nach dem Lesen der Vormerkung ab", async () => {
    let ids = ["alt"];
    vi.mocked(readPending).mockImplementation(async () => {
      ids = ["neu"];
      return pendingState([], []);
    });
    expect(await waitingRecipes(() => ids)).toEqual(new Set(["neu"]));
  });
});

describe("transferOwnFavorites und uploadOwnImages", () => {
  it("Favoriten warten zusätzlich auf die Vormerk-IDs, Fotos auf offene Änderungen (12.6)", async () => {
    vi.mocked(readPending).mockResolvedValue(pendingState(["p1"], ["d1"]));
    vi.mocked(readPendingUpdates).mockResolvedValue([
      { recipe: { recipe_uuid: "u1" }, state: "conflict" } as PendingUpdate,
    ]);
    vi.mocked(uploadQueuedImages).mockResolvedValue({
      uploaded: 1,
      dropped: 0,
      remaining: 0,
    });
    await transferOwnFavorites("user-a", () => ["s1"]);
    expect(transferFavorites).toHaveBeenCalledExactlyOnceWith(
      "user-a",
      new Set(["d1", "p1", "s1"]),
    );
    const report = await uploadOwnImages("user-a", undefined);
    expect(report.uploaded).toBe(1);
    expect(vi.mocked(uploadQueuedImages).mock.calls[0][0].skip).toEqual(
      new Set(["d1", "p1", "u1"]),
    );
  });

  it("Änderungen nicht lesbar: keine Fotos (Upload erst nach dem PUT, 12.6)", async () => {
    vi.mocked(readPendingUpdates).mockRejectedValue(new Error("IDB"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await uploadOwnImages("user-a", undefined)).toEqual({
      uploaded: 0,
      dropped: 0,
      remaining: 0,
    });
    expect(uploadQueuedImages).not.toHaveBeenCalled();
  });

  it("ohne `sub` nichts; Fehler bleiben still", async () => {
    await transferOwnFavorites(null, () => []);
    expect(await uploadOwnImages(null, undefined)).toEqual({
      uploaded: 0,
      dropped: 0,
      remaining: 0,
    });
    expect(readPending).not.toHaveBeenCalled();

    vi.mocked(readPending).mockResolvedValue(pendingState([], []));
    vi.mocked(transferFavorites).mockRejectedValue(new Error("offline"));
    vi.mocked(uploadQueuedImages).mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(transferOwnFavorites("user-a", () => [])).resolves.toBe(
      undefined,
    );
    expect((await uploadOwnImages("user-a", undefined)).dropped).toBe(0);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("transferOwnUpdates (12.5)", () => {
  const handlers = { onServerVersion: vi.fn(), onForbidden: vi.fn() };

  it("ohne die zum Löschen vorgemerkten; ohne `sub` nichts; Fehler still", async () => {
    vi.mocked(heldDeletions).mockResolvedValue(new Set(["h1"]));
    await transferOwnUpdates("user-a", handlers);
    expect(transferUpdates).toHaveBeenCalledExactlyOnceWith("user-a", {
      ...handlers,
      held: new Set(["h1"]),
    });

    vi.mocked(transferUpdates).mockClear();
    expect(await transferOwnUpdates(null, handlers)).toBeNull();
    expect(transferUpdates).not.toHaveBeenCalled();

    vi.mocked(transferUpdates).mockRejectedValue(new Error("IDB"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await transferOwnUpdates("user-a", handlers)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe("runTransfer", () => {
  it("Reihenfolge Löschungen, Anlagen, Änderungen, Favoriten, Fotos; ohne Ergebnis keine Berichte", async () => {
    const calls: string[] = [];
    vi.mocked(transferPending).mockImplementation(async () => {
      calls.push("creates");
      return { transferred: 0, rejected: [], updateRejected: [] };
    });
    const host = fakeHost(calls);
    await runTransfer(host);
    expect(calls).toEqual([
      "deletes",
      "creates",
      "updates",
      "favorites",
      "uploads",
    ]);
    expect(host.onTransferReport).not.toHaveBeenCalled();
    expect(host.notePending).not.toHaveBeenCalled();
    expect(host.onImageUploadReport).not.toHaveBeenCalled();
  });

  it("Ablehnung: Bericht und Vormerk-IDs; verworfene Fotos: Bericht als Kopie", async () => {
    const report = {
      transferred: 0,
      rejected: [{ recipe_name: "Kuchen", error: new Error("400") }],
      updateRejected: [],
    };
    vi.mocked(transferPending).mockResolvedValue(report);
    const pending = pendingState(["p1"], []).pending;
    vi.mocked(listPending).mockResolvedValue(pending);
    const host = fakeHost([]);
    const uploads = { uploaded: 0, dropped: 2, remaining: 1 };
    vi.mocked(host.uploadQueuedImages).mockResolvedValue(uploads);

    await runTransfer(host);
    expect(host.onTransferReport).toHaveBeenCalledExactlyOnceWith(report);
    expect(host.notePending).toHaveBeenCalledExactlyOnceWith(pending);
    expect(host.onImageUploadReport).toHaveBeenCalledExactlyOnceWith(uploads);
    expect(vi.mocked(host.onImageUploadReport).mock.calls[0][0]).not.toBe(
      uploads,
    );
  });

  it("nur übertragen, ohne Ablehnung: Bericht, Vormerk-IDs bleiben", async () => {
    const report = { transferred: 2, rejected: [], updateRejected: [] };
    vi.mocked(transferPending).mockResolvedValue(report);
    const host = fakeHost([]);

    await runTransfer(host);
    expect(host.onTransferReport).toHaveBeenCalledExactlyOnceWith(report);
    expect(host.notePending).not.toHaveBeenCalled();
    expect(listPending).not.toHaveBeenCalled();
  });
});
