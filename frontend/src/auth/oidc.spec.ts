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
import { currentUserSub, userManager } from "@/auth/userManager";
import {
  readFavorites,
  readRecipes,
  readSettings,
  unlockUserData,
  writeFavorites,
  writeRecipes,
  writeSettings,
} from "@/js/offlineCache";
import { useImportPages } from "@/composables/useImportPages";
import type { Recipe } from "@/types/recipe";

describe("logout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    idb.data.clear();
    unlockUserData(); // vorheriger Test endete mit Logout
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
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

  it("ein laufendes Laden schreibt nach dem Leeren nichts neu", async () => {
    // Laden von Settings/Favoriten wartet beim Schreiben noch auf den `sub`
    let resolveSub!: (sub: string) => void;
    vi.mocked(currentUserSub).mockReturnValueOnce(
      new Promise((r) => (resolveSub = r)),
    );
    const pendingWrite = writeSettings({ role: "editor" });
    // … und eines startet erst während des Widerrufs
    vi.mocked(userManager.revokeTokens).mockImplementationOnce(async () => {
      await writeFavorites(["r1"]);
    });

    await logout();
    resolveSub("user-a");
    await pendingWrite;

    expect(idb.data.has("settings")).toBe(false);
    expect(idb.data.has("favorites")).toBe(false);
  });

  it("gescheiterter Logout gibt das Schreiben wieder frei", async () => {
    vi.mocked(userManager.signoutRedirect).mockRejectedValueOnce(
      new Error("Discovery-Timeout"),
    );

    await expect(logout()).rejects.toThrow("Discovery-Timeout");
    await writeSettings({ role: "editor" });

    expect(await readSettings()).toEqual({ role: "editor" });
  });

  it("verwirft den KI-Import (Seiten, Text, Ergebnis), auch wenn der Redirect scheitert", async () => {
    vi.mocked(userManager.signoutRedirect).mockRejectedValueOnce(
      new Error("Discovery-Timeout"),
    );
    const state = useImportPages();
    state.addPage(new Blob(["1"]), new Blob(["t"]));
    state.textInput.value = "Apfelkuchen …";
    state.result.value = { recipe_name: "Apfelkuchen" } as Recipe;
    state.rawJson.value = "{}";

    await expect(logout()).rejects.toThrow("Discovery-Timeout");

    expect(state.pages.value).toEqual([]);
    expect(state.textInput.value).toBe("");
    expect(state.result.value).toBeNull();
    expect(state.rawJson.value).toBeNull();
  });
});
