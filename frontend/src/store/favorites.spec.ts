import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/api/favorites", () => ({
  favoritesApi: { list: vi.fn(async () => []) },
}));
vi.mock("@/auth/session", () => ({
  isAuthenticated: vi.fn(async () => true),
}));
vi.mock("@/js/offlineCache", () => ({
  readFavorites: vi.fn(async () => null),
  writeFavorites: vi.fn(async () => undefined),
}));
vi.mock("@/store/pendingFavorites", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/pendingFavorites")>()),
  noteFavorite: vi.fn(async () => undefined),
  readPendingFavorites: vi.fn(async () => []),
  sendFavorite: vi.fn(async () => undefined),
}));

import { ApiError } from "@/api/client";
import { favoritesApi } from "@/api/favorites";
import { isAuthenticated } from "@/auth/session";
import { readFavorites, writeFavorites } from "@/js/offlineCache";
import {
  noteFavorite,
  readPendingFavorites,
  sendFavorite,
  type PendingFavorite,
} from "@/store/pendingFavorites";
import {
  loadFavorites,
  saveFavorite,
  type FavoriteHost,
} from "@/store/favorites";

/** Host über einer einfachen Liste, wie der Store ihn baut. */
function fakeHost(
  start: string[] = [],
  { sub = "user-a" as string | null, pending = [] as string[] } = {},
) {
  const state = { favorites: start };
  const host: FavoriteHost = {
    favorites: () => state.favorites,
    setFavorites: (favorites) => {
      state.favorites = favorites;
    },
    knownSub: async () => sub,
    isPending: (uuid) => pending.includes(uuid),
  };
  return { host, state };
}

const vormerkung: PendingFavorite[] = [
  { uuid: "neu", sub: "user-a", action: "add" },
  { uuid: "weg", sub: "user-a", action: "remove" },
];

beforeEach(() => {
  vi.resetAllMocks();
});

describe("loadFavorites", () => {
  it("API: Serverliste mit den Vormerkungen überlagert und in den Cache", async () => {
    vi.mocked(favoritesApi.list).mockResolvedValue(["alt", "weg"]);
    vi.mocked(readPendingFavorites).mockResolvedValue(vormerkung);
    const { host, state } = fakeHost();

    expect(await loadFavorites(host, true)).toBe("api");
    expect(state.favorites).toEqual(["alt", "neu"]);
    expect(writeFavorites).toHaveBeenCalledExactlyOnceWith(["alt", "neu"]);
    expect(readPendingFavorites).toHaveBeenCalledWith("user-a");
  });

  it("API lehnt ab (4xx): verbindlich keine Favoriten, kein Cache", async () => {
    vi.mocked(favoritesApi.list).mockRejectedValue(new ApiError(403, "nein"));
    const { host, state } = fakeHost(["alt"]);

    expect(await loadFavorites(host, true)).toBe("api");
    expect(state.favorites).toEqual([]);
    expect(readFavorites).not.toHaveBeenCalled();
  });

  it("API fällt aus: Cache mit den Vormerkungen überlagert", async () => {
    vi.mocked(favoritesApi.list).mockRejectedValue(new TypeError("offline"));
    vi.mocked(readFavorites).mockResolvedValue(["alt", "weg"]);
    vi.mocked(readPendingFavorites).mockResolvedValue(vormerkung);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { host, state } = fakeHost();

    expect(await loadFavorites(host, true)).toBe("cache");
    expect(state.favorites).toEqual(["alt", "neu"]);
    expect(writeFavorites).not.toHaveBeenCalled();
  });

  it("ohne Cache: `none`, Liste bleibt", async () => {
    const { host, state } = fakeHost(["alt"]);
    expect(await loadFavorites(host, false)).toBe("none");
    expect(state.favorites).toEqual(["alt"]);
  });

  it("Vormerkung nicht lesbar bzw. ohne `sub`: ohne Überlagerung", async () => {
    vi.mocked(readFavorites).mockResolvedValue(["alt", "weg"]);
    vi.mocked(readPendingFavorites).mockRejectedValue(new Error("idb"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const unreadable = fakeHost();
    expect(await loadFavorites(unreadable.host, false)).toBe("cache");
    expect(unreadable.state.favorites).toEqual(["alt", "weg"]);

    const noSub = fakeHost([], { sub: null });
    expect(await loadFavorites(noSub.host, false)).toBe("cache");
    expect(noSub.state.favorites).toEqual(["alt", "weg"]);
    expect(readPendingFavorites).toHaveBeenCalledOnce();
  });
});

describe("saveFavorite", () => {
  it("schreibt den Cache aus dem Store, merkt vor und sendet", async () => {
    const { host } = fakeHost(["r1", "r2"]);
    await saveFavorite(host, "r2", "add");
    expect(writeFavorites).toHaveBeenCalledExactlyOnceWith(["r1", "r2"]);
    expect(noteFavorite).toHaveBeenCalledExactlyOnceWith("user-a", "r2", "add");
    expect(sendFavorite).toHaveBeenCalledExactlyOnceWith("user-a", "r2", "add");
  });

  it("vorgemerktes Rezept: vormerken, nicht senden", async () => {
    const { host } = fakeHost(["lokal"], { pending: ["lokal"] });
    await saveFavorite(host, "lokal", "add");
    expect(noteFavorite).toHaveBeenCalledOnce();
    expect(sendFavorite).not.toHaveBeenCalled();
  });

  it("ohne gültige Sitzung: vormerken, nicht senden", async () => {
    vi.mocked(isAuthenticated).mockResolvedValue(false);
    const { host } = fakeHost([]);
    await saveFavorite(host, "r1", "remove");
    expect(noteFavorite).toHaveBeenCalledExactlyOnceWith(
      "user-a",
      "r1",
      "remove",
    );
    expect(sendFavorite).not.toHaveBeenCalled();
  });

  it("ohne `sub` nicht vormerken; Fehler bleiben still", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { host } = fakeHost([], { sub: null });
    await saveFavorite(host, "r1", "add");
    expect(noteFavorite).not.toHaveBeenCalled();
    expect(sendFavorite).toHaveBeenCalledExactlyOnceWith(null, "r1", "add");

    vi.mocked(noteFavorite).mockRejectedValue(new Error("idb"));
    vi.mocked(sendFavorite).mockRejectedValue(new Error("idb"));
    await expect(
      saveFavorite(fakeHost().host, "r1", "add"),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
