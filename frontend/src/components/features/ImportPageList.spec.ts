import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";

const sortable = vi.hoisted(() => ({
  create: vi.fn(),
  option: vi.fn(),
  destroy: vi.fn(),
}));
vi.mock("sortablejs", () => ({ default: { create: sortable.create } }));

import ImportPageList from "./ImportPageList.vue";

const pages = [1, 2].map((id) => ({
  id,
  blob: new Blob([String(id)]),
  url: `blob:test/${id}`,
}));

/** Breite ab Tablet: useMediaQuery meldet `matches`. */
function wide(matches: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList,
  );
}

describe("ImportPageList: Ziehen (Sortable)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sortable.create.mockReturnValue({
      option: sortable.option,
      destroy: sortable.destroy,
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("ab Tablet-Breite gesperrt angelegt, solange disabled", async () => {
    wide(true);
    const w = mount(ImportPageList, { props: { pages, disabled: true } });
    await nextTick(); // Liste und Media-Query stehen erst nach dem Mount

    expect(sortable.create).toHaveBeenCalledOnce();
    expect(sortable.create.mock.calls[0][1]).toMatchObject({ disabled: true });

    await w.setProps({ disabled: false });
    expect(sortable.option).toHaveBeenLastCalledWith("disabled", false);
    w.unmount();
    expect(sortable.destroy).toHaveBeenCalled();
  });

  it("schmal kein Ziehen, nur ◀▶", () => {
    wide(false);
    const w = mount(ImportPageList, { props: { pages } });
    expect(sortable.create).not.toHaveBeenCalled();
    expect(w.findAll(".page-prev")).toHaveLength(2);
    w.unmount();
  });
});
