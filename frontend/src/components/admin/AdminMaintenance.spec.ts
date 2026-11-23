import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const { confirm, store } = vi.hoisted(() => ({
  confirm: vi.fn(),
  store: { loadRecipesFromApi: vi.fn() },
}));

vi.mock("@/api/admin", () => ({
  adminApi: {
    countExternalImages: vi.fn(),
    migrateImages: vi.fn(),
    cleanupImages: vi.fn(),
    stripImageIds: vi.fn(),
  },
}));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ confirm }),
}));
vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));

import { adminApi } from "@/api/admin";
import AdminMaintenance from "./AdminMaintenance.vue";

async function mountMaintenance(count: number) {
  vi.mocked(adminApi.countExternalImages).mockResolvedValue({ count });
  const w = mount(AdminMaintenance);
  await flushPromises();
  return w;
}

const button = (w: Awaited<ReturnType<typeof mountMaintenance>>, t: string) =>
  w.findAll("button").find((b) => b.text().includes(t));

describe("AdminMaintenance", () => {
  beforeEach(() => vi.resetAllMocks());

  it("bei 0 verlinkten Bildern kein Knopf „Bilder übernehmen“", async () => {
    const w = await mountMaintenance(0);
    expect(w.find("[data-testid=external-count]").text()).toBe(
      "Alle Bilder liegen auf dem Server.",
    );
    expect(button(w, "Bilder übernehmen")).toBeUndefined();
    w.unmount();
  });

  it("ohne Zählwert (Fehler) kein Knopf", async () => {
    vi.mocked(adminApi.countExternalImages).mockRejectedValue(new Error("x"));
    const w = mount(AdminMaintenance);
    await flushPromises();
    expect(w.find("[data-testid=external-count]").text()).toBe(
      "Anzahl nicht verfügbar.",
    );
    expect(button(w, "Bilder übernehmen")).toBeUndefined();
    w.unmount();
  });

  it("zeigt die Anzahl; Übernehmen nach Rückfrage mit Ergebnis und neuer Zählung", async () => {
    const w = await mountMaintenance(3);
    expect(w.find("[data-testid=external-count]").text()).toBe(
      "3 Rezepte zeigen ein Bild nur per Link.",
    );

    confirm.mockResolvedValue(false);
    await button(w, "Bilder übernehmen")!.trigger("click");
    await flushPromises();
    expect(adminApi.migrateImages).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    vi.mocked(adminApi.migrateImages).mockResolvedValue({
      total_candidates: 3,
      migrated: 2,
      failed: 1,
    });
    vi.mocked(adminApi.countExternalImages).mockResolvedValue({ count: 1 });
    await button(w, "Bilder übernehmen")!.trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "Bilder von 3 Rezepten übernehmen?" }),
    );
    expect(w.find("[data-testid=migrate-result]").text()).toBe(
      "2 übernommen, 1 nicht erreichbar.",
    );
    expect(w.find("[data-testid=external-count]").text()).toBe(
      "1 Rezept zeigt ein Bild nur per Link.",
    );
    expect(store.loadRecipesFromApi).toHaveBeenCalled();
    w.unmount();
  });

  it("Bereinigen fragt nach und zeigt das Ergebnis", async () => {
    const w = await mountMaintenance(0);

    confirm.mockResolvedValue(false);
    await button(w, "Bereinigen")!.trigger("click");
    await flushPromises();
    expect(adminApi.cleanupImages).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    vi.mocked(adminApi.cleanupImages).mockResolvedValue({
      checked: 5,
      removed: 2,
      remaining: 3,
    });
    vi.mocked(adminApi.stripImageIds).mockResolvedValue({ cleaned: 0 });
    await button(w, "Bereinigen")!.trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: "Verwaiste Bilder bereinigen?",
        danger: true,
      }),
    );
    expect(w.find("[data-testid=cleanup-result]").text()).toBe(
      "2 verwaiste Bild-Einträge entfernt.",
    );
    w.unmount();
  });

  it("Bereinigen ohne Funde und mit Fehler", async () => {
    confirm.mockResolvedValue(true);
    vi.mocked(adminApi.cleanupImages).mockResolvedValue({
      checked: 5,
      removed: 0,
      remaining: 5,
    });
    vi.mocked(adminApi.stripImageIds).mockResolvedValue({ cleaned: 0 });
    const w = await mountMaintenance(0);
    await button(w, "Bereinigen")!.trigger("click");
    await flushPromises();
    expect(w.find("[data-testid=cleanup-result]").text()).toBe(
      "Nichts zu bereinigen.",
    );
    expect(store.loadRecipesFromApi).not.toHaveBeenCalled();

    vi.mocked(adminApi.cleanupImages).mockRejectedValue(new Error("503"));
    await button(w, "Bereinigen")!.trigger("click");
    await flushPromises();
    expect(w.find("[data-testid=cleanup-result]").text()).toBe(
      "Fehlgeschlagen: 503",
    );
    w.unmount();
  });
});
