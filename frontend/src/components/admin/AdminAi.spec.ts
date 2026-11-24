import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const { ApiError } = vi.hoisted(() => ({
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
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    testAiConnection: vi.fn(),
  },
}));
vi.mock("@/api/client", async (orig) => ({
  ...(await orig<typeof import("@/api/client")>()),
  ApiError,
}));

import { adminApi } from "@/api/admin";
import AdminAi from "./AdminAi.vue";

const stored = {
  max_share_days: 30,
  ai_model_text: "modell-text",
  ai_model_image: "modell-bild",
  openai_key_configured: true,
};

const tested = {
  ok: false,
  models: [
    { purpose: "Text/URL", model: "neu-text", available: true },
    { purpose: "Foto", model: "neu-bild", available: false },
  ],
};

async function mountAi(settings: object = stored) {
  vi.mocked(adminApi.getSettings).mockResolvedValue(settings as typeof stored);
  const w = mount(AdminAi);
  await flushPromises();
  return w;
}

const runButton = (w: Awaited<ReturnType<typeof mountAi>>) =>
  w.findAll("button").find((b) => b.text().includes("Speichern und prüfen"))!;

describe("AdminAi", () => {
  beforeEach(() => vi.resetAllMocks());

  it("speichert geänderte Modelle, prüft danach und zeigt das Ergebnis je Modell", async () => {
    vi.mocked(adminApi.updateSettings).mockResolvedValue({
      ...stored,
      ai_model_text: "neu-text",
      ai_model_image: "neu-bild",
    });
    vi.mocked(adminApi.testAiConnection).mockResolvedValue(tested);
    const w = await mountAi();
    await w.find("#ai-model-text").setValue(" neu-text ");
    await w.find("#ai-model-image").setValue("neu-bild");
    await runButton(w).trigger("click");
    await flushPromises();

    // Nur die Modelle: die Share-Laufzeit gehört zu den geteilten Links
    expect(adminApi.updateSettings).toHaveBeenCalledWith({
      ai_model_text: "neu-text",
      ai_model_image: "neu-bild",
    });
    expect(adminApi.testAiConnection).toHaveBeenCalledOnce();
    expect(
      vi.mocked(adminApi.updateSettings).mock.invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(adminApi.testAiConnection).mock.invocationCallOrder[0]!,
    );
    const rows = w.findAll("[data-testid=ai-result] li");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.text()).toContain("Text/URL");
    expect(rows[0]!.text()).toContain("verfügbar");
    expect(rows[1]!.text()).toContain("nicht verfügbar");
    expect(w.text()).toContain("Modelle gespeichert.");
    w.unmount();
  });

  it("sendet nur das geänderte Modell (Backend prüft nur gesendete)", async () => {
    vi.mocked(adminApi.updateSettings).mockResolvedValue({
      ...stored,
      ai_model_image: "neu-bild",
    });
    vi.mocked(adminApi.testAiConnection).mockResolvedValue(tested);
    const w = await mountAi();
    await w.find("#ai-model-image").setValue("neu-bild");
    await runButton(w).trigger("click");
    await flushPromises();
    expect(adminApi.updateSettings).toHaveBeenCalledWith({
      ai_model_image: "neu-bild",
    });
    expect((w.find("#ai-model-text").element as HTMLInputElement).value).toBe(
      "modell-text",
    );
    expect(w.text()).toContain("Modelle gespeichert.");
    w.unmount();
  });

  it("prüft unveränderte Modelle ohne zu speichern", async () => {
    vi.mocked(adminApi.testAiConnection).mockResolvedValue(tested);
    const w = await mountAi();
    await runButton(w).trigger("click");
    await flushPromises();
    expect(adminApi.updateSettings).not.toHaveBeenCalled();
    expect(adminApi.testAiConnection).toHaveBeenCalledOnce();
    expect(w.text()).not.toContain("Modelle gespeichert.");
    w.unmount();
  });

  it("Ablehnung beim Speichern: Meldung, Felder zurück, keine Prüfung", async () => {
    vi.mocked(adminApi.updateSettings).mockRejectedValue(
      new ApiError(422, JSON.stringify({ detail: "Modell unbekannt" })),
    );
    const w = await mountAi();
    await w.find("#ai-model-text").setValue("gibt-es-nicht");
    await runButton(w).trigger("click");
    await flushPromises();
    expect(w.find("[role=alert]").text()).toBe("Modell unbekannt");
    expect((w.find("#ai-model-text").element as HTMLInputElement).value).toBe(
      "modell-text",
    );
    expect(adminApi.testAiConnection).not.toHaveBeenCalled();
    expect(runButton(w).attributes("disabled")).toBeUndefined();
    w.unmount();
  });

  it("Fehler der Prüfung ohne Detail: Standardtext", async () => {
    vi.mocked(adminApi.testAiConnection).mockRejectedValue(
      new Error("Netz weg"),
    );
    const w = await mountAi();
    await runButton(w).trigger("click");
    await flushPromises();
    expect(w.find("[role=alert]").text()).toBe("Prüfung fehlgeschlagen");
    w.unmount();
  });

  it("zeigt den Schlüssel-Status, nie einen Schlüssel; ohne Schlüssel kein Prüfen", async () => {
    const w = await mountAi({ ...stored, openai_api_key: "sk-geheim" });
    expect(w.find("[data-testid=ai-key]").text()).toBe("gesetzt");
    expect(w.html()).not.toContain("sk-geheim");
    w.unmount();

    const ohne = await mountAi({ ...stored, openai_key_configured: false });
    expect(ohne.find("[data-testid=ai-key]").text()).toBe("fehlt");
    expect(ohne.text()).toContain("OPENAI_API_KEY");
    expect(runButton(ohne).attributes("disabled")).toBeDefined();
    ohne.unmount();
  });
});
