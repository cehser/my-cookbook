import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const { toast, confirm, copy, ApiError } = vi.hoisted(() => ({
  toast: vi.fn(),
  confirm: vi.fn(),
  copy: vi.fn(),
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      public detail: string,
    ) {
      super(`API Error ${status}: ${detail}`);
    }
  },
}));

vi.mock("@/api/admin", () => ({
  adminApi: {
    listShares: vi.fn(),
    revokeShare: vi.fn(),
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
  },
}));
vi.mock("@/api/client", async (orig) => ({
  ...(await orig<typeof import("@/api/client")>()),
  ApiError,
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ confirm }),
}));
vi.mock("@vueuse/core", async (orig) => ({
  ...(await orig<typeof import("@vueuse/core")>()),
  useClipboard: () => ({ copy }),
}));

import { adminApi, type AdminShare } from "@/api/admin";
import AdminShares from "./AdminShares.vue";

const NOW = new Date("2026-11-23T12:00:00Z");

function share(
  id: string,
  name: string,
  expires: string | null,
  active = true,
): AdminShare {
  return {
    id,
    recipe_id: `r-${id}`,
    recipe_name: name,
    token: `tok-${id}`,
    created_by: "sub",
    created_by_name: "Chris",
    created_at: "2026-11-01T10:00:00Z",
    expires_at: expires,
    is_active: active,
  };
}

const settings = {
  max_share_days: 30,
  ai_model_text: "a",
  ai_model_image: "b",
  openai_key_configured: true,
};

async function mountShares(
  list = [
    share("1", "Apfelkuchen", "2026-12-12T10:00:00Z"),
    share("2", "Birnenkuchen", "2026-11-01T10:00:00Z"),
    share("3", "Zwetschgenkuchen", null, false),
  ],
) {
  vi.mocked(adminApi.listShares).mockResolvedValue(list);
  vi.mocked(adminApi.getSettings).mockResolvedValue(settings);
  const w = mount(AdminShares);
  await flushPromises();
  return w;
}

const daysInput = (w: Awaited<ReturnType<typeof mountShares>>) =>
  w.find<HTMLInputElement>("#admin-max-share-days");

describe("AdminShares", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("aktive als Karten, abgelaufene und widerrufene eingeklappt", async () => {
    const w = await mountShares();
    const cards = w.findAll(".share-card");
    expect(cards).toHaveLength(1);
    expect(cards[0]!.text()).toContain("Apfelkuchen");
    expect(cards[0]!.text()).toContain("von Chris");
    expect(cards[0]!.text()).toContain("bis 12.12.");

    const details = w.find("details");
    expect(details.attributes("open")).toBeUndefined();
    expect(details.find("summary").text()).toBe(
      "Abgelaufen oder widerrufen (2)",
    );
    expect(details.text()).toContain("Birnenkuchen");
    expect(details.text()).toContain("widerrufen");
    // Keine Aktionen an inaktiven Links
    expect(details.findAll("button")).toHaveLength(0);
    w.unmount();
  });

  it("„Link kopieren“ kopiert den Link, nicht den Token", async () => {
    copy.mockResolvedValue(undefined);
    const w = await mountShares();
    const btn = w.findAll("button").find((b) => b.text() === "Link kopieren")!;
    await btn.trigger("click");
    await flushPromises();
    expect(copy).toHaveBeenCalledWith(`${window.location.origin}/s/tok-1`);
    expect(toast).toHaveBeenCalledWith("Link kopiert", "success");
    w.unmount();
  });

  it("Widerrufen fragt nach und verschiebt die Karte zu den inaktiven", async () => {
    confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    vi.mocked(adminApi.revokeShare).mockResolvedValue(undefined);
    const w = await mountShares();
    const revoke = () =>
      w.findAll("button").find((b) => b.text() === "Widerrufen")!;

    await revoke().trigger("click");
    await flushPromises();
    expect(adminApi.revokeShare).not.toHaveBeenCalled();

    await revoke().trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: "Link für „Apfelkuchen“ widerrufen?",
        danger: true,
      }),
    );
    expect(adminApi.revokeShare).toHaveBeenCalledWith("1");
    expect(w.findAll(".share-card")).toHaveLength(0);
    expect(w.find("summary").text()).toBe("Abgelaufen oder widerrufen (3)");
    w.unmount();
  });

  it("Max. Laufzeit speichert sofort nur dieses Feld", async () => {
    vi.mocked(adminApi.updateSettings).mockResolvedValue({
      ...settings,
      max_share_days: 14,
    });
    const w = await mountShares();
    expect(daysInput(w).element.value).toBe("30");
    await daysInput(w).setValue("14");
    await flushPromises();
    expect(adminApi.updateSettings).toHaveBeenCalledWith({
      max_share_days: 14,
    });
    expect(toast).toHaveBeenCalledWith("Max. Laufzeit gespeichert", "success");
    w.unmount();
  });

  it("Max. Laufzeit außerhalb 1–365: nicht gesendet, zurückgesetzt", async () => {
    const w = await mountShares();
    for (const bad of ["0", "366", "2.5"]) {
      await daysInput(w).setValue(bad);
      await flushPromises();
      expect(daysInput(w).element.value).toBe("30");
    }
    expect(adminApi.updateSettings).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      "Max. Laufzeit: ganze Zahl von 1 bis 365 Tagen.",
      "danger",
    );
    w.unmount();
  });

  it("Max. Laufzeit: Fehler beim Speichern setzt zurück und meldet", async () => {
    vi.mocked(adminApi.updateSettings).mockRejectedValue(
      new ApiError(503, JSON.stringify({ detail: "DB weg" })),
    );
    const w = await mountShares();
    await daysInput(w).setValue("90");
    await flushPromises();
    expect(daysInput(w).element.value).toBe("30");
    expect(toast).toHaveBeenCalledWith("DB weg", "danger");
    w.unmount();
  });
});
