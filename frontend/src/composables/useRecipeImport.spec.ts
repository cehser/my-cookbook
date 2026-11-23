import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ appendRecipe: vi.fn() }));
const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/api/images", () => ({ imageApi: { upload: vi.fn() } }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));

import { imageApi } from "@/api/images";
import { ApiError } from "@/api/client";
import {
  useImportPages,
  type ImportSource,
} from "@/composables/useImportPages";
import { useRecipeImport } from "@/composables/useRecipeImport";
import type { Recipe } from "@/types/recipe";

const page = (text: string) => new Blob([text], { type: "image/jpeg" });
const created = (id: string) => ({ status: "created", detail: { id } });

/** Zwei Seiten im Seitenzustand (Modulebene, vor jedem Test geleert). */
function twoPages() {
  const blobs = [page("1"), page("2")];
  blobs.forEach((b) => useImportPages().addPage(b, page("t")));
  return blobs;
}

/** Erkanntes Rezept in den Zustand legen, wie nach „Erkennen“. */
function recognized(from: ImportSource, recipe?: Partial<Recipe>) {
  const r = (recipe ?? {
    recipe_uuid: "lokal-1",
    recipe_name: "Apfelkuchen",
  }) as Recipe;
  const state = useImportPages();
  state.result.value = r;
  state.resultFrom.value = from;
  state.rawJson.value = "{}";
  return r;
}

const warnings = () =>
  toast.mock.calls.filter((c) => c[1] === "warning").map((c) => c[0]);

describe("useRecipeImport", () => {
  const onImported = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    useImportPages().resetImport();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("Foto-Weg: legt an, lädt die Seiten in Reihenfolge hoch, meldet, setzt zurück, navigiert", async () => {
    const blobs = twoPages();
    recognized("images");
    useImportPages().textInput.value = "Notiz";
    store.appendRecipe.mockResolvedValue(created("srv-1"));
    vi.mocked(imageApi.upload).mockResolvedValue({} as never);
    const order: string[] = [];
    onImported.mockImplementation(() => order.push("imported"));
    push.mockImplementation(async () => order.push("push"));
    const { importRecipe, importing } = useRecipeImport({ onImported });

    expect(await importRecipe()).toBe(true);

    expect(vi.mocked(imageApi.upload).mock.calls).toEqual([
      ["srv-1", blobs[0], "source"],
      ["srv-1", blobs[1], "source"],
    ]);
    expect(toast).toHaveBeenCalledWith(
      'Rezept "Apfelkuchen" importiert.',
      "success",
    );
    expect(warnings()).toEqual([]);
    const state = useImportPages();
    expect(state.pages.value).toEqual([]);
    expect(state.result.value).toBeNull();
    expect(state.rawJson.value).toBeNull();
    expect(state.textInput.value).toBe("");
    expect(push).toHaveBeenCalledWith("/edit/srv-1/apfelkuchen");
    expect(order).toEqual(["imported", "push"]);
    expect(importing.value).toBe(false);
  });

  it("Upload-Fehler einzelner Seiten wird gemeldet, das Rezept bleibt", async () => {
    twoPages();
    recognized("images");
    store.appendRecipe.mockResolvedValue(created("srv-2"));
    vi.mocked(imageApi.upload)
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce(new Error("413"));
    const { importRecipe } = useRecipeImport();

    expect(await importRecipe()).toBe(true);

    expect(imageApi.upload).toHaveBeenCalledTimes(2);
    expect(warnings()).toEqual([
      "Vorlage: Seite 2 von 2 konnte nicht gespeichert werden.",
    ]);
    expect(push).toHaveBeenCalledWith("/edit/srv-2/apfelkuchen");
  });

  it("local: kein Upload, Hinweis „wird übertragen“, Navigation mit lokaler UUID", async () => {
    twoPages();
    recognized("images");
    store.appendRecipe.mockResolvedValue({ status: "local" });
    const { importRecipe } = useRecipeImport();

    expect(await importRecipe()).toBe(true);

    expect(imageApi.upload).not.toHaveBeenCalled();
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toContain(
      "wird beim nächsten Online-Start übertragen",
    );
    expect(warnings()[0]).toContain("Vorlage wurde nicht gespeichert");
    expect(push).toHaveBeenCalledWith("/edit/lokal-1/apfelkuchen");
  });

  it("failed: Meldung im Zustand, keine Navigation, Ergebnis und Seiten bleiben", async () => {
    twoPages();
    recognized("images");
    store.appendRecipe.mockResolvedValue({
      status: "failed",
      error: new ApiError(403, "forbidden"),
    });
    const { importRecipe, importing } = useRecipeImport({ onImported });

    expect(await importRecipe()).toBe(false);

    const state = useImportPages();
    expect(state.error.value).toBe(
      "Rezept nicht angelegt: keine Berechtigung.",
    );
    expect(state.result.value).not.toBeNull();
    expect(imageApi.upload).not.toHaveBeenCalled();
    expect(onImported).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(state.pages.value).toHaveLength(2);
    expect(importing.value).toBe(false);
  });

  it("Text-Weg: keine Vorlage, auch wenn Seiten liegen", async () => {
    twoPages();
    recognized("text");
    store.appendRecipe.mockResolvedValue(created("srv-3"));
    const { importRecipe } = useRecipeImport();

    await importRecipe();

    expect(imageApi.upload).not.toHaveBeenCalled();
    expect(warnings()).toEqual([]);
  });

  it("vergibt eine UUID, wenn das Rezept keine hat", async () => {
    const r = recognized("text", { recipe_name: "Apfelkuchen" });
    store.appendRecipe.mockResolvedValue({ status: "local" });
    const { importRecipe } = useRecipeImport();

    await importRecipe();

    expect(r.recipe_uuid).toBeTruthy();
    expect(push).toHaveBeenCalledWith(`/edit/${r.recipe_uuid}/apfelkuchen`);
  });

  it("Status gilt über Aufrufer hinweg: zweiter Aufruf während des Speicherns legt nichts an", async () => {
    recognized("text");
    let resolve!: (v: unknown) => void;
    store.appendRecipe.mockImplementation(
      () => new Promise((res) => (resolve = res)),
    );
    const first = useRecipeImport();
    const running = first.importRecipe();

    // Zweite Instanz, wie nach Schließen und Wiederöffnen des Sheets
    const second = useRecipeImport();
    expect(second.importing.value).toBe(true);
    expect(await second.importRecipe()).toBe(false);

    resolve(created("srv-4"));
    expect(await running).toBe(true);
    expect(store.appendRecipe).toHaveBeenCalledOnce();
    expect(second.importing.value).toBe(false);
  });

  it("ohne Ergebnis: nichts", async () => {
    const { importRecipe } = useRecipeImport();
    expect(await importRecipe()).toBe(false);
    expect(store.appendRecipe).not.toHaveBeenCalled();
  });
});
