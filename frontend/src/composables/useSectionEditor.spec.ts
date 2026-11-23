import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import type { ToastOptions } from "@/composables/useToast";
import type { Ingredient, Recipe, Step } from "@/types/recipe";

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));

import { useSectionEditor } from "./useSectionEditor";

const ing = (name: string, section: string) =>
  ({ name, amounts: [{ amount: 1, unit: "" }], section }) as Ingredient;
const step = (text: string, section: string): Step => ({
  step: text,
  section,
});

function setup(over: Partial<Recipe> = {}) {
  const recipe = ref<Recipe | null>({
    recipe_uuid: "r1",
    recipe_name: "Kuchen",
    sections: [{ section: "Teig" }, { section: "Füllung" }],
    ingredients: [
      ing("Mehl", "Teig"),
      ing("Quark", "Füllung"),
      ing("Butter", "Teig"),
    ],
    steps: [step("Kneten", "Teig"), step("Rühren", "Füllung")],
    ...over,
  } as Recipe);
  return { recipe, r: () => recipe.value!, ...useSectionEditor(recipe) };
}

const lastUndo = () => {
  const [, , options] = toast.mock.calls.at(-1) as [
    string,
    string,
    ToastOptions,
  ];
  return options.action!.onClick;
};
const lastText = () => toast.mock.calls.at(-1)![0] as string;
const layout = (r: Recipe) => ({
  sections: r.sections.map((s) => s.section),
  ingredients: r.ingredients.map((i) => `${i.name}@${i.section}`),
  steps: r.steps.map((s) => `${s.step}@${s.section}`),
});

beforeEach(() => {
  vi.resetAllMocks();
  toast.mockReturnValue({ hide: vi.fn(), closed: new Promise(() => {}) });
});

describe("Umbenennen (Regel 2)", () => {
  it("zieht section nur an den Einträgen dieses Abschnitts mit", () => {
    const s = setup();
    expect(s.renameSection(0, " Mürbeteig ")).toBeNull();
    expect(layout(s.r())).toEqual({
      sections: ["Mürbeteig", "Füllung"],
      ingredients: ["Mehl@Mürbeteig", "Quark@Füllung", "Butter@Mürbeteig"],
      steps: ["Kneten@Mürbeteig", "Rühren@Füllung"],
    });
  });

  it("auf einen vorhandenen Namen: abgelehnt mit Hinweis, nichts geändert", () => {
    const s = setup();
    const before = layout(s.r());
    expect(s.renameSection(1, "teig")).toBe("„teig“ gibt es schon.");
    expect(s.renameSection(1, "")).toBe("Bitte einen Namen eingeben.");
    expect(layout(s.r())).toEqual(before);
  });

  it("einziger Abschnitt: leer entfernt die Überschrift", () => {
    const s = setup({
      sections: [{ section: "Teig" }],
      ingredients: [ing("Mehl", "Teig")],
      steps: [],
    });
    expect(s.renameSection(0, "")).toBeNull();
    expect(layout(s.r()).sections).toEqual([""]);
    expect(layout(s.r()).ingredients).toEqual(["Mehl@"]);
  });
});

describe("Anlegen", () => {
  it("+ Abschnitt verlangt einen eindeutigen Namen", () => {
    const s = setup();
    expect(s.addSection("  ")).toBe("Bitte einen Namen eingeben.");
    expect(s.addSection("Füllung")).toBe("„Füllung“ gibt es schon.");
    expect(s.r().sections).toHaveLength(2);
    expect(s.addSection("Guss")).toBeNull();
    expect(layout(s.r()).sections).toEqual(["Teig", "Füllung", "Guss"]);
  });

  it("PO-Fall (E-13): neuer Abschnitt neben unbenanntem ist keine Kopie", () => {
    const s = setup({
      sections: [{ section: "" }, { section: "Deko" }],
      ingredients: [ing("Mehl", ""), ing("Zucker", "")],
      steps: [step("Backen", "")],
    });
    expect(s.addSection("")).toBe("Bitte einen Namen eingeben.");
    expect(s.addSection("Füllung")).toBeNull();
    // Umbenennen des neuen zieht nichts vom unbenannten ab
    expect(s.renameSection(2, "Quarkfüllung")).toBeNull();
    expect(layout(s.r())).toEqual({
      sections: ["", "Deko", "Quarkfüllung"],
      ingredients: ["Mehl@", "Zucker@"],
      steps: ["Backen@"],
    });
  });

  it("Aufteilen legt zwei benannte Abschnitte an, Inhalt im ersten", () => {
    const s = setup({
      sections: [{ section: "" }],
      ingredients: [ing("Mehl", "")],
      steps: [step("Kneten", "")],
    });
    expect(s.splitSections("", "Füllung")).toEqual([
      "Bitte einen Namen eingeben.",
      null,
    ]);
    expect(s.splitSections("Teig", " teig")).toEqual([
      null,
      "„teig“ gibt es schon.",
    ]);
    expect(s.r().sections).toHaveLength(1);
    expect(s.splitSections("Teig", "Füllung")).toEqual([null, null]);
    expect(layout(s.r())).toEqual({
      sections: ["Teig", "Füllung"],
      ingredients: ["Mehl@Teig"],
      steps: ["Kneten@Teig"],
    });
  });
});

