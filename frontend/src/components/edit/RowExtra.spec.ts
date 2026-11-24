import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import type { Ref } from "vue";
import type { Ingredient, Step } from "@/types/recipe";

// Autosize mitschneiden: Quelle und Element, an die es gebunden ist
const autosize = vi.hoisted(
  () => [] as { input: Ref<string>; textarea: Ref<HTMLTextAreaElement> }[],
);
vi.mock("@vueuse/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vueuse/core")>();
  return {
    ...actual,
    useTextareaAutosize: (
      options: Parameters<typeof actual.useTextareaAutosize>[0],
    ) => {
      const result = actual.useTextareaAutosize(options);
      autosize.push({
        input: options!.input as Ref<string>,
        textarea: result.textarea as Ref<HTMLTextAreaElement>,
      });
      return result;
    },
  };
});

import RowExtra from "./RowExtra.vue";
import IngredientRow from "./IngredientRow.vue";
import StepRow from "./StepRow.vue";

const wrappers: VueWrapper[] = [];
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  autosize.length = 0;
});

/** Feld zur sichtbaren Beschriftung (wie `getByLabelText`) */
function byLabel(w: VueWrapper, text: string) {
  const label = w
    .findAll("label")
    .find((l) => l.text().trim() === text && !l.classes("visually-hidden"));
  expect(label, `Beschriftung „${text}“`).toBeDefined();
  const id = label!.attributes("for");
  expect(id).toBeTruthy();
  return w.find(`[id="${id}"]`);
}

describe("RowExtra (W.63)", () => {
  function render(props: Partial<InstanceType<typeof RowExtra>["$props"]>) {
    const w = mount(RowExtra, {
      attachTo: document.body,
      props: {
        label: "Notiz",
        field: "notes",
        removeLabel: "Notiz entfernen",
        value: "",
        ...props,
      },
    });
    wrappers.push(w);
    return w;
  }

  it("Beschriftung sichtbar, mit Symbol und mit dem Feld verbunden", () => {
    const w = render({ icon: "bi-chat-left-text", multiline: true });
    const field = byLabel(w, "Notiz");
    expect(field.element.tagName).toBe("TEXTAREA");
    expect(field.attributes("data-field")).toBe("notes");
    expect(w.find("label .bi-chat-left-text").attributes("aria-hidden")).toBe(
      "true",
    );
  });

  it("einzeilig als input, Eingabe meldet den Rohtext", async () => {
    const w = render({ label: "Verarbeitung", field: "processing" });
    const field = byLabel(w, "Verarbeitung");
    expect(field.element.tagName).toBe("INPUT");
    await field.setValue("fein gewürfelt");
    expect(w.emitted("input")).toEqual([["fein gewürfelt"]]);
  });

  it("✕ meldet Entfernen, mit zugänglichem Namen", async () => {
    const w = render({});
    const remove = w.find("button[aria-label='Notiz entfernen']");
    await remove.trigger("click");
    expect(w.emitted("remove")).toHaveLength(1);
  });

  it("Notiz wächst mit: Autosize am Textfeld, Quelle folgt dem Wert", async () => {
    const w = render({ multiline: true, value: "kurz" });
    const bound = autosize.at(-1)!;
    expect(bound.textarea.value).toBe(byLabel(w, "Notiz").element);
    expect(bound.input.value).toBe("kurz");
    await w.setProps({ value: "lang\nund länger" });
    expect(bound.input.value).toBe("lang\nund länger");
  });
});

