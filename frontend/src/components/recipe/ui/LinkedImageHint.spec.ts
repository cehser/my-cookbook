import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import type { Recipe } from "@/types/recipe";

const { store, toast, online } = vi.hoisted(() => ({
  store: { adoptLinkedImage: vi.fn() },
  toast: vi.fn(),
  online: { value: true },
}));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@vueuse/core", async (importOriginal) => {
  const { ref } = await import("vue");
  const flag = ref(true);
  // `online.value` aus den Tests schreibt in die reaktive Ref
  Object.defineProperty(online, "value", {
    get: () => flag.value,
    set: (v: boolean) => (flag.value = v),
  });
  return {
    ...(await importOriginal<typeof import("@vueuse/core")>()),
    useOnline: () => flag,
  };
});

import { ApiError, OfflineError } from "@/api/client";
import LinkedImageHint from "./LinkedImageHint.vue";

enableAutoUnmount(afterEach);

const render = () => mount(LinkedImageHint, { props: { recipeId: "r1" } });
const button = (w: ReturnType<typeof render>) => w.find("button");

describe("LinkedImageHint", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    online.value = true;
  });

  it("zeigt Hinweis und Knopf, als Gruppe benannt", () => {
    const w = render();
    expect(w.text()).toContain("Bild nur verlinkt");
    expect(button(w).text()).toBe("Bild übernehmen");
    const group = w.find("[role=group]");
    const title = w.find(`#${group.attributes("aria-labelledby")}`);
    expect(title.text()).toBe("Bild nur verlinkt");
  });

  it("Erfolg: Toast und `adopted` mit dem Rezept laut Server", async () => {
    const adopted = { recipe_uuid: "r1", first_image_id: "img-1" } as Recipe;
    store.adoptLinkedImage.mockResolvedValue({
      recipe: adopted,
      conflict: null,
      revision: "rev-bild",
    });
    const w = render();
    await button(w).trigger("click");
    await flushPromises();

    expect(store.adoptLinkedImage).toHaveBeenCalledWith("r1");
    expect(toast).toHaveBeenCalledWith("Bild übernommen.", "success");
    // Mit der Revision nach der Übernahme (Basis im Editor, 12.4)
    expect(w.emitted("adopted")).toEqual([[adopted, "rev-bild"]]);
  });

  it.each([
    [
      { recipe_uuid: "r1", first_image_id: "img-0" } as Recipe,
      [[{ recipe_uuid: "r1", first_image_id: "img-0" }]],
    ],
    [null, undefined],
  ])(
    "409: Hinweis mit Grund statt Fehler, `adopted` nur mit neu geladenem Rezept (%#)",
    async (recipe, emitted) => {
      store.adoptLinkedImage.mockResolvedValue({
        recipe,
        conflict: new ApiError(
          409,
          JSON.stringify({ detail: "Rezept hat schon ein Foto." }),
        ),
      });
      const w = render();
      await button(w).trigger("click");
      await flushPromises();

      expect(toast).toHaveBeenCalledExactlyOnceWith(
        "Bild nicht übernommen: Rezept hat schon ein Foto.",
        "info",
      );
      expect(w.emitted("adopted")).toEqual(emitted);
    },
  );

  it("während des Ladens gesperrt (kein zweiter Aufruf)", async () => {
    type Result = { recipe: Recipe; conflict: null };
    let resolve!: (r: Result) => void;
    store.adoptLinkedImage.mockReturnValue(
      new Promise<Result>((r) => (resolve = r)),
    );
    const w = render();
    await button(w).trigger("click");
    expect(button(w).attributes("disabled")).toBeDefined();
    expect(button(w).attributes("aria-busy")).toBe("true");
    await button(w).trigger("click");
    expect(store.adoptLinkedImage).toHaveBeenCalledOnce();

    resolve({ recipe: { recipe_uuid: "r1" } as Recipe, conflict: null });
    await flushPromises();
    expect(button(w).attributes("disabled")).toBeUndefined();
  });

  it.each([
    [
      new ApiError(
        502,
        JSON.stringify({ detail: "Bild nicht erreichbar (HTTP 404)" }),
      ),
      "Bild nicht übernommen: Bild nicht erreichbar (HTTP 404).",
    ],
    [
      new ApiError(
        422,
        JSON.stringify({ detail: "Bild ist zu groß (höchstens 5 MB)" }),
      ),
      "Bild nicht übernommen: Bild ist zu groß (höchstens 5 MB).",
    ],
    [new ApiError(403, ""), "Bild nicht übernommen: keine Berechtigung."],
    [new OfflineError(), "Bild nicht übernommen: keine Verbindung zum Server."],
  ])("Fehler: Meldung mit Grund, kein `adopted` (%#)", async (error, text) => {
    store.adoptLinkedImage.mockRejectedValue(error);
    const w = render();
    await button(w).trigger("click");
    await flushPromises();

    expect(toast).toHaveBeenCalledWith(text, "danger");
    expect(w.emitted("adopted")).toBeUndefined();
    expect(button(w).attributes("disabled")).toBeUndefined();
  });

  it("offline: Knopf gesperrt mit Hinweis, wieder online frei", async () => {
    online.value = false;
    const w = render();
    expect(button(w).attributes("disabled")).toBeDefined();
    expect(w.text()).toContain("nur mit Verbindung");
    await button(w).trigger("click");
    expect(store.adoptLinkedImage).not.toHaveBeenCalled();

    online.value = true;
    await flushPromises();
    expect(button(w).attributes("disabled")).toBeUndefined();
    expect(w.text()).not.toContain("nur mit Verbindung");
  });
});
