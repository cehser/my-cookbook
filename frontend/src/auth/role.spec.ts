import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/api/client", () => ({ api: { get: vi.fn() } }));
vi.mock("@/auth/session", () => ({
  isAuthenticated: vi.fn(),
  RENEW_TIMEOUT_SECONDS: 10,
}));

import { api } from "@/api/client";
import {
  canDeleteRecipe,
  canEdit,
  canFavorite,
  clearStoredRole,
  fetchRole,
  normalizeUserId,
  readStoredProfile,
  readStoredRole,
  roleLabel,
  sameUser,
  storeRole,
} from "@/auth/role";

const SUB = "3f2b8c1e-0a4d-4e5f-9b6a-7c8d9e0f1a2b";

describe("sameUser", () => {
  it("vergleicht ohne Groß-/Kleinschreibung, Bindestriche und Klammern", () => {
    expect(normalizeUserId(`{${SUB.toUpperCase()}}`)).toBe(
      SUB.replace(/-/g, ""),
    );
    expect(sameUser(SUB, `{${SUB.toUpperCase()}}`)).toBe(true);
    expect(sameUser(SUB, SUB.replace(/-/g, ""))).toBe(true);
    expect(sameUser(SUB, "3f2b8c1e-0a4d-4e5f-9b6a-000000000000")).toBe(false);
  });

  it("fehlende IDs sind nie gleich", () => {
    expect(sameUser(null, null)).toBe(false);
    expect(sameUser(undefined, SUB)).toBe(false);
    expect(sameUser("", "")).toBe(false);
  });
});

describe("canFavorite", () => {
  it("ab readonly, nicht für pending", () => {
    expect(canFavorite("readonly")).toBe(true);
    expect(canFavorite("editor")).toBe(true);
    expect(canFavorite("admin")).toBe(true);
    expect(canFavorite("pending")).toBe(false);
    expect(canFavorite(undefined)).toBe(false);
  });
});

describe("canEdit", () => {
  it.each([
    ["admin", true],
    ["editor", true],
    ["readonly", false],
    ["pending", false],
    ["unbekannt", false],
    ["", false],
    [null, false],
    [undefined, false],
  ] as const)("%s → %s", (role, expected) => {
    expect(canEdit(role)).toBe(expected);
  });
});

describe("canDeleteRecipe", () => {
  const other = "11111111-2222-3333-4444-555555555555";
  it.each([
    ["admin", SUB, other, false, true],
    ["admin", SUB, undefined, false, true],
    ["editor", SUB, SUB.toUpperCase(), false, true],
    ["editor", SUB, other, false, false],
    ["editor", SUB, undefined, false, false], // Altbestand: nur Admin
    ["editor", null, SUB, false, false],
    ["readonly", SUB, SUB, false, false],
    ["pending", SUB, SUB, false, false],
    ["readonly", SUB, undefined, true, true], // vorgemerkt: Ersteller darf
  ] as const)(
    "%s (sub %s, created_by %s, vorgemerkt %s) → %s",
    (role, sub, createdBy, pending, allowed) => {
      expect(canDeleteRecipe({ role, sub, createdBy, pending })).toBe(allowed);
    },
  );
});

describe("roleLabel", () => {
  it.each([
    ["pending", "Wartet auf Freigabe"],
    ["readonly", "Lesen"],
    ["editor", "Bearbeiten"],
    ["admin", "Verwalten"],
    ["superuser", "Unbekannte Rolle"],
    ["toString", "Unbekannte Rolle"],
    ["", "Unbekannte Rolle"],
    [null, "Unbekannte Rolle"],
    [undefined, "Unbekannte Rolle"],
  ] as const)("%s → %s", (role, label) => {
    expect(roleLabel(role)).toBe(label);
  });
});

describe("readStoredRole", () => {
  beforeEach(() => {
    clearStoredRole();
    vi.mocked(api.get).mockReset();
  });

  it("findet die Rolle unabhängig von der Schreibweise des sub", async () => {
    vi.mocked(api.get).mockResolvedValue({
      oidc_sub: SUB,
      display_name: "Lena Neumann",
      role: "editor",
    });
    await fetchRole();
    expect(readStoredRole(SUB)).toBe("editor");
    expect(readStoredRole(`{${SUB.toUpperCase()}}`)).toBe("editor");
    expect(readStoredRole(SUB.replace(/-/g, ""))).toBe("editor");
    expect(readStoredRole("11111111-2222-3333-4444-555555555555")).toBe(null);
    expect(readStoredRole(null)).toBe(null);
  });

  it("storeRole überschreibt die gespeicherte Rolle ohne /me", async () => {
    vi.mocked(api.get).mockResolvedValue({
      oidc_sub: SUB,
      display_name: "Lena Neumann",
      role: "admin",
    });
    await fetchRole();
    storeRole(SUB, "editor");
    expect(readStoredRole(SUB)).toBe("editor");
    expect(api.get).toHaveBeenCalledOnce();
  });
});

describe("readStoredProfile", () => {
  const me = {
    oidc_sub: SUB,
    display_name: "Lena Neumann",
    email: "lena@example.org",
    role: "editor",
  };

  beforeEach(() => {
    clearStoredRole();
    vi.mocked(api.get).mockReset();
  });

  it("merkt Name und E-Mail aus /me je sub", async () => {
    vi.mocked(api.get).mockResolvedValue(me);
    await fetchRole();
    const expected = {
      sub: SUB,
      displayName: "Lena Neumann",
      email: "lena@example.org",
    };
    expect(readStoredProfile(SUB.toUpperCase())).toEqual(expected);
    expect(readStoredProfile("11111111-2222-3333-4444-555555555555")).toBe(
      null,
    );
    expect(readStoredProfile(null)).toBe(null);
    // offline nach Kaltstart: aus localStorage, nicht im Settings-Cache
    expect(JSON.parse(localStorage.getItem("my-cookbook-profile")!)).toEqual(
      expected,
    );
  });

  it("ohne E-Mail in der Antwort: null", async () => {
    vi.mocked(api.get).mockResolvedValue({ ...me, email: undefined });
    await fetchRole();
    expect(readStoredProfile(SUB)?.email).toBe(null);
  });

  it("ohne Antwort kein Profil; Logout löscht es", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("offline"));
    await fetchRole();
    expect(readStoredProfile(SUB)).toBe(null);

    vi.mocked(api.get).mockResolvedValue(me);
    await fetchRole();
    clearStoredRole();
    expect(readStoredProfile(SUB)).toBe(null);
    expect(localStorage.getItem("my-cookbook-profile")).toBe(null);
  });
});