describe("Zusatzzeilen an Zutat und Schritt (W.63)", () => {
  const zwiebel = (over: Partial<Ingredient> = {}): Ingredient =>
    ({
      name: "Zwiebel",
      amounts: [{ amount: 1, unit: "Stück" }],
      section: "",
      ...over,
    }) as Ingredient;

  function renderIngredient(ingredient: Ingredient) {
    const w = mount(IngredientRow, {
      attachTo: document.body,
      props: {
        ingredient,
        canMoveUp: false,
        canMoveDown: false,
        targetSections: [],
        // Wie die Liste: Änderung zurück in die Zeile
        onUpdate: (u: Ingredient) => w.setProps({ ingredient: u }),
      },
    });
    wrappers.push(w);
    return w;
  }

  async function menu(w: VueWrapper, text: string) {
    await w.find(".row-menu-toggle").trigger("click");
    await w
      .findAll("[role=menuitem]")
      .find((i) => i.text().includes(text))!
      .trigger("click");
    await flushPromises();
  }

  it("ausgefüllt: Verarbeitung und Notiz bleiben sichtbar beschriftet", () => {
    const w = renderIngredient(
      zwiebel({ processing: ["fein gewürfelt"], notes: ["oder Schalotte"] }),
    );
    const processing = byLabel(w, "Verarbeitung");
    const notes = byLabel(w, "Notiz");
    expect((processing.element as HTMLInputElement).value).toBe(
      "fein gewürfelt",
    );
    expect((notes.element as HTMLTextAreaElement).value).toBe("oder Schalotte");
    expect(w.find(".bi-scissors").exists()).toBe(true);
    expect(w.text()).not.toContain("↳");
  });

  it.each([
    ["Notiz hinzufügen", "Notiz", "notes"],
    ["Verarbeitung hinzufügen", "Verarbeitung", "processing"],
  ] as const)(
    "„%s“: Beschriftung sofort da, Feld hat den Fokus",
    async (item, label, key) => {
      const w = renderIngredient(zwiebel());
      await menu(w, item);
      expect(w.props("ingredient")[key]).toEqual([""]);
      expect(document.activeElement).toBe(byLabel(w, label).element);
    },
  );

  it("✕ an der Zutat entfernt nur diese Zusatzzeile", async () => {
    const w = renderIngredient(
      zwiebel({ processing: ["fein"], notes: ["oder Schalotte"] }),
    );
    await w
      .find("button[aria-label='Verarbeitung entfernen']")
      .trigger("click");
    expect(w.props("ingredient").processing).toEqual([]);
    expect(w.props("ingredient").notes).toEqual(["oder Schalotte"]);
    expect(w.find("[data-field=processing]").exists()).toBe(false);
  });

  it("Zutat-Notiz mehrzeilig mit Autosize, Zeilen als Liste", async () => {
    const w = renderIngredient(zwiebel({ notes: ["a"] }));
    const notes = byLabel(w, "Notiz");
    expect(autosize.some((a) => a.textarea.value === notes.element)).toBe(true);
    await notes.setValue("erste\nzweite");
    expect(w.props("ingredient").notes).toEqual(["erste", "zweite"]);
  });

  function renderStep(step: Step) {
    const w = mount(StepRow, {
      attachTo: document.body,
      props: {
        step,
        number: 3,
        canMoveUp: false,
        canMoveDown: false,
        targetSections: [],
        "onUpdate:notes": (notes: string[]) =>
          w.setProps({ step: { ...w.props("step"), notes } }),
      },
    });
    wrappers.push(w);
    return w;
  }

  it("Schritt: Notiz hinzufügen, Fokus, Autosize, ✕ entfernt", async () => {
    const w = renderStep({ step: "Abschmecken.", section: "" });
    await menu(w, "Notiz hinzufügen");
    const notes = byLabel(w, "Notiz");
    expect(document.activeElement).toBe(notes.element);
    expect(autosize.some((a) => a.textarea.value === notes.element)).toBe(true);

    await notes.setValue("Am nächsten Tag\nnoch besser");
    expect(w.props("step").notes).toEqual(["Am nächsten Tag", "noch besser"]);

    await w.find("button[aria-label='Notiz entfernen']").trigger("click");
    expect(w.props("step").notes).toEqual([]);
    expect(w.find("[data-field=notes]").exists()).toBe(false);
  });
});
