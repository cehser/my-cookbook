import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";

const { store, toast } = vi.hoisted(() => ({
  store: {
    transferReport: null as unknown,
    deleteRejected: null as unknown,
    imageUploadReport: null as unknown,
    updateReport: null as unknown,
  },
  toast: vi.fn(),
}));
const decide = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/composables/useLocalChange", () => ({
  useLocalChange: () => ({ decide }),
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

  it("verworfene Foto-Uploads nach der Übertragung: Hinweis (7.1)", async () => {
    toast.mockClear();
    const w = mount(TransferNotice);
    const live = useRecipeStore() as unknown as typeof store;

    live.imageUploadReport = { uploaded: 0, dropped: 1, remaining: 0 };
    await nextTick();

    expect(toast).toHaveBeenCalledWith(
      "Foto eines Rezepts konnte nicht übertragen werden und wurde verworfen.",
      "warning",
    );
    w.unmount();
  });

  it("vorgemerkte Änderungen (12.6): übertragen, abgelehnt, Entscheidung mit „Ansehen“", async () => {
    toast.mockClear();
    const w = mount(TransferNotice);
    const live = useRecipeStore() as unknown as typeof store;

    live.updateReport = {
      transferred: 2,
      rejected: 1,
      conflicts: 1,
      gone: 0,
      decide: ["r7"],
    };
    await nextTick();

    expect(toast.mock.calls.map((c) => c.slice(0, 2))).toEqual([
      ["2 Änderungen übertragen.", "success"],
      [
        "1 Änderung abgelehnt. Sie bleibt auf diesem Gerät (Kennzeichen „Vom Server abgelehnt“).",
        "warning",
      ],
      ["1 Änderung braucht deine Entscheidung.", "warning"],
    ]);
    // Kein Sheet von selbst; „Ansehen“ öffnet es für das erste Rezept
    expect(decide).not.toHaveBeenCalled();
    const action = (
      toast.mock.calls[2][2] as {
        action: { label: string; onClick: () => void };
      }
    ).action;
    expect(action.label).toBe("Ansehen");
    action.onClick();
    expect(decide).toHaveBeenCalledExactlyOnceWith("r7");
    w.unmount();
  });
});
