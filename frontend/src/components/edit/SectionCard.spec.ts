import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import type { Ingredient, Section, Step } from "@/types/recipe";

vi.mock("sortablejs", () => ({
  default: { create: () => ({ destroy() {} }) },
}));

import SectionCard from "./SectionCard.vue";

const ing = (name: string, amount: number | null, unit = "", section = "") =>
  ({ name, amounts: [{ amount, unit }], section }) as Ingredient;

const wrappers: VueWrapper[] = [];
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
});

function render(
  over: {
    ingredients?: Ingredient[];
    steps?: Step[];
    sections?: Section[];
    section?: Section;
  } = {},
) {
  const sections = over.sections ?? [{ section: "" }];
  const w = mount(SectionCard, {
    attachTo: document.body,
    props: {
      section: over.section ?? sections[0]!,
      sections,
      ingredients: over.ingredients ?? [
        ing("Mehl", 200, "g"),
        ing("Zucker", 1.5, "EL"),
      ],
      steps: over.steps ?? [],
      sectionIndex: 0,
      showHeader: sections.length > 1,
    },
  });
  wrappers.push(w);
  return w;
}

const rows = (w: VueWrapper) => w.findAll(".ingredient-row");
const field = (w: VueWrapper, row: number, name: string) =>
  rows(w)[row]!.find(`[data-field=${name}]`);

async function openMenu(w: VueWrapper, selector: string, row = 0) {
  await w.findAll(selector)[row]!.find(".row-menu-toggle").trigger("click");
}
const menuItem = (w: VueWrapper, text: string) =>
  w.findAll("[role=menuitem]").find((i) => i.text().includes(text))!;

describe("Zutatzeile: Felder und Menge", () => {
  it("Menge | Einheit | Name | ⋯ in Lesereihenfolge, Menge mit Komma", () => {
    const w = render();
    const order = [...rows(w)[0]!.element.querySelectorAll("[data-field]")].map(
      (el) => el.getAttribute("data-field"),
    );
    expect(order).toEqual(["amount", "unit", "name"]);
    expect(rows(w)[0]!.find(".row-menu-toggle").exists()).toBe(true);
    const amount = field(w, 1, "amount");
    expect((amount.element as HTMLInputElement).value).toBe("1,5");
    expect(amount.attributes("inputmode")).toBe("decimal");
    for (const f of ["amount", "unit", "name"]) {
      expect(field(w, 0, f).attributes("enterkeyhint")).toBe("next");
    }
  });

  it("keine roten Papierkörbe in den Zeilen", () => {
    const w = render({ steps: [{ step: "Rühren", section: "" }] });
    expect(w.find(".ingredient-list .bi-trash").exists()).toBe(false);
    expect(w.find(".step-list .bi-trash").exists()).toBe(false);
    expect(w.find(".ingredient-list .btn-outline-danger").exists()).toBe(false);
  });

  it.each([
    ["1,5", 1.5],
    ["1.5", 1.5],
    ["1 1/2", 1.5],
    ["½", 0.5],
    ["", null],
  ])("„%s“ → %s, weitere Mengen bleiben", async (text, value) => {
    const second = { amount: 1, unit: "Dose" };
    const w = render({
      ingredients: [
        {
          ...ing("Tomaten", 400, "g"),
          amounts: [{ amount: 400, unit: "g" }, second],
        },
      ],
    });
    await field(w, 0, "amount").setValue(text);
    const [, updated] = w.emitted("update-ingredient")!.at(-1) as [
      number,
      Ingredient,
    ];
    expect(updated.amounts).toEqual([{ amount: value, unit: "g" }, second]);
    expect(field(w, 0, "amount").classes()).not.toContain("is-invalid");
  });

  it("Unlesbares: rot mit Hinweis, Wert bleibt, nichts übernommen", async () => {
    const w = render();
    await field(w, 0, "amount").setValue("etwas");
    const amount = field(w, 0, "amount");
    expect(amount.classes()).toContain("is-invalid");
    expect(amount.attributes("aria-invalid")).toBe("true");
    expect((amount.element as HTMLInputElement).value).toBe("etwas");
    expect(rows(w)[0]!.text()).toContain("Zahl, z. B. 1,5 oder 1/2");
    expect(w.emitted("update-ingredient")).toBeUndefined();
  });

  it("Name ohne Zeilenumbruch, Neue Zutat ohne Vorgabewert", async () => {
    const w = render({ ingredients: [ing("", null)] });
    expect(field(w, 0, "name").attributes("placeholder")).toBe("Zutat");
    await field(w, 0, "name").setValue("Rinder-\nhack");
    const [, updated] = w.emitted("update-ingredient")!.at(-1) as [
      number,
      Ingredient,
    ];
    expect(updated.name).toBe("Rinder- hack");
  });
});

