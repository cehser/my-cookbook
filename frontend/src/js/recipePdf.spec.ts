import { describe, expect, it } from "vitest";
import type { Recipe } from "@/types/recipe";
import {
  infoLine,
  keepHeadingWithNext,
  recipePdfDefinition,
  SEP,
  SEP_TIGHT,
  type PdfContent,
  type PdfOptions,
} from "./recipePdf";

/** Lesbare Erwartung („  ·  “, „ · “) auf die Trenner mit geschütztem Leerzeichen */
const sep = (s: string) =>
  s.replaceAll("  ·  ", SEP).replaceAll(" · ", SEP_TIGHT);

describe("Trenner im PDF (W.67)", () => {
  it("vor dem „·“ nur geschützte Leerzeichen: kein Umbruch davor", () => {
    for (const s of [SEP, SEP_TIGHT]) {
      const [before, after] = s.split("·");
      expect(before).toMatch(/^\u00a0+$/);
      expect(after).toMatch(/^ +$/);
    }
  });
});

/** Alle Texte eines Knotens (rekursiv, in Dokumentreihenfolge) */
function texts(node: PdfContent): string[] {
  if (typeof node === "string") return [node];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (!node || typeof node !== "object") return [];
  const out: string[] = [];
  if ("text" in node) out.push(texts(node.text).join(""));
  for (const key of ["stack", "columns"]) {
    if (key in node) out.push(...texts(node[key]));
  }
  if (node.table) out.push(...texts(node.table.body));
  return out;
}

/** Knoten mit einer Eigenschaft (rekursiv) */
function nodesWith(node: PdfContent, key: string): PdfContent[] {
  if (Array.isArray(node)) return node.flatMap((n) => nodesWith(n, key));
  if (!node || typeof node !== "object") return [];
  const own = key in node ? [node] : [];
  const children = ["stack", "columns", "content"]
    .filter((k) => k in node)
    .flatMap((k) => nodesWith(node[k], key));
  const table = node.table ? nodesWith(node.table.body, key) : [];
  return [...own, ...children, ...table];
}

const recipe = (over: Partial<Recipe> = {}): Recipe => ({
  recipe_uuid: "r1",
  recipe_name: "Apfelkuchen",
  subtitle: "Mit Streuseln",
  total_time: 90,
  difficulty: "medium",
  yields: [{ value: 4, unit: "Stück" }],
  tags: ["Kuchen", "Backen"],
  notes: "Am Vortag backen.",
  source_url: "https://www.chefkoch.de/rezepte/1",
  source_book: "Omas Backbuch",
  author: "Oma Erna",
  sections: [{ section: "Teig" }, { section: "Belag" }],
  ingredients: [
    {
      name: "Mehl",
      amounts: [{ amount: 200, unit: "g" }],
      section: "Teig",
      processing: ["gesiebt"],
      notes: ["Type 405"],
    },
    {
      name: "Zimt",
      amounts: [{ amount: 0.75, unit: "TL" }],
      section: "Belag",
    },
  ],
  steps: [
    { step: "Mehl sieben.", section: "Teig" },
    {
      step: "Teig kneten.",
      section: "Teig",
      notes: ["Nicht zu lange"],
    },
    {
      step: "Äpfel auflegen.",
      section: "Belag",
      haccp: { critical_control_point: "Kerntemperatur 75 °C" },
    },
  ],
  lastUpdated: "",
  ...over,
});

const options = (over: Partial<PdfOptions> = {}): PdfOptions => ({
  portions: 8,
  unit: "Stück",
  factor: 2,
  image: null,
  ...over,
});

