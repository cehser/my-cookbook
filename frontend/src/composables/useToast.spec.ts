import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { BApp } from "bootstrap-vue-next";
import { useToast } from "@/composables/useToast";
import { resetToastStack, toastsVisible } from "@/composables/toastStack";

// Sicherheitsnetz für den Wrapper: bootstrap-vue-next 1.x zeigt einen per
// create() angelegten Toast ohne modelValue gar nicht an, ohne Fehlermeldung.

let toast: ReturnType<typeof useToast>["toast"];

const Caller = defineComponent({
  setup() {
    ({ toast } = useToast());
    return () => null;
  },
});

const wrappers: ReturnType<typeof mount>[] = [];

function mountApp() {
  const w = mount(
    defineComponent({ render: () => h(BApp, null, () => h(Caller)) }),
    {
      attachTo: document.body,
      // echte Transitions, sonst feuert BToast nie "hidden"
      global: { stubs: { transition: false, "transition-group": false } },
    },
  );
  wrappers.push(w);
  return w;
}

afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  resetToastStack();
  vi.useRealTimers();
});

describe("useToast", () => {
  it("zeigt die Meldung an und blendet sie nach 5 s aus", async () => {
    vi.useFakeTimers();
    mountApp();
    toast("Gespeichert", "success");
    await flushPromises();
    const el = document.querySelector<HTMLElement>(".toast");
    expect(el?.textContent).toContain("Gespeichert");
    expect(el?.style.display).not.toBe("none");

    await vi.advanceTimersByTimeAsync(6000);
    await flushPromises();
    // ausgeblendet und aus dem Orchestrator entfernt
    expect(document.querySelector(".toast")).toBeNull();
  });

  it("Hover hält den Countdown an, außer mit noHoverPause (Rückgängig, U.18)", async () => {
    vi.useFakeTimers();
    mountApp();
    toast("Normal", "info");
    toast("Rezept gelöscht.", "info", { durationMs: 3000, noHoverPause: true });
    await flushPromises();
    for (const el of document.querySelectorAll(".toast")) {
      el.dispatchEvent(new MouseEvent("mouseenter"));
    }
    await vi.advanceTimersByTimeAsync(6000);
    await flushPromises();
    const texts = [...document.querySelectorAll(".toast")].map(
      (el) => el.textContent,
    );
    // Der normale Toast wartet unter der Maus, der mit Frist schließt
    expect(texts.join()).toContain("Normal");
    expect(texts.join()).not.toContain("Rezept gelöscht.");
  });
  it("Farben (W.84): Klasse je Art, Vorgabe Hinweis, keine Bootstrap-Variante", async () => {
    vi.useFakeTimers();
    mountApp();
    toast("Vorgabe");
    for (const variant of ["info", "success", "warning", "danger"] as const) {
      toast(variant, variant);
    }
    await flushPromises();
    const classes = [...document.querySelectorAll(".toast")].map((el) => [
      el.textContent,
      [...el.classList].filter((c) => c.startsWith("app-toast-")),
      [...el.classList].some((c) => c.startsWith("text-bg-")),
    ]);
    expect(classes).toEqual([
      ["Vorgabe", ["app-toast-info"], false],
      ["info", ["app-toast-info"], false],
      ["success", ["app-toast-success"], false],
      ["warning", ["app-toast-warning"], false],
      ["danger", ["app-toast-danger"], false],
    ]);
  });

  it.each([
    [true, "start-50", "mittig unter 768 px"],
    [false, "end-0", "unten rechts ab 768 px"],
  ])("Lage (W.80): schmal %s → %s (%s)", async (narrow, cls) => {
    vi.useFakeTimers();
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query === "(max-width: 767.98px)" && narrow,
        }) as MediaQueryList,
    );
    mountApp();
    toast("Gespeichert", "success");
    await flushPromises();
    const container = document.querySelector(".toast-container");
    expect(container?.classList.contains("bottom-0")).toBe(true);
    expect(container?.classList.contains(cls)).toBe(true);
    vi.restoreAllMocks();
  });

  it("Stapel (W.80): sichtbar mit Höhe an body, danach entfernt", async () => {
    vi.useFakeTimers();
    mountApp();
    const height = () =>
      document.body.style.getPropertyValue("--toast-stack-height");
    expect(toastsVisible.value).toBe(false);
    expect(height()).toBe("");

    toast("Gespeichert", "success");
    await flushPromises();
    expect(toastsVisible.value).toBe(true);
    // happy-dom ohne Layout: Höhe 0, aber gesetzt
    expect(height()).toBe("0px");

    await vi.advanceTimersByTimeAsync(6000);
    await flushPromises();
    expect(toastsVisible.value).toBe(false);
    expect(height()).toBe("");
  });

  it("Aktion: Knopf ruft den Handler einmal auf und schließt den Toast", async () => {
    vi.useFakeTimers();
    mountApp();
    const onClick = vi.fn();
    toast("Entwurf verworfen", "info", {
      action: { label: "Rückgängig", onClick },
    });
    await flushPromises();
    const el = document.querySelector<HTMLElement>(".toast");
    expect(el?.textContent).toContain("Entwurf verworfen");
    const btn = el!.querySelector<HTMLButtonElement>(".toast-action")!;
    expect(btn.textContent).toBe("Rückgängig");

    btn.click();
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".toast")).toBeNull();
  });
});
