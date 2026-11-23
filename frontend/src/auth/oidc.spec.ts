import { beforeEach, describe, expect, it, vi } from "vitest";

// IndexedDB als Map; Sitzung von Nutzer A
const idb = vi.hoisted(() => ({ data: new Map<string, unknown>() }));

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
  currentUserSub: vi.fn(async () => "user-a"),
  userManager: {
    revokeTokens: vi.fn(async () => undefined),
    signoutRedirect: vi.fn(async () => undefined),
    events: { addUserLoaded: vi.fn() },
  },
}));
vi.mock("@/auth/session", () => ({
  currentRenewal: vi.fn(() => null),
  setLogoutInProgress: vi.fn(),
}));
vi.mock("@/auth/role", () => ({ clearStoredRole: vi.fn() }));

import { logout } from "@/auth/oidc";
import { clearStoredRole } from "@/auth/role";
import { userManager } from "@/auth/userManager";
import {
  readFavorites,
  readRecipes,
  readSettings,
  writeFavorites,
  writeRecipes,
  writeSettings,
} from "@/js/offlineCache";
import type { Recipe } from "@/types/recipe";

describe("logout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    idb.data.clear();
  });

  it("leert Settings und Favoriten im Cache, Rezepte bleiben", async () => {
    await writeSettings({ role: "editor" });
    await writeFavorites(["r1"]);
    await writeRecipes([{ recipe_uuid: "r1" } as Recipe]);

    await logout();

    expect(clearStoredRole).toHaveBeenCalled();
    expect(await readSettings()).toBeUndefined();
    expect(await readFavorites()).toBeUndefined();
    expect(idb.data.has("settings")).toBe(false);
    expect(idb.data.has("favorites")).toBe(false);
    expect(await readRecipes()).toHaveLength(1);
    expect(userManager.signoutRedirect).toHaveBeenCalled();
  });
});
