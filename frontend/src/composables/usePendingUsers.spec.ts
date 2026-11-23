import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";
import { flushPromises } from "@vue/test-utils";

const store = vi.hoisted(() => ({ settings: { role: "editor" } }));

vi.mock("@/api/admin", () => ({ adminApi: { listUsers: vi.fn() } }));
vi.mock("@/auth/session", () => ({ isAuthenticated: vi.fn() }));
vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));

import { adminApi, type AdminUser } from "@/api/admin";
import { isAuthenticated } from "@/auth/session";
import {
  refreshPendingUsers,
  resetPendingUsers,
  usePendingUsers,
  visiblePendingCount,
} from "./usePendingUsers";

function users(...roles: string[]): AdminUser[] {
  return roles.map((role, i) => ({
    oidc_sub: `sub-${i}`,
    display_name: `u${i}`,
    email: null,
    given_name: null,
    family_name: null,
    role,
    created_at: "2026-11-01T10:00:00Z",
    last_login: null,
  }));
}

function setOnline(online: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => online,
  });
}

describe("usePendingUsers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPendingUsers();
    setOnline(true);
    vi.mocked(isAuthenticated).mockResolvedValue(true);
    store.settings = reactive({ role: "editor" });
  });

  it("zählt wartende Nutzer nur für admin, einmal je Seitenaufruf", async () => {
    vi.mocked(adminApi.listUsers).mockResolvedValue(
      users("pending", "editor", "pending"),
    );
    const { pendingCount } = usePendingUsers();
    await flushPromises();
    // editor: kein Abruf (403 für Nicht-Admins), kein Zähler
    expect(adminApi.listUsers).not.toHaveBeenCalled();
    expect(pendingCount.value).toBe(0);

    store.settings.role = "admin";
    await nextTick();
    await flushPromises();
    expect(adminApi.listUsers).toHaveBeenCalledTimes(1);
    expect(pendingCount.value).toBe(2);

    // erneuter Auslöser ohne force: kein zweiter Abruf
    await refreshPendingUsers("admin");
    expect(adminApi.listUsers).toHaveBeenCalledTimes(1);

    // Rolle weg: Zähler weg
    store.settings.role = "readonly";
    await nextTick();
    expect(pendingCount.value).toBe(0);
  });

  it("Rückkehr in den Vordergrund ruft erneut ab", async () => {
    vi.mocked(adminApi.listUsers).mockResolvedValue(users("pending"));
    await refreshPendingUsers("admin");
    vi.mocked(adminApi.listUsers).mockResolvedValue(
      users("pending", "pending"),
    );
    await refreshPendingUsers("admin", true);
    expect(adminApi.listUsers).toHaveBeenCalledTimes(2);
    store.settings.role = "admin";
    expect(usePendingUsers().pendingCount.value).toBe(2);
  });

  it("Abruffehler: kein Zähler, keine Ausnahme", async () => {
    vi.mocked(adminApi.listUsers).mockResolvedValueOnce(users("pending"));
    await refreshPendingUsers("admin");
    vi.mocked(adminApi.listUsers).mockRejectedValueOnce(new Error("500"));
    await expect(refreshPendingUsers("admin", true)).resolves.toBeUndefined();
    store.settings.role = "admin";
    expect(usePendingUsers().pendingCount.value).toBe(0);
  });

  it("ohne Netz kein Abruf; ohne gültige Sitzung später erneut", async () => {
    setOnline(false);
    await refreshPendingUsers("admin");
    expect(isAuthenticated).not.toHaveBeenCalled();

    setOnline(true);
    vi.mocked(isAuthenticated).mockResolvedValueOnce(false);
    await refreshPendingUsers("admin");
    expect(adminApi.listUsers).not.toHaveBeenCalled();

    vi.mocked(adminApi.listUsers).mockResolvedValue(users("pending"));
    await refreshPendingUsers("admin");
    expect(adminApi.listUsers).toHaveBeenCalledTimes(1);
  });
});

describe("usePendingUsers: Auslöser", () => {
  function setVisibility(state: DocumentVisibilityState) {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => state,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    resetPendingUsers();
    setOnline(true);
    setVisibility("visible");
    vi.mocked(isAuthenticated).mockResolvedValue(true);
    store.settings = reactive({ role: "admin" });
  });

  it("gleichzeitige Auslöser beim Start ergeben einen Abruf", async () => {
    vi.mocked(adminApi.listUsers).mockResolvedValue(users("pending"));
    // Rolle (immediate) und Netz (immediate) lösen gleichzeitig aus,
    // dazu zwei Komponenten (Tab und Profil)
    const { pendingCount } = usePendingUsers();
    usePendingUsers();
    await flushPromises();
    expect(adminApi.listUsers).toHaveBeenCalledTimes(1);
    expect(pendingCount.value).toBe(1);
  });

  it("Rückkehr in den Vordergrund ruft erneut ab", async () => {
    vi.mocked(adminApi.listUsers).mockResolvedValue(users("pending"));
    const { pendingCount } = usePendingUsers();
    await flushPromises();
    expect(adminApi.listUsers).toHaveBeenCalledTimes(1);

    vi.mocked(adminApi.listUsers).mockResolvedValue(
      users("pending", "pending", "pending"),
    );
    setVisibility("hidden");
    await flushPromises();
    expect(adminApi.listUsers).toHaveBeenCalledTimes(1);
    setVisibility("visible");
    await flushPromises();
    expect(adminApi.listUsers).toHaveBeenCalledTimes(2);
    expect(pendingCount.value).toBe(3);
  });

  it("offline kein Zähler; wieder online ohne neuen Abruf, wenn schon geladen", async () => {
    vi.mocked(adminApi.listUsers).mockResolvedValue(users("pending"));
    const { pendingCount } = usePendingUsers();
    await flushPromises();
    expect(pendingCount.value).toBe(1);

    setOnline(false);
    window.dispatchEvent(new Event("offline"));
    await flushPromises();
    expect(pendingCount.value).toBe(0);

    setOnline(true);
    window.dispatchEvent(new Event("online"));
    await flushPromises();
    expect(pendingCount.value).toBe(1);
    expect(adminApi.listUsers).toHaveBeenCalledTimes(1);
  });

  it("wieder online holt den ausstehenden Abruf nach", async () => {
    setOnline(false);
    vi.mocked(adminApi.listUsers).mockResolvedValue(users("pending"));
    const { pendingCount } = usePendingUsers();
    await flushPromises();
    expect(adminApi.listUsers).not.toHaveBeenCalled();
    expect(pendingCount.value).toBe(0);

    setOnline(true);
    window.dispatchEvent(new Event("online"));
    await flushPromises();
    expect(adminApi.listUsers).toHaveBeenCalledTimes(1);
    expect(pendingCount.value).toBe(1);
  });
});

describe("visiblePendingCount", () => {
  it.each([
    ["admin", true, 3, 3],
    ["admin", true, 0, 0], // 0 nicht anzeigen
    ["admin", true, null, 0], // Fehler oder noch nicht geladen
    ["admin", false, 3, 0], // offline kein Zähler
    ["editor", true, 3, 0],
    ["pending", true, 3, 0],
    [undefined, true, 3, 0],
  ] as const)("%s, online %s, Anzahl %s → %s", (role, online, n, shown) => {
    expect(visiblePendingCount(role, online, n)).toBe(shown);
  });
});
