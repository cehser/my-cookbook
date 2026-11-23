import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const { store, importAll, confirm } = vi.hoisted(() => ({
  store: { loadRecipesFromApi: vi.fn() },
  importAll: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/api/admin", () => ({ adminApi: { importAll } }));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ confirm }),
}));

import { ApiError, ApiTimeoutError } from "@/api/client";
import type { ImportSummary } from "@/api/admin";
import AdminZipImport from "./AdminZipImport.vue";

const render = () =>
  mount({
    components: { AdminZipImport },
    template: "<ul><AdminZipImport /></ul>",
  });

async function pick(w: ReturnType<typeof render>) {
  const input = w.find("[data-testid=zip-input]");
  const file = new File(["zip"], "export.zip", { type: "application/zip" });
  Object.defineProperty(input.element, "files", {
    value: [file],
    configurable: true,
  });
  await input.trigger("change");
  return file;
}

const summary: ImportSummary = {
  created: 2,
  skipped: 1,
  overwritten: 0,
  failed: 1,
  images: 3,
  errors: [{ id: "abc", recipe_name: "Kaputt", reason: "Ungültige Daten" }],
};

describe("AdminZipImport", () => {
  beforeEach(() => vi.resetAllMocks());

  it("lädt hoch, zeigt Fortschritt und die Zusammenfassung mit Fehlerliste", async () => {
    let progress!: (loaded: number, total: number) => void;
    let resolve!: (s: ImportSummary) => void;
    importAll.mockImplementation((_f, _c, onProgress) => {
      progress = onProgress;
      return new Promise((r) => (resolve = r));
    });
    const w = render();

    const file = await pick(w);
    expect(importAll).toHaveBeenCalledWith(file, "skip", expect.any(Function));
    expect(confirm).not.toHaveBeenCalled();
    expect(w.find("button").attributes("disabled")).toBeDefined();

    progress(25, 100);
    await flushPromises();
    expect(w.text()).toContain("Hochladen 25 %");
    progress(100, 100);
    await flushPromises();
    expect(w.text()).toContain("werden verarbeitet");

    resolve(summary);
    await flushPromises();
    const result = w.find("[data-testid=import-summary]");
    expect(result.text()).toContain(
      "2 angelegt, 1 übersprungen, 0 überschrieben, 1 Fehler (3 Bilder).",
    );
    expect(result.find("details summary").text()).toBe("Fehler anzeigen (1)");
    expect(result.find("details li").text()).toContain(
      "Kaputt (abc): Ungültige Daten",
    );
    expect(store.loadRecipesFromApi).toHaveBeenCalled();
    expect(w.find("button").attributes("disabled")).toBeUndefined();
    w.unmount();
  });

  it("Überschreiben fragt vorher nach; Abbrechen lädt nichts hoch", async () => {
    confirm.mockResolvedValue(false);
    const w = render();
    await w.find("select").setValue("overwrite");
    await pick(w);
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ confirmLabel: "Überschreiben", danger: true }),
    );
    expect(importAll).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    importAll.mockResolvedValue({ ...summary, errors: [], failed: 0 });
    await pick(w);
    await flushPromises();
    expect(importAll).toHaveBeenCalledWith(
      expect.any(File),
      "overwrite",
      expect.any(Function),
    );
    expect(w.find("details").exists()).toBe(false);
    w.unmount();
  });

  const RUNNING =
    "Keine Antwort vom Server. Der Import läuft möglicherweise noch: " +
    "Rezeptliste später neu laden und prüfen, nicht erneut mit „Überschreiben“ starten.";

  it.each([
    ["504 vom Proxy", new ApiError(504, "Gateway Time-out")],
    ["Timeout nach dem Upload", new ApiTimeoutError(1800_000)],
    ["Verbindung weg nach dem Upload", new TypeError("Network request failed")],
  ])("%s: Import läuft womöglich weiter", async (_label, err) => {
    importAll.mockImplementation(async (_f, _c, onProgress) => {
      onProgress(100, 100);
      throw err;
    });
    const w = render();
    await pick(w);
    await flushPromises();
    expect(w.find("[role=alert]").text()).toBe(RUNNING);
    expect(w.find("button").attributes("disabled")).toBeUndefined();
    w.unmount();
  });

  it("Verbindung weg während des Uploads: normaler Fehler", async () => {
    importAll.mockImplementation(async (_f, _c, onProgress) => {
      onProgress(40, 100);
      throw new TypeError("Network request failed");
    });
    const w = render();
    await pick(w);
    await flushPromises();
    expect(w.find("[role=alert]").text()).toBe(
      "Import fehlgeschlagen: keine Verbindung zum Server",
    );
    w.unmount();
  });

  it("meldet den Grund vom Server und bleibt bedienbar", async () => {
    importAll.mockRejectedValue(
      new ApiError(422, JSON.stringify({ detail: "Kein my-cookbook-Export" })),
    );
    const w = render();
    await pick(w);
    await flushPromises();
    expect(w.find("[role=alert]").text()).toBe(
      "Import fehlgeschlagen: Kein my-cookbook-Export",
    );
    expect(w.find("button").attributes("disabled")).toBeUndefined();
    expect(w.find("select").attributes("disabled")).toBeUndefined();
    expect(store.loadRecipesFromApi).not.toHaveBeenCalled();
    w.unmount();
  });
});
