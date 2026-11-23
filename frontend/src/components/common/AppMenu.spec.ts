import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import AppMenu from "./AppMenu.vue";

/** Lage der Liste im Viewport (U.14: ⋮ einer Karte in der linken Spalte). */

function rect(left: number, width: number, top = 0, height = 100): DOMRect {
  return {
    left,
    right: left + width,
    width,
    top,
    bottom: top + height,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

/** Knopf bei `toggleTop`, Liste direkt darunter (150 px hoch) */
function layout(toggleTop: number) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return this.getAttribute("role") === "menu"
        ? rect(100, 200, toggleTop + 44, 150)
        : rect(256, 44, toggleTop, 44);
    },
  );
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

  it.each([
    ["unten kein Platz → nach oben", window.innerHeight - 100, true],
    ["unten Platz → nach unten", 100, false],
  ])("%s", async (_, toggleTop, up) => {
    layout(toggleTop);
    const w = render();
    await w.find("button[aria-haspopup='menu']").trigger("click");
    await flushPromises();
    expect(w.find("[role='menu']").classes("app-menu-up")).toBe(up);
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
