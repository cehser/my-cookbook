import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const { toast, confirm, store, storeRole, writeSettings } = vi.hoisted(() => ({
  toast: vi.fn(),
  confirm: vi.fn(),
  storeRole: vi.fn(),
  writeSettings: vi.fn(),
  store: {
    userSub: "sub-self" as string | null,
    settings: { role: "admin" },
    loadSettings: vi.fn(),
  },
}));

vi.mock("@/api/admin", () => ({
  adminApi: { listUsers: vi.fn(), updateRole: vi.fn() },
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ confirm }),
}));
vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/auth/role", async (orig) => ({
  ...(await orig<typeof import("@/auth/role")>()),
  storeRole,
}));
vi.mock("@/js/offlineCache", () => ({ writeSettings }));

import { adminApi, type AdminUser } from "@/api/admin";
import { ApiError } from "@/api/client";
import AdminUsers from "./AdminUsers.vue";

function user(sub: string, role: string, given: string | null): AdminUser {
  return {
    oidc_sub: sub,
    display_name: sub,
    email: `${sub}@example.org`,
    given_name: given,
    family_name: null,
    role,
    created_at: "2026-11-01T10:00:00Z",
    last_login: null,
  };
}

const anna = () => user("sub-anna", "pending", "Anna");
const max = () => user("sub-max", "editor", "Max");
const self = () => user("sub-self", "admin", "Chris");

async function mountUsers(list = [anna(), max(), self()]) {
  vi.mocked(adminApi.listUsers).mockResolvedValue(list);
  const w = mount(AdminUsers);
  await flushPromises();
  return w;
}

const roleSelect = (w: Awaited<ReturnType<typeof mountUsers>>, name: string) =>
  w.find(`select[aria-label='Rolle von ${name}']`);
const grantSelect = (w: Awaited<ReturnType<typeof mountUsers>>, name: string) =>
  w.find(`select[aria-label='${name} freischalten als']`);