describe("Zutatzeile: Fokusführung", () => {
  it("Weiter: Menge → Einheit → Name → nächste Zeile", async () => {
    const w = render();
    await field(w, 0, "amount").trigger("keydown", { key: "Enter" });
    expect(document.activeElement).toBe(field(w, 0, "unit").element);
    await field(w, 0, "unit").trigger("keydown", { key: "Enter" });
    expect(document.activeElement).toBe(field(w, 0, "name").element);
    await field(w, 0, "name").trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(document.activeElement).toBe(field(w, 1, "amount").element);
    expect(w.emitted("add-ingredient")).toBeUndefined();
  });

  it("Weiter in der letzten Zeile legt eine neue Zeile im Abschnitt an", async () => {
    const w = render({
      sections: [{ section: "Teig" }],
      ingredients: [ing("Mehl", 200, "g", "Teig")],
    });
    await field(w, 0, "name").trigger("keydown", { key: "Enter" });
    expect(w.emitted("add-ingredient")).toEqual([["Teig"]]);
  });
});

describe("⋯-Menü der Zeile", () => {
  it("Notiz und Verarbeitung hinzufügen (Zutat)", async () => {
    const w = render();
    await openMenu(w, ".ingredient-row");
    await menuItem(w, "Notiz hinzufügen").trigger("click");
    let [, updated] = w.emitted("update-ingredient")!.at(-1) as [
      number,
      Ingredient,
    ];
    expect(updated.notes).toEqual([""]);

    await openMenu(w, ".ingredient-row");
    await menuItem(w, "Verarbeitung hinzufügen").trigger("click");
    [, updated] = w.emitted("update-ingredient")!.at(-1) as [
      number,
      Ingredient,
    ];
    expect(updated.processing).toEqual([""]);
  });

  it("vorhandene Notiz und Verarbeitung: Felder, Entfernen im Menü", async () => {
    const w = render({
      ingredients: [
        {
          ...ing("Zwiebel", 1),
          notes: ["oder Schalotte"],
          processing: ["fein", "gewürfelt"],
        },
      ],
    });
    expect((field(w, 0, "notes").element as HTMLTextAreaElement).value).toBe(
      "oder Schalotte",
    );
    expect((field(w, 0, "processing").element as HTMLInputElement).value).toBe(
      "fein, gewürfelt",
    );
    await openMenu(w, ".ingredient-row");
    await menuItem(w, "Verarbeitung entfernen").trigger("click");
    const [, updated] = w.emitted("update-ingredient")!.at(-1) as [
      number,
      Ingredient,
    ];
    expect(updated.processing).toEqual([]);
    expect(updated.notes).toEqual(["oder Schalotte"]);
  });

  it("Nach oben/unten: an den Enden ausgegraut, sonst Verschieben", async () => {
    const w = render();
    await openMenu(w, ".ingredient-row", 0);
    expect(menuItem(w, "Nach oben").attributes("aria-disabled")).toBe("true");
    await menuItem(w, "Nach oben").trigger("click");
    expect(w.emitted("reorder-ingredient")).toBeUndefined();
    await menuItem(w, "Nach unten").trigger("click");
    expect(w.emitted("reorder-ingredient")).toEqual([[0, 1]]);

    await openMenu(w, ".ingredient-row", 1);
    expect(menuItem(w, "Nach unten").attributes("aria-disabled")).toBe("true");
    await menuItem(w, "Nach oben").trigger("click");
    expect(w.emitted("reorder-ingredient")).toEqual([
      [0, 1],
      [1, 0],
    ]);
  });

  it("In Abschnitt …: nur bei mehreren Abschnitten, ans Ende des Ziels", async () => {
    const single = render();
    await openMenu(single, ".ingredient-row");
    expect(menuItem(single, "In Abschnitt")).toBeUndefined();

    const w = render({
      sections: [{ section: "Teig" }, { section: "Füllung" }],
      ingredients: [
        ing("Quark", 250, "g", "Füllung"),
        ing("Mehl", 1, "", "Teig"),
      ],
      steps: [{ step: "Kneten", section: "Teig" }],
    });
    await openMenu(w, ".ingredient-row");
    await menuItem(w, "In Abschnitt „Füllung“").trigger("click");
    expect(w.emitted("cross-move-ingredient")).toEqual([
      [1, Number.MAX_SAFE_INTEGER, "Füllung"],
    ]);

    await openMenu(w, ".step-row");
    await menuItem(w, "In Abschnitt „Füllung“").trigger("click");
    expect(w.emitted("cross-move-step")).toEqual([
      [0, Number.MAX_SAFE_INTEGER, "Füllung"],
    ]);
  });

  it("Altname aus Leerzeichen: Überschrift und Ziel „Ohne Überschrift“", async () => {
    const w = render({
      sections: [{ section: " " }, { section: "Teig" }],
      section: { section: "Teig" },
      ingredients: [ing("Mehl", 1, "", "Teig")],
    });
    await openMenu(w, ".ingredient-row");
    expect(menuItem(w, "In Abschnitt „Ohne Überschrift“")).toBeDefined();

    const blank = render({
      sections: [{ section: " " }, { section: "Teig" }],
      ingredients: [],
    });
    expect(blank.find(".section-title").text()).toBe("Ohne Überschrift");
    expect(blank.find(".section-title").classes()).toContain(
      "section-title-unnamed",
    );
  });

  it("Löschen meldet den Index; Schritt ohne Verarbeitung im Menü", async () => {
    const w = render({ steps: [{ step: "Rühren", section: "" }] });
    await openMenu(w, ".ingredient-row", 1);
    await menuItem(w, "Löschen").trigger("click");
    expect(w.emitted("delete-ingredient")).toEqual([[1]]);

    await openMenu(w, ".step-row");
    expect(menuItem(w, "Verarbeitung")).toBeUndefined();
    await menuItem(w, "Löschen").trigger("click");
    expect(w.emitted("delete-step")).toEqual([[0]]);
  });
});

