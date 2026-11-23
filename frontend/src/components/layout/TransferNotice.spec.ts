import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";

const { store, toast } = vi.hoisted(() => ({
  store: {
    transferReport: null as unknown,
    deleteRejected: null as unknown,
  },
  toast: vi.fn(),
}));

vi.mock("@/store/recipeStore", async () => {
  const { reactive } = await import("vue");
  const live = reactive(store);
  return { useRecipeStore: () => live };
});
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));

import { ApiError } from "@/api/client";
import { useRecipeStore } from "@/store/recipeStore";
import TransferNotice from "./TransferNotice.vue";

describe("TransferNotice", () => {
  it("abgelehnte verzögerte Löschung: Toast mit Namen und Grund (U.18)", async () => {
    const w = mount(TransferNotice);
    const live = useRecipeStore() as unknown as typeof store;

    live.deleteRejected = {
      recipe_name: "Apfelkuchen",
      error: new ApiError(403, ""),
    };
    await nextTick();

    expect(toast).toHaveBeenCalledWith(
      "Rezept „Apfelkuchen“ nicht gelöscht: keine Berechtigung.",
      "danger",
    );
    w.unmount();
  });
});
