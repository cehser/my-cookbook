import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const { store, toast, exportAll, saveBlob } = vi.hoisted(() => ({
  store: { appendRecipe: vi.fn() },
  toast: vi.fn(),
  exportAll: vi.fn(),
  saveBlob: vi.fn(),
}));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/api/admin", () => ({ adminApi: { exportAll } }));
vi.mock("@/js/download", () => ({ saveBlob }));

import { ApiError } from "@/api/client";
import AdminExportImport from "./AdminExportImport.vue";

const render = () => mount(AdminExportImport);

const button = (w: ReturnType<typeof render>, text: string) =>
  w.findAll("button").find((b) => b.text().includes(text));

describe("AdminExportImport", () => {
  beforeEach(() => vi.resetAllMocks());

  it("bietet nur Gesamtexport und YAML-Import, keine Rezeptliste", () => {
    const w = render();
    expect(button(w, "Gesamtexport (ZIP)")).toBeDefined();
    expect(button(w, "YAML-Datei wählen")).toBeDefined();
    expect(w.findAll("button")).toHaveLength(2);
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

  it("importiert eine YAML-Datei als neues Rezept mit frischer ID", async () => {
    store.appendRecipe.mockResolvedValue({ status: "created" });
    const w = render();
    const input = w.find("input[type=file]");
    const file = new File(
      ["recipe_uuid: alt\nrecipe_name: Apfelkuchen\n"],
      "apfel.yaml",
    );
    Object.defineProperty(input.element, "files", { value: [file] });
    await input.trigger("change");
    await vi.waitFor(() => expect(toast).toHaveBeenCalled());

    const recipe = store.appendRecipe.mock.calls[0]![0];
    expect(recipe.recipe_name).toBe("Apfelkuchen");
    expect(recipe.recipe_uuid).not.toBe("alt");
    w.unmount();
  });
});
