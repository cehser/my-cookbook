import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive, ref } from "vue";
import type { Recipe } from "@/types/recipe";

const { store, router, route, toast } = vi.hoisted(() => ({
  store: { recipes: [] as Recipe[], appendRecipe: vi.fn() },
  router: { replace: vi.fn() },
  route: { query: {} as Record<string, string> },
  toast: vi.fn(),
}));
const live = reactive(store);

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => live }));
vi.mock("vue-router", () => ({
  useRouter: () => router,
  useRoute: () => route,
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));

import { ApiError } from "@/api/client";
import {
  resetStagedRecipes,
  stageNewRecipe,
  useNewRecipe,
} from "@/composables/useNewRecipe";

const EXISTING = {
  recipe_uuid: "r1",
  recipe_name: "Apfelkuchen",
  ingredients: [{ name: "Äpfel", amounts: [], section: "" }],
  steps: [],
  sections: [{ section: "" }],
  lastUpdated: "",
} as unknown as Recipe;

function setup(id: string, { flagged = true, changed = false } = {}) {
  route.query = flagged ? { neu: "1" } : {};
  const current = ref<Recipe | null>(null);
  const isLoaded = ref(false);
  const onKnown = vi.fn();
  const mode = useNewRecipe({
    id,
    current,
    isLoaded,
    hasChanges: () => changed,
    onKnown,
  });
  return { mode, current, isLoaded, onKnown };
}

beforeEach(() => {
  vi.resetAllMocks();
  live.recipes = [];
  resetStagedRecipes();
});

describe("useNewRecipe (7.1)", () => {
  it("Kennzeichen mit unbekannter ID: neu, leeres Rezept, geladen ohne GET", () => {
    const { mode, current, isLoaded } = setup("n1");
    expect(mode.isNew.value).toBe(true);
    expect(isLoaded.value).toBe(true);
    expect(current.value).toMatchObject({ recipe_uuid: "n1", recipe_name: "" });
    expect(mode.baseline()?.recipe_uuid).toBe("n1");
  });

  it("ohne Kennzeichen bzw. ID in der Liste: kein Modus „neu“", () => {
    expect(setup("n1", { flagged: false }).mode.isNew.value).toBe(false);
    live.recipes = [EXISTING];
    const { mode, current } = setup("r1");
    expect(mode.isNew.value).toBe(false);
    expect(current.value).toBeNull();
    expect(mode.baseline()).toBeNull();
  });

  it("S1: Liste kommt nach (Kaltstart, Deep-Link): ohne Änderung normaler Modus", async () => {
    const { mode, onKnown } = setup("r1");
    expect(mode.isNew.value).toBe(true);
    live.recipes = [EXISTING];
    await nextTick();
    expect(mode.isNew.value).toBe(false);
    expect(onKnown).toHaveBeenCalledWith(EXISTING);
    expect(router.replace).toHaveBeenCalledWith("/edit/r1/apfelkuchen");
  });

  it("Rezept kommt per push in die vorhandene Liste: ebenso normaler Modus", async () => {
    live.recipes = [{ ...EXISTING, recipe_uuid: "anderes" }];
    const { mode, onKnown } = setup("r1");
    expect(mode.isNew.value).toBe(true);
    live.recipes.push(EXISTING);
    await nextTick();
    expect(mode.isNew.value).toBe(false);
    expect(onKnown).toHaveBeenCalledOnce();
  });

  it("S1: Liste kommt nach, aber schon geändert: bleibt neu, Anlegen mit `onlyNew` scheitert sicher am 409", async () => {
    const { mode, onKnown } = setup("r1", { changed: true });
    live.recipes = [EXISTING];
    await nextTick();
    expect(mode.isNew.value).toBe(true);
    expect(onKnown).not.toHaveBeenCalled();

    store.appendRecipe.mockResolvedValue({
      status: "failed",
      error: new ApiError(409, "da"),
    });
    expect(await mode.create({ ...EXISTING, recipe_name: "Neu" })).toBeNull();
    expect(store.appendRecipe.mock.calls[0][1]).toEqual({ onlyNew: true });
    expect(toast).toHaveBeenCalledWith(
      "Rezept nicht angelegt: ID bereits vergeben.",
      "danger",
    );
    expect(mode.isNew.value).toBe(true);
  });

  it("S2: nach dem Anlegen kein Ausgangsstand mehr (Verwerfen setzt auf den gespeicherten Stand)", async () => {
    const { mode } = setup("n1");
    store.appendRecipe.mockResolvedValue({
      status: "created",
      detail: { id: "n1" },
    });
    expect(await mode.create({ ...EXISTING, recipe_uuid: "n1" })).toBe(
      "created",
    );
    expect(mode.isNew.value).toBe(false);
    expect(mode.baseline()).toBeNull();
    expect(toast).toHaveBeenCalledWith("Gespeichert.", "success");
    expect(router.replace).toHaveBeenCalledWith("/edit/n1/apfelkuchen");
  });

  it("eigenes Anlegen löst den Wechsel über die Liste nicht aus", async () => {
    const { mode, onKnown } = setup("n1");
    store.appendRecipe.mockImplementation(async () => {
      // wie insertCreated: Liste ändert sich vor der Antwort
      live.recipes = [{ ...EXISTING, recipe_uuid: "n1" }];
      await nextTick();
      return { status: "created", detail: { id: "n1" } };
    });
    await mode.create({ ...EXISTING, recipe_uuid: "n1" });
    await nextTick();
    expect(onKnown).not.toHaveBeenCalled();
  });

  it("Vorlage mit `changed` (KI): Ausgangsstand leer; Duplikat: die Vorlage", () => {
    stageNewRecipe({ ...EXISTING, recipe_uuid: "k1" }, { changed: true });
    expect(setup("k1").mode.baseline()?.recipe_name).toBe("");
    stageNewRecipe({ ...EXISTING, recipe_uuid: "d1" });
    expect(setup("d1").mode.baseline()?.recipe_name).toBe("Apfelkuchen");
  });
});
