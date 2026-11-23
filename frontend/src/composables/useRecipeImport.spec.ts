import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const store = vi.hoisted(() => ({ appendRecipe: vi.fn() }));
const push = vi.hoisted(() => vi.fn());

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/api/images", () => ({ imageApi: { upload: vi.fn() } }));

import { imageApi } from "@/api/images";
import {
  useImportPages,
  type ImportSource,
} from "@/composables/useImportPages";
import { useRecipeImport } from "@/composables/useRecipeImport";
import { resetStagedRecipes, useNewRecipe } from "@/composables/useNewRecipe";
import type { Recipe } from "@/types/recipe";

const page = (text: string) => new Blob([text], { type: "image/jpeg" });

/** Zwei Seiten im Seitenzustand (Modulebene, vor jedem Test geleert). */
function twoPages() {
  const blobs = [page("1"), page("2")];
  blobs.forEach((b) => useImportPages().addPage(b, page("t")));
  return blobs;
}

/** Erkanntes Rezept in den Zustand legen, wie nach „Erkennen“. */
function recognized(from: ImportSource) {
  const r = {
    recipe_uuid: "lokal-1",
    recipe_name: "Apfelkuchen",
    ingredients: [],
    steps: [{ step: "Backen", section: "" }],
    sections: [{ section: "" }],
    lastUpdated: "",
  } as Recipe;
  const state = useImportPages();
  state.result.value = r;
  state.resultFrom.value = from;
  state.rawJson.value = "{}";
  return r;
}

/** Was der Editor beim Öffnen der Ziel-URL bekäme */
function openedEditor(id: string) {
  const current = ref<Recipe | null>(null);
  const mode = useNewRecipe({
    id,
    flagged: true,
    known: false,
    current,
    isLoaded: ref(false),
  });
  return { current, mode };
}

describe("useRecipeImport (7.1: direkt in den Editor)", () => {
  const onOpened = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    useImportPages().resetImport();
    resetStagedRecipes();
  });

  it("Foto-Weg: kein Anlegen, Editor im Modus „neu“ mit den Seiten als Vorlage, Zustand geleert", async () => {
    const blobs = twoPages();
    recognized("images");
    useImportPages().textInput.value = "Notiz";
    const order: string[] = [];
    onOpened.mockImplementation(() => order.push("opened"));
    push.mockImplementation(async () => order.push("push"));

    expect(await useRecipeImport({ onOpened }).openInEditor()).toBe(true);

    // Kein POST, kein Upload: angelegt wird erst beim Speichern im Editor
    expect(store.appendRecipe).not.toHaveBeenCalled();
    expect(imageApi.upload).not.toHaveBeenCalled();
    expect(order).toEqual(["opened", "push"]);
    expect(push).toHaveBeenCalledWith("/edit/lokal-1/apfelkuchen?neu=1");
    const state = useImportPages();
    expect(state.pages.value).toEqual([]);
    expect(state.result.value).toBeNull();
    expect(state.textInput.value).toBe("");

    const { current, mode } = openedEditor("lokal-1");
    expect(mode.isNew.value).toBe(true);
    expect(current.value?.recipe_name).toBe("Apfelkuchen");
    expect(mode.initialSources).toEqual(blobs);
    // Erkanntes Rezept gilt als Änderung: Ausgangsstand leer
    expect(mode.baseline()?.recipe_name).toBe("");
  });

  it("Text-Weg: ohne Vorlage", async () => {
    twoPages(); // Seiten aus einem früheren Versuch gehören nicht dazu
    recognized("text");
    await useRecipeImport().openInEditor();
    expect(openedEditor("lokal-1").mode.initialSources).toEqual([]);
  });

  it("ohne Ergebnis: nichts", async () => {
    expect(await useRecipeImport({ onOpened }).openInEditor()).toBe(false);
    expect(push).not.toHaveBeenCalled();
    expect(onOpened).not.toHaveBeenCalled();
  });
});
