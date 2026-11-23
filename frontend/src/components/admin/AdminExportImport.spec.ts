import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const { store, toast, exportAll, saveBlob } = vi.hoisted(() => ({
  store: { appendRecipe: vi.fn(), setRecipe: vi.fn() },
  toast: vi.fn(),
  exportAll: vi.fn(),
  saveBlob: vi.fn(),
}));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/api/admin", () => ({ adminApi: { exportAll } }));
vi.mock("@/js/download", () => ({ saveBlob }));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ confirm: vi.fn() }),
}));

import { ApiError } from "@/api/client";
import AdminExportImport from "./AdminExportImport.vue";

const render = () => mount(AdminExportImport);

const button = (w: ReturnType<typeof render>, text: string) =>
  w.findAll("button").find((b) => b.text().includes(text));

describe("AdminExportImport", () => {
  beforeEach(() => vi.resetAllMocks());

  it("bietet Gesamtexport, ZIP- und YAML-Import, keine Rezeptliste", () => {
    const w = render();
    expect(button(w, "Gesamtexport (ZIP)")).toBeDefined();
    expect(button(w, "ZIP-Datei wählen")).toBeDefined();
    expect(button(w, "YAML-Datei wählen")).toBeDefined();
    expect(w.findAll("button")).toHaveLength(3);
    expect(w.text()).not.toContain("Neues Rezept");
    expect(w.text()).not.toContain("Beispielrezept");
    w.unmount();
  });

  it("lädt das ZIP und bietet es mit dem Namen vom Server an", async () => {
    const blob = new Blob(["zip"], { type: "application/zip" });
    let resolve!: (v: unknown) => void;
    exportAll.mockReturnValue(new Promise((r) => (resolve = r)));
    const w = render();

    await button(w, "Gesamtexport")!.trigger("click");
    expect(button(w, "Gesamtexport")!.attributes("disabled")).toBeDefined();

    resolve({ blob, filename: "my-cookbook-export-2026-11-18.zip" });
    await flushPromises();

    expect(saveBlob).toHaveBeenCalledWith(
      blob,
      "my-cookbook-export-2026-11-18.zip",
    );
    expect(button(w, "Gesamtexport")!.attributes("disabled")).toBeUndefined();
    expect(toast).not.toHaveBeenCalled();
    w.unmount();
  });

  it("ohne Dateinamen vom Server ein Standardname", async () => {
    const blob = new Blob(["zip"]);
    exportAll.mockResolvedValue({ blob, filename: null });
    const w = render();
    await button(w, "Gesamtexport")!.trigger("click");
    await flushPromises();
    expect(saveBlob).toHaveBeenCalledWith(blob, "my-cookbook-export.zip");
    w.unmount();
  });

  it("meldet einen Fehler und gibt den Knopf wieder frei", async () => {
    exportAll.mockRejectedValue(new ApiError(403, "Forbidden"));
    const w = render();
    await button(w, "Gesamtexport")!.trigger("click");
    await flushPromises();
    expect(saveBlob).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      "Gesamtexport fehlgeschlagen: API Error 403: Forbidden",
      "danger",
    );
    expect(button(w, "Gesamtexport")!.attributes("disabled")).toBeUndefined();
    w.unmount();
  });
});