describe("Schrittzeile", () => {
  it("Nummer je Abschnitt (R-13), Textfeld mit Umbruch", async () => {
    const w = render({
      sections: [{ section: "Teig" }, { section: "Füllung" }],
      section: { section: "Füllung" },
      ingredients: [],
      steps: [
        { step: "Kneten", section: "Teig" },
        { step: "Quark rühren", section: "Füllung" },
        { step: "Ruhen", section: "Teig" },
        { step: "Einfüllen", section: "Füllung" },
      ],
    });
    const numbers = w.findAll(".step-number").map((n) => n.text());
    expect(numbers).toEqual(["1. Schritt", "2. Schritt"]);
    await w.find("[data-field=step]").setValue("Quark\nrühren");
    expect(w.emitted("update-step-text")).toEqual([[1, "Quark\nrühren"]]);
  });

  it("+ Schritt legt im Abschnitt an", async () => {
    const w = render();
    await w.findAll(".row-add")[1]!.trigger("click");
    expect(w.emitted("add-step")).toEqual([[""]]);
  });
});

describe("Altbestand", () => {
  it.each<[string, unknown, string]>([
    ["Liste", ["fein", "gewürfelt"], "fein, gewürfelt"],
    ["einzelner Text", "fein gewürfelt", "fein gewürfelt"],
  ])(
    "Verarbeitung als %s: Zeile rendert, Feld zeigt den Text",
    (_, processing, text) => {
      const w = render({
        ingredients: [
          { ...ing("Zwiebel", 1), processing } as unknown as Ingredient,
        ],
      });
      expect(rows(w)).toHaveLength(1);
      expect(
        (field(w, 0, "processing").element as HTMLInputElement).value,
      ).toBe(text);
    },
  );

  it("Notizen als einzelner Text bei Zutat und Schritt", () => {
    const w = render({
      ingredients: [
        { ...ing("Salz", null), notes: "Prise" } as unknown as Ingredient,
      ],
      steps: [
        { step: "Rühren", section: "", notes: "kräftig" } as unknown as Step,
      ],
    });
    expect((field(w, 0, "notes").element as HTMLTextAreaElement).value).toBe(
      "Prise",
    );
    expect(
      (w.find(".step-row [data-field=notes]").element as HTMLTextAreaElement)
        .value,
    ).toBe("kräftig");
  });
});