describe("recipePdfDefinition", () => {
  it("Kopf: Titel, Untertitel, Infozeile mit eingestellten Portionen, Tags", () => {
    const def = recipePdfDefinition(recipe(), options());
    const all = texts(def.content);
    expect(all.slice(0, 4)).toEqual([
      "Apfelkuchen",
      "Mit Streuseln",
      sep("Gesamtzeit 1 Std. 30 Min.  ·  8 Stück  ·  Mittel"),
      sep("Kuchen · Backen"),
    ]);
    expect(def.pageSize).toBe("A4");
    expect(def.info.title).toBe("Apfelkuchen");
  });

  it("Nährwerte (13.2): kompakte Zeile unter der Infozeile, unabhängig von den Portionen", () => {
    const nutrition = {
      per_portion: { kcal: 254, protein_g: 4.4, fat_g: 11.6, carbs_g: 33 },
      portions: 4,
      items: [],
      basis: "b",
      model: "m",
      estimated_at: "2026-11-24T12:00:00+00:00",
      stale: true,
    };
    const def = recipePdfDefinition(recipe({ nutrition }), options());
    expect(texts(def.content).slice(2, 4)).toEqual([
      sep("Gesamtzeit 1 Std. 30 Min.  ·  8 Stück  ·  Mittel"),
      "≈ 250 kcal · 4 g Eiweiß · 12 g Fett · 33 g KH je Portion (geschätzt, veraltet)",
    ]);
    expect(
      texts(recipePdfDefinition(recipe(), options()).content),
    ).not.toContain(expect.stringContaining("kcal"));
  });

  it("Zutaten umgerechnet mit Bruch, Einheit, Verarbeitung und Notiz", () => {
    const all = texts(recipePdfDefinition(recipe(), options()).content);
    expect(all).toContain("400 g");
    expect(all).toContain("Mehl, gesiebt");
    expect(all).toContain("Type 405");
    expect(all).toContain("1½ TL");
    expect(all).toContain("Zimt");
  });

  it("Mengen wie die Ansicht: Brüche unter 10, sonst dezimal (U.26)", () => {
    const r = recipe({
      ingredients: [
        { name: "Zucker", amounts: [{ amount: 1, unit: "EL" }], section: "" },
        { name: "Salz", amounts: [{ amount: 0.3, unit: "TL" }], section: "" },
      ],
    });
    const all = texts(
      recipePdfDefinition(r, options({ factor: 1 / 3 })).content,
    );
    expect(all).toContain("⅓ EL");
    expect(all).toContain("0,1 TL");
  });

  it("Schritte nummeriert je Abschnitt (R-13), Notizen und HACCP", () => {
    const all = texts(recipePdfDefinition(recipe(), options()).content);
    const teig = all.indexOf("Teig");
    const belag = all.indexOf("Belag");
    expect(teig).toBeGreaterThan(-1);
    expect(belag).toBeGreaterThan(teig);
    expect(all.slice(teig, belag).filter((t) => /^\d+\.$/.test(t))).toEqual([
      "1.",
      "2.",
    ]);
    expect(all.slice(belag).filter((t) => /^\d+\.$/.test(t))).toEqual(["1."]);
    expect(all).toContain("Nicht zu lange");
    expect(all).toContain("HACCP");
    expect(all).toContain("Kritischer Kontrollpunkt: Kerntemperatur 75 °C");
  });

  it("Notizen vor der Zubereitung, Quelle und Autor am Ende", () => {
    const all = texts(recipePdfDefinition(recipe(), options()).content);
    const notes = all.indexOf("Am Vortag backen.");
    expect(notes).toBeGreaterThan(-1);
    expect(notes).toBeLessThan(all.indexOf("Zubereitung"));
    expect(all.at(-1)).toBe(
      sep(
        "Quelle: https://www.chefkoch.de/rezepte/1, Omas Backbuch  ·  Autor: Oma Erna",
      ),
    );
    // Link anklickbar
    const source = recipePdfDefinition(recipe(), options()).content.at(-1);
    expect(source.text).toContainEqual({
      text: "https://www.chefkoch.de/rezepte/1",
      link: "https://www.chefkoch.de/rezepte/1",
    });
  });

  it("ohne Bild kein Bild, mit Bild in begrenzter Höhe", () => {
    const without = recipePdfDefinition(recipe(), options());
    expect(nodesWith(without.content, "image")).toEqual([]);

    const withImage = recipePdfDefinition(
      recipe(),
      options({ image: "data:image/jpeg;base64,AAAA" }),
    );
    const images = nodesWith(withImage.content, "image");
    expect(images).toHaveLength(1);
    expect(images[0].fit[1]).toBeLessThanOrEqual(220);
  });

  it("knappes Rezept: nur vorhandene Angaben, keine leeren Blöcke", () => {
    const def = recipePdfDefinition(
      {
        recipe_uuid: "r2",
        recipe_name: "Tee",
        sections: [{ section: "" }],
        ingredients: [{ name: "Wasser", amounts: [], section: "" }],
        steps: [{ step: "Aufgießen.", section: "" }],
        lastUpdated: "",
      },
      options({ portions: null, unit: null, factor: 1 }),
    );
    const all = texts(def.content);
    expect(all).not.toContain("Notizen");
    expect(all.join("|")).not.toMatch(/Quelle|Autor|Gesamtzeit/);
    expect(all).toContain("Wasser");
    expect(all).toContain("1.");
  });

  it("leerer Rezeptname: „Rezept“ als Titel und in der Fußzeile", () => {
    const def = recipePdfDefinition(recipe({ recipe_name: "  " }), options());
    expect(texts(def.content)[0]).toBe("Rezept");
    expect(texts(def.footer(1, 1))[0]).toBe("Rezept");
    expect(def.info.title).toBe("Rezept");
  });

  it("Fußzeile: Rezeptname und Seitenzahl", () => {
    const def = recipePdfDefinition(recipe(), options());
    expect(texts(def.footer(2, 3))).toEqual(["Apfelkuchen", "Seite 2 von 3"]);
  });
});

describe("infoLine", () => {
  it("ohne Gesamtzeit die Einzelzeiten, ohne „Min Min“", () => {
    expect(
      infoLine(
        recipe({ total_time: null, prep_time: 15, bake_time: 45 }),
        options({ portions: null, unit: null }),
      ),
    ).toBe(sep("Vorbereitung 15 Min.  ·  Backen 45 Min.  ·  Mittel"));
  });

  it("mit Gesamtzeit zusätzlich die Einzelzeiten (W.64)", () => {
    expect(
      infoLine(
        recipe({ total_time: 100, bake_time: 45 }),
        options({ portions: null, unit: null }),
      ),
    ).toBe(sep("Gesamtzeit 1 Std. 40 Min.  ·  Backen 45 Min.  ·  Mittel"));
  });
});

describe("keepHeadingWithNext", () => {
  const next = (nodes: object[]) => ({ getFollowingNodesOnPage: () => nodes });

  it("Überschrift ohne folgenden Inhalt auf der Seite → Umbruch davor", () => {
    expect(keepHeadingWithNext({ headlineLevel: 1 }, next([]))).toBe(true);
    // Teile der Überschrift zählen nicht als Inhalt
    expect(
      keepHeadingWithNext(
        { headlineLevel: 1 },
        next([{ text: "Zutaten", headlineLevel: 2 }]),
      ),
    ).toBe(true);
  });

  it("mit folgendem Inhalt oder ohne Überschrift kein Umbruch", () => {
    expect(
      keepHeadingWithNext({ headlineLevel: 1 }, next([{ text: "1." }])),
    ).toBe(false);
    expect(keepHeadingWithNext({ text: "x" }, next([]))).toBe(false);
  });
});
