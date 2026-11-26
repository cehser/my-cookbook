import { afterEach, describe, expect, it, vi } from "vitest";
import { mount, RouterLinkStub } from "@vue/test-utils";
import { nextTick } from "vue";
import type { Recipe } from "@/types/recipe";

/**
 * Karten mit vorgemerktem Foto (12.8, Nacharbeit 1): echter
 * `useRecipeHelper` und echte `RecipeCard`, nur der Store ist ein reaktiver
 * Ersatz mit `queuedPhotos`.
 */
const store = vi.hoisted(() => ({
  settings: { role: "editor" },
  favorites: [] as string[],
  recipes: [] as Recipe[],
  queuedPhotos: {} as Record<string, string>,
  canEdit: false,
  canDelete: () => false,
  localStatus: () => null,
  updateReason: () => "",
  loadCompleteEntry: vi.fn(),
}));
vi.mock("@/store/recipeStore", async () => {
  const { reactive } = await import("vue");
  const live = reactive(store);
  return { useRecipeStore: () => live };
});
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("@/composables/useLocalChange", () => ({
  useLocalChange: () => ({ decide: vi.fn() }),
}));
vi.mock("@/composables/useDraftIndex", () => ({
  useDraftIndex: () => ({ hasDraft: () => false }),
}));
vi.mock("@/composables/useSessionSub", async () => {
  const { ref } = await import("vue");
  return { useSessionSub: () => ref("user-a") };
});

import { useRecipeStore } from "@/store/recipeStore";
import RecipeGrid from "./RecipeGrid.vue";

const live = useRecipeStore() as unknown as typeof store;

const row = (uuid: string, extra: Partial<Recipe> = {}) =>
  ({
    recipe_uuid: uuid,
    recipe_name: uuid,
    ingredients: [],
    steps: [],
    sections: [],
    tags: [],
    originalIndex: 0,
    ...extra,
  }) as unknown as Recipe & { originalIndex: number };

let wrapper: ReturnType<typeof mount> | null = null;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  live.queuedPhotos = {};
});

function render(recipes: (Recipe & { originalIndex: number })[]) {
  wrapper = mount(RecipeGrid, {
    props: { recipes },
    global: { stubs: { RouterLink: RouterLinkStub } },
  });
  return wrapper;
}

const card = (uuid: string) =>
  wrapper!
    .findAll(".recipe_card_container")
    .find((c) => c.find("h3").text().includes(uuid))!;

describe("RecipeGrid: vorgemerkte Fotos (12.8)", () => {
  it("vorgemerktes Foto vor Serverfoto, „entfernt“ als Platzhalter, nach dem Upload das Serverfoto", async () => {
    live.queuedPhotos = { r1: "blob:queued-r1", r2: "" };
    const recipes = [
      row("r1", { first_image_id: "img-alt" }),
      row("r2", { first_image_id: "img-2" }),
      row("r3", { first_image_id: "img-3" }),
    ];
    render(recipes);

    expect(card("r1").find("img").attributes("src")).toBe("blob:queued-r1");
    expect(card("r2").find("img").exists()).toBe(false);
    expect(card("r2").find(".card-img-placeholder").exists()).toBe(true);
    expect(card("r3").find("img").attributes("src")).toContain("img-3");

    // Nur der Store ändert sich (Abgleich nach dem Vormerken): Karte folgt
    live.queuedPhotos = { ...live.queuedPhotos, r3: "blob:queued-r3" };
    await nextTick();
    expect(card("r3").find("img").attributes("src")).toBe("blob:queued-r3");

    // Upload durch: Vormerkung weg, neue Bild-ID an der Zeile
    live.queuedPhotos = { r2: "", r3: "blob:queued-r3" };
    await wrapper!.setProps({
      recipes: [row("r1", { first_image_id: "img-neu" }), ...recipes.slice(1)],
    });
    await nextTick();
    const src = card("r1").find("img").attributes("src");
    expect(src).toContain("img-neu");
    expect(src).not.toContain("blob:");
  });
});