describe("AdminUsers", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    store.userSub = "sub-self";
    store.settings = { role: "admin" };
    writeSettings.mockResolvedValue(undefined);
    // /me/settings nicht erreichbar: ein Neuladen fiele auf den Cache zurück
    store.loadSettings.mockRejectedValue(new Error("503"));
  });

  it("Wartende oben mit „Freischalten als …“, danach Mitglieder mit deutschen Rollen", async () => {
    const w = await mountUsers();
    const labels = w.findAll("h3").map((h) => h.text());
    expect(labels).toEqual(["Wartet auf Freigabe", "Mitglieder"]);
    expect(w.find(".admin-pending").text()).toContain("Anna");
    expect(grantSelect(w, "Anna").exists()).toBe(true);
    expect(roleSelect(w, "Anna").exists()).toBe(false);
    const options = roleSelect(w, "Max")
      .findAll("option")
      .map((o) => o.text());
    expect(options).toEqual([
      "Wartet auf Freigabe",
      "Lesen",
      "Bearbeiten",
      "Verwalten",
    ]);
    expect(w.find("table").exists()).toBe(false);
    w.unmount();
  });

  it("ohne Wartende kein Abschnitt dafür", async () => {
    const w = await mountUsers([max()]);
    expect(w.find(".admin-pending").exists()).toBe(false);
    w.unmount();
  });

  it("Freischalten speichert sofort ohne Rückfrage", async () => {
    vi.mocked(adminApi.updateRole).mockResolvedValue({
      ...anna(),
      role: "editor",
    });
    const w = await mountUsers();
    await grantSelect(w, "Anna").setValue("editor");
    await flushPromises();
    expect(confirm).not.toHaveBeenCalled();
    expect(adminApi.updateRole).toHaveBeenCalledWith("sub-anna", "editor");
    expect(toast).toHaveBeenCalledWith("Anna: Bearbeiten", "success");
    // Anna steht jetzt bei den Mitgliedern
    expect(w.find(".admin-pending").exists()).toBe(false);
    expect(roleSelect(w, "Anna").exists()).toBe(true);
    w.unmount();
  });

  it("Herabstufen fragt nach; Abbrechen ändert nichts", async () => {
    confirm.mockResolvedValue(false);
    const w = await mountUsers();
    await roleSelect(w, "Max").setValue("readonly");
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Max auf „Lesen“ herabstufen?",
        confirmLabel: "Herabstufen",
        danger: true,
      }),
    );
    expect(adminApi.updateRole).not.toHaveBeenCalled();
    expect((roleSelect(w, "Max").element as HTMLSelectElement).value).toBe(
      "editor",
    );
    w.unmount();
  });

  it("Herabstufen nach Bestätigung speichert", async () => {
    confirm.mockResolvedValue(true);
    vi.mocked(adminApi.updateRole).mockResolvedValue({
      ...max(),
      role: "readonly",
    });
    const w = await mountUsers();
    await roleSelect(w, "Max").setValue("readonly");
    await flushPromises();
    expect(adminApi.updateRole).toHaveBeenCalledWith("sub-max", "readonly");
    expect(store.settings.role).toBe("admin");
    expect(storeRole).not.toHaveBeenCalled();
    w.unmount();
  });

  it("Hochstufen ohne Rückfrage", async () => {
    vi.mocked(adminApi.updateRole).mockResolvedValue({
      ...max(),
      role: "admin",
    });
    const w = await mountUsers();
    await roleSelect(w, "Max").setValue("admin");
    await flushPromises();
    expect(confirm).not.toHaveBeenCalled();
    expect(adminApi.updateRole).toHaveBeenCalledWith("sub-max", "admin");
    w.unmount();
  });

  it("eigenes Konto: Rückfrage, danach neue Rolle verbindlich übernommen (ohne /me/settings)", async () => {
    confirm.mockResolvedValue(true);
    vi.mocked(adminApi.updateRole).mockResolvedValue({
      ...self(),
      role: "editor",
    });
    const w = await mountUsers();
    expect(w.text()).toContain("(du)");
    await roleSelect(w, "Chris").setValue("editor");
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Eigene Rolle auf „Bearbeiten“ ändern?",
        confirmLabel: "Rolle ändern",
      }),
    );
    expect(adminApi.updateRole).toHaveBeenCalledWith("sub-self", "editor");
    // Store, IDB-Cache und Guard-Rolle tragen die neue Rolle, auch wenn
    // /me/settings scheitert (kein Neuladen, kein Rückfall auf „admin“)
    expect(store.settings.role).toBe("editor");
    expect(writeSettings).toHaveBeenCalledWith({ role: "editor" });
    expect(storeRole).toHaveBeenCalledWith("sub-self", "editor");
    expect(store.loadSettings).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("Chris: Bearbeiten", "success");
    w.unmount();
  });

  it("eigenes Konto: scheitert der PUT, bleibt die eigene Rolle admin", async () => {
    confirm.mockResolvedValue(true);
    vi.mocked(adminApi.updateRole).mockRejectedValue(new Error("503"));
    const w = await mountUsers();
    await roleSelect(w, "Chris").setValue("readonly");
    await flushPromises();
    expect(store.settings.role).toBe("admin");
    expect(writeSettings).not.toHaveBeenCalled();
    expect(storeRole).not.toHaveBeenCalled();
    expect((roleSelect(w, "Chris").element as HTMLSelectElement).value).toBe(
      "admin",
    );
    w.unmount();
  });

  it("eigenes Konto: Cache nicht schreibbar, Rolle trotzdem übernommen", async () => {
    confirm.mockResolvedValue(true);
    writeSettings.mockRejectedValue(new Error("IDB"));
    vi.mocked(adminApi.updateRole).mockResolvedValue({
      ...self(),
      role: "readonly",
    });
    const w = await mountUsers();
    await roleSelect(w, "Chris").setValue("readonly");
    await flushPromises();
    expect(store.settings.role).toBe("readonly");
    expect(storeRole).toHaveBeenCalledWith("sub-self", "readonly");
    w.unmount();
  });

  it("Fehler beim Speichern: Rolle zurück und Meldung", async () => {
    vi.mocked(adminApi.updateRole).mockRejectedValue(new Error("403"));
    const w = await mountUsers();
    await roleSelect(w, "Max").setValue("admin");
    await flushPromises();
    expect(toast).toHaveBeenCalledWith("Rolle nicht geändert: 403", "danger");
    const select = roleSelect(w, "Max");
    expect((select.element as HTMLSelectElement).value).toBe("editor");
    expect(select.attributes("disabled")).toBeUndefined();
    w.unmount();
  });

  it("letzter Admin (409): Meldung des Servers, Rolle bleibt admin", async () => {
    confirm.mockResolvedValue(true);
    const detail = "Mindestens ein Nutzer muss die Rolle „Verwalten“ behalten.";
    vi.mocked(adminApi.updateRole).mockRejectedValue(
      new ApiError(409, JSON.stringify({ detail })),
    );
    const w = await mountUsers();
    await roleSelect(w, "Chris").setValue("editor");
    await flushPromises();
    expect(toast).toHaveBeenCalledWith(
      `Rolle nicht geändert: ${detail}`,
      "danger",
    );
    expect((roleSelect(w, "Chris").element as HTMLSelectElement).value).toBe(
      "admin",
    );
    expect(store.settings.role).toBe("admin");
    expect(storeRole).not.toHaveBeenCalled();
    w.unmount();
  });

  it("Fehler beim Freischalten: wieder „Freischalten als …“", async () => {
    vi.mocked(adminApi.updateRole).mockRejectedValue(new Error("500"));
    const w = await mountUsers();
    await grantSelect(w, "Anna").setValue("readonly");
    await flushPromises();
    expect((grantSelect(w, "Anna").element as HTMLSelectElement).value).toBe(
      "",
    );
    expect(w.find(".admin-pending").exists()).toBe(true);
    w.unmount();
  });

  it("zeigt einen Ladefehler", async () => {
    vi.mocked(adminApi.listUsers).mockRejectedValue(new Error("x"));
    const w = mount(AdminUsers);
    await flushPromises();
    expect(w.find(".admin-error").text()).toBe(
      "Nutzer konnten nicht geladen werden.",
    );
    w.unmount();
  });
});
