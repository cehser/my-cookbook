import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import AppConfirmHost from "@/components/common/AppConfirmHost.vue";
import AppActionSheet from "@/components/common/AppActionSheet.vue";
import { useConfirm } from "./useConfirm";

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount());
  document.body.innerHTML = "";
});

function mountHost() {
  const w = mount(AppConfirmHost, { attachTo: document.body });
  mounted.push(w);
  return w;
}

const buttonByText = (text: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    (b) => b.textContent?.trim() === text,
  );

const DELETE = {
  title: "Rezept „Apfelkuchen“ löschen?",
  confirmLabel: "Löschen",
  cancelLabel: "Behalten",
  danger: true,
};

describe("useConfirm", () => {
  it("Bestätigen liefert true, Knopf rot", async () => {
    mountHost();
    const result = useConfirm().confirm(DELETE);
    await nextTick();
    expect(document.querySelector("[role=dialog]")?.textContent).toContain(
      "Apfelkuchen",
    );
    const del = buttonByText("Löschen")!;
    expect(del.classList).toContain("btn-danger");
    del.click();
    expect(await result).toBe(true);
  });

  it("Abbrechen liefert false; Fokus liegt zuerst auf Abbrechen", async () => {
    mountHost();
    const result = useConfirm().confirm(DELETE);
    await nextTick();
    await nextTick();
    expect(document.activeElement?.textContent?.trim()).toBe("Behalten");
    buttonByText("Behalten")!.click();
    expect(await result).toBe(false);
  });

  it("Escape liefert false", async () => {
    mountHost();
    const result = useConfirm().confirm(DELETE);
    await nextTick();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(await result).toBe(false);
  });

  it("Doppeltipp: dieselbe Stelle fragt nur einmal, Aktion läuft einmal", async () => {
    mountHost();
    // wie RecipeCard: je Tipp `if (await confirm(...)) emit("delete")`
    const { confirm } = useConfirm();
    const deleted = vi.fn();
    const onTap = async () => {
      if (await confirm(DELETE)) deleted();
    };
    const taps = [onTap(), onTap()];
    await nextTick();
    expect(document.querySelectorAll("[role=dialog]")).toHaveLength(1);
    buttonByText("Löschen")!.click();
    await Promise.all(taps);
    await flushPromises();
    expect(deleted).toHaveBeenCalledOnce();
    expect(document.querySelector("[role=dialog]")).toBeNull();

    // danach fragt dieselbe Stelle wieder normal
    const again = confirm(DELETE);
    await nextTick();
    buttonByText("Behalten")!.click();
    expect(await again).toBe(false);
  });

  it("zwei Stellen nacheinander: die zweite erscheint nach der ersten", async () => {
    mountHost();
    const first = useConfirm().confirm({ ...DELETE, title: "Erste?" });
    const second = useConfirm().confirm({ ...DELETE, title: "Zweite?" });
    await nextTick();
    expect(document.querySelectorAll("[role=dialog]")).toHaveLength(1);
    expect(document.body.textContent).toContain("Erste?");
    buttonByText("Löschen")!.click();
    expect(await first).toBe(true);
    await flushPromises();
    expect(document.body.textContent).toContain("Zweite?");
    buttonByText("Behalten")!.click();
    expect(await second).toBe(false);
    await nextTick();
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("choose: Schlüssel der Aktion oder null (Verlassen-Sheet)", async () => {
    mountHost();
    const { choose } = useConfirm();
    const options = {
      title: "Änderungen an „Lasagne“ speichern?",
      actions: [
        { key: "save", label: "Speichern", variant: "primary" as const },
        { key: "keep", label: "Als Entwurf behalten" },
        { key: "discard", label: "Verwerfen", variant: "danger" as const },
      ],
      cancelLabel: "Weiter bearbeiten",
    };
    const a = choose(options);
    await nextTick();
    expect(buttonByText("Verwerfen")!.classList).toContain("btn-danger");
    buttonByText("Verwerfen")!.click();
    expect(await a).toBe("discard");

    const b = choose(options);
    await flushPromises();
    buttonByText("Weiter bearbeiten")!.click();
    expect(await b).toBeNull();
  });

  it("ohne Host: null statt ewig offenem Promise", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await useConfirm().confirm(DELETE)).toBe(false);
    err.mockRestore();
  });

  it("Host abgebaut: offene Rückfragen enden mit false", async () => {
    const w = mountHost();
    const result = useConfirm().confirm(DELETE);
    await nextTick();
    w.unmount();
    mounted.length = 0;
    expect(await result).toBe(false);
  });
});

describe("useConfirm: Routenwechsel", () => {
  function mountWithRouter() {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: "/recipe", component: { template: "<div />" } },
        { path: "/", component: { template: "<div />" } },
      ],
    });
    const w = mount(AppConfirmHost, {
      attachTo: document.body,
      global: { plugins: [router] },
    });
    mounted.push(w);
    return router;
  }

  it("bricht offene und wartende Rückfragen ab, Handler löscht nicht", async () => {
    const router = mountWithRouter();
    await router.push("/recipe");
    const deleted = vi.fn();
    const handler = (async () => {
      if (await useConfirm().confirm(DELETE)) deleted();
    })();
    const waiting = useConfirm().choose({
      title: "Zweite?",
      actions: [{ key: "a", label: "A" }],
    });
    await nextTick();
    expect(document.querySelector("[role=dialog]")).not.toBeNull();

    // Browser-Zurück bzw. iOS-Zurückwischen
    await router.push("/");
    await handler;
    expect(deleted).not.toHaveBeenCalled();
    expect(await waiting).toBeNull();
    await flushPromises();
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("nach dem Routenwechsel funktionieren neue Rückfragen", async () => {
    const router = mountWithRouter();
    await router.push("/recipe");
    await router.push("/");
    const result = useConfirm().confirm(DELETE);
    await nextTick();
    buttonByText("Löschen")!.click();
    expect(await result).toBe(true);
  });
});

describe("AppActionSheet", () => {
  it("meldet je Schließen genau ein select (Backdrop → null)", async () => {
    const w = mount(AppActionSheet, {
      attachTo: document.body,
      props: {
        open: true,
        title: "Aktion?",
        actions: [{ key: "a", label: "A" }],
        "onUpdate:open": (v: boolean) => w.setProps({ open: v }),
      },
    });
    mounted.push(w);
    await nextTick();
    document
      .querySelector<HTMLElement>("[data-testid=sheet-backdrop]")!
      .click();
    await nextTick();
    expect(w.emitted("select")).toEqual([[null]]);
    expect(w.props("open")).toBe(false);
  });
});
