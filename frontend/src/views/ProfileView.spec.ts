import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { reactive, ref } from "vue";
import type { PendingSummary } from "@/store/pendingSummary";

const store = vi.hoisted(() => ({
  settings: { role: "editor" },
  roleKnown: true,
  userSub: "sub-1" as string | null,
  pendingSummary: vi.fn(async () => null as PendingSummary | null),
}));
const summary = (total: number): PendingSummary => ({
  creates: total,
  updates: 0,
  uploads: 0,
  favorites: 0,
  deletes: 0,
  total,
});
const push = vi.hoisted(() => vi.fn());
const pending = vi.hoisted(() => ({ count: null as { value: number } | null }));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/auth/oidc", () => ({ logout: vi.fn() }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ confirm }),
}));
vi.mock("@/auth/role", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/role")>()),
  readStoredProfile: vi.fn(),
  refreshRoleOnce: vi.fn(),
}));
vi.mock("@/composables/usePendingUsers", () => ({
  usePendingUsers: () => ({ pendingCount: pending.count }),
}));

import { readStoredProfile, refreshRoleOnce } from "@/auth/role";
import { logout } from "@/auth/oidc";
import ProfileView from "./ProfileView.vue";

function render(role: string, count = 0, roleKnown = true) {
  store.settings = reactive({ role });
  store.roleKnown = roleKnown;
  pending.count = ref(count);
  return mount(ProfileView, {
    global: { stubs: { DiagnosticsPanel: true } },
  });
}

