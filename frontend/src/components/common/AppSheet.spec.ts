import { afterEach, describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref } from "vue";
import AppSheet from "./AppSheet.vue";

const wrappers: { unmount: () => void }[] = [];
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  document.body.innerHTML = "";
});

/** Auslöser-Knopf + Sheet, wie eine Aufrufstelle */
function render(
  slot = () => [h("input", { id: "inner" })],
  props: Record<string, unknown> = {},
) {
  const open = ref(false);
  const Host = defineComponent({
    setup: () => () => [
      h(
        "button",
        { id: "opener", onClick: () => (open.value = true) },
        "Öffnen",
      ),
      h(
        AppSheet,
        {
          title: "Titel",
          open: open.value,
          "onUpdate:open": (v: boolean) => (open.value = v),
          ...props,
        },
        { default: slot },
      ),
    ],
  });
  const w = mount(Host, { attachTo: document.body });
  wrappers.push(w);
  return { w, open };
}

async function openFromButton() {
  const r = render();
  const opener = document.getElementById("opener") as HTMLButtonElement;
  opener.focus();
  opener.click();
  await nextTick();
  await nextTick();
  return { ...r, opener };
}

const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const key = (k: string, shiftKey = false) =>
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true }),
  );

describe("AppSheet", () => {
  it("Dialog-Semantik: role, aria-modal, Titel als Name", async () => {
    await openFromButton();
    const d = dialog()!;
    expect(d.getAttribute("aria-modal")).toBe("true");
    const title = document.getElementById(d.getAttribute("aria-labelledby")!);
    expect(title?.textContent).toBe("Titel");
  });

  it("Öffnen setzt den Fokus ins Sheet", async () => {
    await openFromButton();
    expect(dialog()!.contains(document.activeElement)).toBe(true);
  });

  it("initialFocus bekommt den Fokus", async () => {
    const { open } = render(undefined, { initialFocus: "#inner" });
    open.value = true;
    await nextTick();
    await nextTick();
    expect(document.activeElement?.id).toBe("inner");
  });

  it("Escape schließt und gibt den Fokus an den Auslöser zurück", async () => {
    const { open, opener } = await openFromButton();
    key("Escape");
    await nextTick();
    expect(open.value).toBe(false);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("Backdrop schließt", async () => {
    const { open } = await openFromButton();
    document
      .querySelector<HTMLElement>("[data-testid=sheet-backdrop]")!
      .click();
    await nextTick();
    expect(open.value).toBe(false);
  });

  it("✕ schließt", async () => {
    const { open } = await openFromButton();
    dialog()!.querySelector<HTMLElement>("button[title='Schließen']")!.click();
    await nextTick();
    expect(open.value).toBe(false);
  });

  it("Tab bleibt im Sheet (Fokusfalle)", async () => {
    await openFromButton();
    const close = dialog()!.querySelector<HTMLElement>("button")!;
    const input = document.getElementById("inner")!;
    input.focus();
    key("Tab");
    expect(document.activeElement).toBe(close);
    key("Tab", true);
    expect(document.activeElement).toBe(input);
  });

  it("sperrt das Scrollen des Hintergrunds und gibt es wieder frei", async () => {
    const { open } = await openFromButton();
    expect(document.body.style.overflow).toBe("hidden");
    open.value = false;
    await nextTick();
    expect(document.body.style.overflow).toBe("");
  });

  it("verschachtelt: Escape schließt nur das obere Sheet", async () => {
    const outer = ref(true);
    const inner = ref(false);
    const Host = defineComponent({
      setup: () => () => [
        h(
          AppSheet,
          {
            title: "Außen",
            open: outer.value,
            "onUpdate:open": (v: boolean) => (outer.value = v),
          },
          {
            default: () =>
              h("button", { id: "more", onClick: () => (inner.value = true) }),
          },
        ),
        h(AppSheet, {
          title: "Innen",
          open: inner.value,
          "onUpdate:open": (v: boolean) => (inner.value = v),
        }),
      ],
    });
    wrappers.push(mount(Host, { attachTo: document.body }));
    await nextTick();
    document.getElementById("more")!.focus();
    document.getElementById("more")!.click();
    await nextTick();
    await nextTick();
    key("Escape");
    await nextTick();
    expect(inner.value).toBe(false);
    expect(outer.value).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.activeElement?.id).toBe("more");
  });
});
