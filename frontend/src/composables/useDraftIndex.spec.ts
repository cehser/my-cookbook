import { beforeEach, describe, expect, it } from "vitest";
import { nextTick, ref } from "vue";
import { useDraftIndex } from "@/composables/useDraftIndex";

const entry = (sub: string | undefined, uuid: string, isNew = false) =>
  JSON.stringify({
    savedAt: null,
    ...(sub ? { sub } : {}),
    ...(isNew ? { isNew } : {}),
    recipe: { recipe_uuid: uuid, recipe_name: "X" },
  });

describe("useDraftIndex (7.1)", () => {
  beforeEach(() => localStorage.clear());

  it("Nutzer erst später bekannt (Kaltstart): liest neu, auch für das Kennzeichen an der Karte", async () => {
    localStorage.setItem("draft:user-a:r1", entry("user-a", "r1"));
    const sub = ref<string | null | undefined>(null);
    const { hasDraft, drafts } = useDraftIndex(sub);
    expect(hasDraft("r1")).toBe(false);

    sub.value = "user-a";
    await nextTick();
    expect(hasDraft("r1")).toBe(true);
    expect(drafts.value).toEqual([{ uuid: "r1", isNew: false, name: "X" }]);
  });

  it("fremde unsichtbar, Altbestand für alle, eigener Schlüssel vor Altschlüssel", () => {
    localStorage.setItem("draft:user-b:r1", entry("user-b", "r1"));
    localStorage.setItem("draft:r2", entry(undefined, "r2"));
    localStorage.setItem("draft:r3", entry(undefined, "r3"));
    localStorage.setItem("draft:user-a:r3", entry("user-a", "r3", true));
    const { drafts } = useDraftIndex(ref("user-a"));
    expect(drafts.value).toEqual(
      expect.arrayContaining([
        { uuid: "r2", isNew: false, name: "X" },
        { uuid: "r3", isNew: true, name: "X" },
      ]),
    );
    expect(drafts.value).toHaveLength(2);
  });
});