describe("ProfileView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.pendingSummary.mockResolvedValue(summary(0));
    vi.mocked(readStoredProfile).mockReturnValue({
      sub: "sub-1",
      displayName: "Lena Neumann",
      email: "lena@example.org",
    });
  });

  it("Seitenstruktur (X-09): ein verborgenes h1, Abschnitte als h2", () => {
    const w = render("editor");
    expect(w.findAll("h1").map((h) => h.text())).toEqual(["Profil"]);
    expect(w.find("h2").text()).toBe("Darstellung");
  });

  it("zeigt Initialen, Name, E-Mail und Rolle", () => {
    const w = render("editor");
    expect(readStoredProfile).toHaveBeenCalledWith("sub-1");
    expect(refreshRoleOnce).toHaveBeenCalled();
    expect(w.find(".profile-initials").text()).toBe("LN");
    expect(w.find(".profile-name").text()).toBe("Lena Neumann");
    expect(w.find(".profile-email").text()).toBe("lena@example.org");
    expect(w.find(".profile-role").text()).toBe("Bearbeiten");
    w.unmount();
  });

  it.each([
    ["pending", "Wartet auf Freigabe"],
    ["readonly", "Lesen"],
    ["admin", "Verwalten"],
    ["gast", "Unbekannte Rolle"],
  ])("Rolle %s → %s", (role, label) => {
    const w = render(role);
    expect(w.find(".profile-role").text()).toBe(label);
    w.unmount();
  });

  it("ohne gespeichertes Profil nur die Rolle", () => {
    vi.mocked(readStoredProfile).mockReturnValue(null);
    const w = render("pending");
    expect(w.find(".profile-name").exists()).toBe(false);
    expect(w.find(".profile-email").exists()).toBe(false);
    expect(w.find(".profile-initials").exists()).toBe(false);
    expect(w.find(".profile-role").text()).toBe("Wartet auf Freigabe");
    w.unmount();
  });

  it("vor dem Laden der Rolle keine Rolle, auch nicht der Vorgabewert", () => {
    const w = render("readonly", 0, false);
    expect(w.find(".profile-role").exists()).toBe(false);
    expect(w.text()).not.toContain("Lesen");
    expect(w.find(".profile-name").text()).toBe("Lena Neumann");
    w.unmount();
  });

  it("Darstellung mit Hinweis auf dieses Gerät", () => {
    const w = render("readonly");
    expect(w.find(".profile-hint").text()).toBe("Gilt nur auf diesem Gerät.");
    w.unmount();
  });

  it.each(["pending", "readonly", "editor"])(
    "keine Verwaltungszeile für %s",
    (role) => {
      const w = render(role, 3);
      expect(w.find(".admin-link").exists()).toBe(false);
      expect(w.find("diagnostics-panel-stub").exists()).toBe(false);
      w.unmount();
    },
  );

  it("Diagnose nur für admin (W.101)", () => {
    const w = render("admin");
    expect(w.find("diagnostics-panel-stub").exists()).toBe(true);
    w.unmount();
  });

  it("Verwaltungszeile für admin mit Untertitel und Zähler", async () => {
    const w = render("admin", 2);
    const link = w.find(".admin-link");
    expect(link.text()).toContain("Verwaltung");
    expect(link.text()).toContain("Nutzer, KI, Links, Wartung");
    expect(link.find(".pending-badge").text()).toBe("2");
    await link.trigger("click");
    expect(push).toHaveBeenCalledWith("/administration#nutzer");
    w.unmount();
  });

  it("Verwaltungszeile ohne Zähler bei 0", () => {
    const w = render("admin", 0);
    expect(w.find(".admin-link").exists()).toBe(true);
    expect(w.find(".pending-badge").exists()).toBe(false);
    w.unmount();
  });

  const logoutButton = (w: ReturnType<typeof render>) =>
    w.findAll("button").find((b) => b.text().includes("Abmelden"))!;

  it("Abmelden: Abbrechen meldet nicht ab, Bestätigen schon", async () => {
    const w = render("editor");
    const button = logoutButton(w);

    confirm.mockResolvedValue(false);
    await button.trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Abmelden?",
        confirmLabel: "Abmelden",
        cancelLabel: "Angemeldet bleiben",
      }),
    );
    expect(logout).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    await button.trigger("click");
    await flushPromises();
    expect(logout).toHaveBeenCalledOnce();
    w.unmount();
  });

  it("ohne offene Vormerkungen: Rückfrage ohne Hinweis auf Änderungen", async () => {
    store.pendingSummary.mockResolvedValue(summary(0));
    confirm.mockResolvedValue(true);
    const w = render("editor");
    await logoutButton(w).trigger("click");
    await flushPromises();
    const options = confirm.mock.calls[0]![0];
    expect(options.title).toBe("Abmelden?");
    expect(options.text).toBeUndefined();
    expect(logout).toHaveBeenCalledOnce();
    w.unmount();
  });

  it.each([
    // Kein Versprechen „wird übertragen“: gilt nicht für Konflikt und Ablehnung
    [
      1,
      "1 Änderung ist noch nicht übertragen. Sie bleibt auf diesem Gerät erhalten.",
    ],
    [
      3,
      "3 Änderungen sind noch nicht übertragen. Sie bleiben auf diesem Gerät erhalten.",
    ],
  ])(
    "mit %i offenen Vormerkungen: Rückfrage mit Zahl, vor dem Logout gezählt",
    async (total, text) => {
      store.pendingSummary.mockResolvedValue(summary(total));
      confirm.mockResolvedValue(true);
      const w = render("editor");
      await logoutButton(w).trigger("click");
      await flushPromises();
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Trotzdem abmelden?",
          text,
          confirmLabel: "Abmelden",
          cancelLabel: "Angemeldet bleiben",
        }),
      );
      expect(store.pendingSummary.mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(logout).mock.invocationCallOrder[0]!,
      );
      w.unmount();
    },
  );

  it("„Angemeldet bleiben“ mit offenen Vormerkungen meldet nicht ab", async () => {
    store.pendingSummary.mockResolvedValue(summary(2));
    confirm.mockResolvedValue(false);
    const w = render("editor");
    await logoutButton(w).trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledOnce();
    expect(logout).not.toHaveBeenCalled();
    w.unmount();
  });

  it("Vormerkung nicht lesbar: Rückfrage ohne Zahl", async () => {
    store.pendingSummary.mockResolvedValue(null);
    confirm.mockResolvedValue(true);
    const w = render("editor");
    await logoutButton(w).trigger("click");
    await flushPromises();
    expect(confirm.mock.calls[0]![0].title).toBe("Abmelden?");
    expect(logout).toHaveBeenCalledOnce();
    w.unmount();
  });
});
