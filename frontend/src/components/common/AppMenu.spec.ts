import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import AppMenu from "./AppMenu.vue";

/** Lage der Liste im Viewport (U.14: ⋮ einer Karte in der linken Spalte). */

function rect(left: number, width: number): DOMRect {
  return {
    left,
    right: left + width,
    width,
    top: 0,
    bottom: 100,
    height: 100,
    x: left,
    y: 0,
    toJSON: () => ({}),
  };
}

function render() {
  return mount(AppMenu, {
    attachTo: document.body,
    props: { label: "Aktionen" },
    slots: {
      default: '<button type="button" role="menuitem">Tags</button>',
    },
  });
}

describe("AppMenu: Liste bleibt im Viewport", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it.each([
    ["ragt links hinaus → nach rechts", -20, "-28px"],
    ["ragt rechts hinaus → nach links", window.innerWidth - 150, "58px"],
  ])("%s", async (_, left, right) => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      rect(left, 200),
    );
    const w = render();
    await w.find("button[aria-haspopup='menu']").trigger("click");
    await flushPromises();
    expect((w.find("[role='menu']").element as HTMLElement).style.right).toBe(
      right,
    );
    w.unmount();
  });

  it("passt hinein → keine Verschiebung", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      rect(100, 200),
    );
    const w = render();
    await w.find("button[aria-haspopup='menu']").trigger("click");
    await flushPromises();
    expect((w.find("[role='menu']").element as HTMLElement).style.right).toBe(
      "",
    );
    w.unmount();
  });
});
