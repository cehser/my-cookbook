import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, toast, choose } = vi.hoisted(() => ({
  store: {
    updateStates: {} as Record<string, { state: string }>,
    recipes: [{ recipe_uuid: "r1", recipe_name: "Lasagne" }],
    keepMine: vi.fn(),
    discardMine: vi.fn(),
    keepAsCopy: vi.fn(),
    recreateRecipe: vi.fn(),
  },
  toast: vi.fn(),
  choose: vi.fn(),
}));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ choose }),
}));

import { OfflineError } from "@/api/client";
import {
  MINE_DEFERRED_TEXT,
  MINE_QUEUED_TEXT,
  useLocalChange,
} from "./useLocalChange";

beforeEach(() => {
  vi.resetAllMocks();
  store.updateStates = { r1: { state: "conflict" } };
});

describe("useLocalChange (12.6, Nacharbeit 1)", () => {
  it.each([
    ["transferred", null],
    ["conflict", null],
    ["deferred", MINE_DEFERRED_TEXT],
    ["queued", MINE_QUEUED_TEXT],
  ] as const)(
    "Meine übernehmen, Ausgang %s: passende Meldung",
    async (status, text) => {
      choose.mockResolvedValue("mine");
      store.keepMine.mockResolvedValue({ status });
      expect(await useLocalChange().decide("r1")).toEqual({ choice: "mine" });
      if (text) expect(toast).toHaveBeenCalledExactlyOnceWith(text, "info");
      // Übertragen bzw. erneuter Konflikt: meldet der Toast der Übertragung
      else expect(toast).not.toHaveBeenCalled();
    },
  );

  it("Konflikt-Sheet nennt, dass die Kopie kein Foto vom Server übernimmt", async () => {
    choose.mockResolvedValue(null);
    await useLocalChange().decide("r1");
    expect(choose.mock.calls[0][0].text).toContain("ohne das Foto vom Server");
  });

  it("Verwerfen ohne bekannten Serverstand offline: Meldung, nichts verworfen", async () => {
    store.updateStates = { r1: { state: "rejected" } };
    choose.mockResolvedValue("theirs");
    store.discardMine.mockResolvedValue({
      status: "failed",
      error: new OfflineError(),
    });
    expect(await useLocalChange().decide("r1")).toBeNull();
    expect(toast.mock.calls[0][0]).toContain("erst mit Verbindung");
  });

  it("Kopie ohne umgeschlüsselte Fotos: Warnung, Konflikt bleibt", async () => {
    choose.mockResolvedValue("copy");
    store.keepAsCopy.mockResolvedValue({
      status: "copied",
      incomplete: true,
      result: { status: "created" },
      recipe: { recipe_uuid: "k1", recipe_name: "Lasagne (meine Fassung)" },
    });
    expect(await useLocalChange().decide("r1")).toBeNull();
    expect(toast.mock.calls[0]).toEqual([
      expect.stringContaining("Der Konflikt bleibt offen."),
      "warning",
    ]);
  });
});