describe("Verschieben", () => {
  it("Nach oben/unten tauscht, an den Enden nichts", () => {
    const s = setup();
    s.moveSection(0, "up");
    s.moveSection(1, "down");
    expect(layout(s.r()).sections).toEqual(["Teig", "Füllung"]);
    s.moveSection(1, "up");
    expect(layout(s.r()).sections).toEqual(["Füllung", "Teig"]);
  });
});

describe("Löschen (D4)", () => {
  const three = () =>
    setup({
      sections: [
        { section: "Teig" },
        { section: "Füllung" },
        { section: "Guss" },
      ],
      ingredients: [
        ing("Mehl", "Teig"),
        ing("Quark", "Füllung"),
        ing("Butter", "Teig"),
        ing("Ei", "Füllung"),
        ing("Zucker", "Guss"),
      ],
      steps: [step("Kneten", "Teig"), step("Rühren", "Füllung")],
    });

  it("Übernehmen: Inhalt als Block hinter den des Ziels; Rückgängig stellt alles her", () => {
    const s = three();
    const before = layout(s.r());
    const sectionObj = s.r().sections[1];
    s.deleteSection(1, "Teig");
    expect(layout(s.r())).toEqual({
      sections: ["Teig", "Guss"],
      ingredients: [
        "Mehl@Teig",
        "Butter@Teig",
        "Quark@Teig",
        "Ei@Teig",
        "Zucker@Guss",
      ],
      steps: ["Kneten@Teig", "Rühren@Teig"],
    });
    expect(lastText()).toBe("Abschnitt „Füllung“ gelöscht, Inhalt in „Teig“.");
    lastUndo()();
    expect(layout(s.r())).toEqual(before);
    expect(s.r().sections[1]).toBe(sectionObj);
  });

  it("erster Abschnitt in den nächsten: Block davor", () => {
    const s = three();
    s.deleteSection(0, "Füllung");
    expect(layout(s.r()).ingredients).toEqual([
      "Mehl@Füllung",
      "Butter@Füllung",
      "Quark@Füllung",
      "Ei@Füllung",
      "Zucker@Guss",
    ]);
  });

  it("Mitlöschen: Einträge weg; Rückgängig an alter Stelle", () => {
    const s = three();
    const before = layout(s.r());
    s.deleteSection(1, null);
    expect(layout(s.r())).toEqual({
      sections: ["Teig", "Guss"],
      ingredients: ["Mehl@Teig", "Butter@Teig", "Zucker@Guss"],
      steps: ["Kneten@Teig"],
    });
    expect(lastText()).toBe("Abschnitt „Füllung“ gelöscht.");
    lastUndo()();
    expect(layout(s.r())).toEqual(before);
  });

  it("letzter Abschnitt wird unbenannt; Rückgängig gibt ihm den Namen zurück", () => {
    const s = setup();
    const before = layout(s.r());
    s.deleteSection(1, null);
    expect(layout(s.r())).toEqual({
      sections: [""],
      ingredients: ["Mehl@", "Butter@"],
      steps: ["Kneten@"],
    });
    lastUndo()();
    expect(layout(s.r())).toEqual(before);
  });

  it("Rückgängig, nachdem das Rezept ersetzt wurde: nichts, Toast schließt", async () => {
    const hide = vi.fn();
    toast.mockReturnValue({ hide, closed: new Promise(() => {}) });
    const s = setup();
    s.deleteSection(1, null);
    const replaced = JSON.parse(JSON.stringify(s.r())) as Recipe;
    s.recipe.value = replaced;
    await nextTick();
    expect(hide).toHaveBeenCalledOnce();
    lastUndo()();
    expect(s.r().sections).toHaveLength(1);
  });
});
