import type { Ingredient, Recipe, Step } from "@/types/recipe";
import { effectiveSections } from "./recipeSections";
import { formatRecipeTime } from "./formatRecipeTime";
import { formatScaledAmount } from "./quantity";
import { textList } from "./textList";

/**
 * PDF eines Rezepts als pdfmake-Dokumentdefinition (10.1). Reine Funktion
 * ohne pdfmake: Erzeugt wird in `js/pdfRenderer.ts` (nachgeladen).
 *
 * Aufbau (A4 hochkant): Kopf (Titel, Untertitel, Infozeile, Tags), Bild,
 * Notizen, Hauptteil je Abschnitt in zwei Spalten (Zutaten schmal links,
 * Schritte breit rechts, Nummern je Abschnitt, R-13), Quelle und Autor.
 * Fußzeile jeder Seite: Rezeptname und Seitenzahl.
 */

/** pdfmake-Inhalt, bewusst locker typisiert (pdfmake hat keine Typen) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PdfContent = any;

export interface PdfDocDefinition {
  pageSize: "A4";
  pageOrientation: "portrait";
  pageMargins: [number, number, number, number];
  info: { title: string; author?: string; creator: string };
  defaultStyle: Record<string, unknown>;
  styles: Record<string, Record<string, unknown>>;
  content: PdfContent[];
  footer: (currentPage: number, pageCount: number) => PdfContent;
  pageBreakBefore: (
    node: PdfNodeInfo,
    ctx: { getFollowingNodesOnPage: () => PdfNodeInfo[] },
  ) => boolean;
}

/** Ausschnitt der Knoteninfo, die pdfmake `pageBreakBefore` übergibt */
export interface PdfNodeInfo {
  headlineLevel?: number;
  text?: unknown;
  pageNumbers?: number[];
}

export interface PdfScaling {
  /** Eingestellte Portionen, `null` ohne `yields` */
  portions: number | null;
  unit: string | null;
  /** Faktor der Umrechnung (`usePortions`) */
  factor: number;
}

export interface PdfOptions extends PdfScaling {
  /** Bild als Data-URL (JPEG), `null` ohne Bild */
  image: string | null;
}

/** Schriftname für pdfmake; `pdfRenderer.ts` registriert ihn */
export const PDF_FONT = "Inter";

const MUTED = "#555555";
const LIGHT = "#777777";
const RULE = "#cccccc";
const HACCP_FILL = "#fff4d6";
const HACCP_LINE = "#d99a00";
/** Nutzbare Breite: A4 (595 pt) minus Ränder */
const PAGE_MARGIN_X = 48;
const CONTENT_WIDTH = 595 - 2 * PAGE_MARGIN_X;
const IMAGE_MAX_HEIGHT = 220;

const DIFFICULTY: Record<string, string> = {
  easy: "Einfach",
  medium: "Mittel",
  hard: "Schwer",
};

const HACCP_LABELS: Record<string, string> = {
  control_point: "Kontrollpunkt",
  critical_control_point: "Kritischer Kontrollpunkt",
};

/**
 * Zeiten der Infozeile (Regel aus U.21): mit Gesamtzeit nur diese, sonst
 * alle vorhandenen Einzelzeiten mit Kurzbezeichnung.
 */
export function infoTimes(recipe: Recipe): string[] {
  const total = formatRecipeTime(recipe.total_time);
  if (total) return [`Gesamtzeit ${total}`];
  return (
    [
      ["Vorbereitung", recipe.prep_time],
      ["Kochen", recipe.cook_time],
      ["Backen", recipe.bake_time],
    ] as const
  )
    .map(([label, value]) => [label, formatRecipeTime(value)] as const)
    .filter(([, text]) => text)
    .map(([label, text]) => `${label} ${text}`);
}

/** Infozeile: Zeiten, Portionen, Schwierigkeit; nur vorhandene Werte */
export function infoLine(recipe: Recipe, scaling: PdfScaling): string {
  const items = infoTimes(recipe);
  if (scaling.portions && scaling.unit) {
    items.push(`${scaling.portions} ${scaling.unit}`);
  }
  const difficulty = DIFFICULTY[recipe.difficulty ?? ""];
  if (difficulty) items.push(difficulty);
  return items.join("  ·  ");
}

function cleanList(value: unknown): string[] {
  return textList(value)
    .map((x) => x.trim())
    .filter(Boolean);
}

function haccpEntries(haccp: unknown): { label: string; text: string }[] {
  if (typeof haccp === "string") {
    return haccp.trim() ? [{ label: "", text: haccp.trim() }] : [];
  }
  if (!haccp || typeof haccp !== "object") return [];
  return Object.entries(haccp as Record<string, unknown>)
    .filter(([, v]) => ["string", "number"].includes(typeof v))
    .map(([k, v]) => ({ label: HACCP_LABELS[k] ?? "", text: String(v).trim() }))
    .filter((e) => e.text);
}

function notesBlock(notes: string[]): PdfContent[] {
  return notes.map((n) => ({ text: n, style: "itemNote" }));
}

function ingredientBlock(ingredient: Ingredient, factor: number): PdfContent {
  const first = ingredient.amounts?.[0];
  const amount = [formatScaledAmount(first?.amount, factor), first?.unit ?? ""]
    .map((x) => x.trim())
    .filter(Boolean)
    .join(" ");
  const processing = cleanList(ingredient.processing).join(", ");
  const name: PdfContent[] = [ingredient.name ?? ""];
  if (processing) name.push({ text: `, ${processing}`, color: MUTED });
  return {
    unbreakable: true,
    margin: [0, 0, 0, 4],
    columns: [
      { width: 52, text: amount, bold: true },
      {
        width: "*",
        stack: [{ text: name }, ...notesBlock(cleanList(ingredient.notes))],
      },
    ],
    columnGap: 6,
  };
}

function haccpBlock(haccp: unknown): PdfContent[] {
  const entries = haccpEntries(haccp);
  if (!entries.length) return [];
  return [
    {
      margin: [0, 4, 0, 0],
      table: {
        widths: ["*"],
        body: [
          [
            {
              fillColor: HACCP_FILL,
              stack: [
                { text: "HACCP", bold: true, fontSize: 8, color: "#7a5600" },
                ...entries.map((e) => ({
                  text: e.label
                    ? [{ text: `${e.label}: `, bold: true }, e.text]
                    : e.text,
                  fontSize: 9,
                })),
              ],
            },
          ],
        ],
      },
      layout: {
        hLineWidth: () => 0,
        vLineWidth: (i: number) => (i === 0 ? 2 : 0),
        vLineColor: () => HACCP_LINE,
        paddingLeft: () => 6,
        paddingRight: () => 6,
        paddingTop: () => 3,
        paddingBottom: () => 3,
      },
    },
  ];
}

function stepBlock(step: Step, number: number): PdfContent {
  return {
    unbreakable: true,
    margin: [0, 0, 0, 8],
    columns: [
      { width: 18, text: `${number}.`, bold: true },
      {
        width: "*",
        stack: [
          { text: step.step ?? "" },
          ...notesBlock(cleanList(step.notes)),
          ...haccpBlock(step.haccp),
        ],
      },
    ],
    columnGap: 4,
  };
}

function header(recipe: Recipe, scaling: PdfScaling): PdfContent[] {
  const out: PdfContent[] = [{ text: recipe.recipe_name, style: "title" }];
  const subtitle = recipe.subtitle?.trim();
  if (subtitle) out.push({ text: subtitle, style: "subtitle" });
  const info = infoLine(recipe, scaling);
  if (info) out.push({ text: info, style: "info" });
  const tags = cleanList(recipe.tags);
  if (tags.length) out.push({ text: tags.join(" · "), style: "tags" });
  return out;
}

function notesSection(recipe: Recipe): PdfContent[] {
  const text = (recipe.notes ?? "").trim();
  if (!text) return [];
  return [
    {
      margin: [0, 0, 0, 14],
      table: {
        widths: ["*"],
        body: [
          [
            {
              stack: [
                { text: "Notizen", bold: true, margin: [0, 0, 0, 2] },
                { text },
              ],
            },
          ],
        ],
      },
      layout: {
        hLineColor: () => RULE,
        vLineColor: () => RULE,
        hLineWidth: () => 0.75,
        vLineWidth: () => 0.75,
        paddingLeft: () => 8,
        paddingRight: () => 8,
        paddingTop: () => 6,
        paddingBottom: () => 6,
      },
    },
  ];
}

const COLUMN_GAP = 20;
const INGREDIENT_WIDTH = "36%";

function mainPart(recipe: Recipe, factor: number): PdfContent[] {
  const ingredients = recipe.ingredients ?? [];
  const steps = recipe.steps ?? [];
  const sections = effectiveSections(recipe.sections ?? [], [
    ...ingredients,
    ...steps,
  ]);
  if (!sections.length) return [];

  const out: PdfContent[] = [
    {
      headlineLevel: 1,
      columns: [
        {
          width: INGREDIENT_WIDTH,
          text: "Zutaten",
          style: "h2",
          headlineLevel: 2,
        },
        { width: "*", text: "Zubereitung", style: "h2", headlineLevel: 2 },
      ],
      columnGap: COLUMN_GAP,
    },
  ];

  for (const section of sections) {
    const name = section.section;
    const ing = ingredients.filter((x) => (x.section ?? "") === name);
    const st = steps.filter((x) => (x.section ?? "") === name);
    if (name) {
      out.push({ text: name, style: "h3", headlineLevel: 1 });
    }
    out.push({
      margin: [0, 0, 0, 10],
      columns: [
        {
          width: INGREDIENT_WIDTH,
          stack: ing.map((i) => ingredientBlock(i, factor)),
        },
        // Nummern je Abschnitt (R-13)
        { width: "*", stack: st.map((s, idx) => stepBlock(s, idx + 1)) },
      ],
      columnGap: COLUMN_GAP,
    });
  }
  return out;
}

/** Quelle (Link und/oder Buch) und Autor wie die Fußzeile der Ansicht (U.21) */
function sourceLine(recipe: Recipe): PdfContent[] {
  const parts: PdfContent[] = [];
  const raw = recipe.source_url?.trim();
  const book = recipe.source_book?.trim();
  const author = recipe.author?.trim();
  const source: PdfContent[] = [];
  if (raw) {
    let link: { text: string; link?: string } = { text: raw };
    try {
      const url = new URL(raw);
      if (url.protocol === "http:" || url.protocol === "https:") {
        link = { text: url.href, link: url.href };
      }
    } catch {
      // kein gültiger Link: als Text
    }
    source.push(link);
  }
  if (book) source.push(source.length ? `, ${book}` : book);
  if (source.length) parts.push("Quelle: ", ...source);
  if (author) parts.push(`${parts.length ? "  ·  " : ""}Autor: ${author}`);
  if (!parts.length) return [];
  return [
    {
      canvas: [
        {
          type: "line",
          x1: 0,
          y1: 0,
          x2: CONTENT_WIDTH,
          y2: 0,
          lineWidth: 0.5,
          lineColor: RULE,
        },
      ],
      margin: [0, 6, 0, 6],
    },
    { text: parts, style: "source", unbreakable: true },
  ];
}

/**
 * Überschrift nicht allein am Seitenende: Folgt ihr auf derselben Seite
 * kein Inhaltstext mehr (Überschriften zählen nicht), beginnt sie auf der
 * nächsten. Ebene 1 = Überschrift mit Umbruchprüfung, 2 = Teil einer solchen.
 */
export function keepHeadingWithNext(
  node: PdfNodeInfo,
  ctx: { getFollowingNodesOnPage: () => PdfNodeInfo[] },
): boolean {
  if (node.headlineLevel !== 1) return false;
  return !ctx
    .getFollowingNodesOnPage()
    .some((n) => n.text !== undefined && n.headlineLevel === undefined);
}

export function recipePdfDefinition(
  recipe: Recipe,
  options: PdfOptions,
): PdfDocDefinition {
  const name = recipe.recipe_name || "Rezept";
  const content: PdfContent[] = [...header(recipe, options)];
  if (options.image) {
    content.push({
      image: options.image,
      fit: [CONTENT_WIDTH, IMAGE_MAX_HEIGHT],
      alignment: "center",
      margin: [0, 10, 0, 0],
    });
  }
  content.push({ text: "", margin: [0, 14, 0, 0] });
  content.push(...notesSection(recipe));
  content.push(...mainPart(recipe, options.factor));
  content.push(...sourceLine(recipe));

  return {
    pageSize: "A4",
    pageOrientation: "portrait",
    pageMargins: [PAGE_MARGIN_X, 44, PAGE_MARGIN_X, 52],
    info: {
      title: name,
      ...(recipe.author?.trim() ? { author: recipe.author.trim() } : {}),
      creator: "Kochbuch",
    },
    defaultStyle: { font: PDF_FONT, fontSize: 10, lineHeight: 1.25 },
    styles: {
      title: { fontSize: 22, bold: true, lineHeight: 1.1 },
      subtitle: { fontSize: 12, color: MUTED, margin: [0, 2, 0, 0] },
      info: { fontSize: 10, margin: [0, 6, 0, 0] },
      tags: { fontSize: 8, color: LIGHT, margin: [0, 3, 0, 0] },
      h2: { fontSize: 13, bold: true, margin: [0, 0, 0, 6] },
      h3: { fontSize: 11, bold: true, margin: [0, 4, 0, 6] },
      itemNote: { fontSize: 8.5, color: MUTED, lineHeight: 1.2 },
      source: { fontSize: 8.5, color: MUTED },
      footer: { fontSize: 8, color: LIGHT },
    },
    content,
    footer: (currentPage, pageCount) => ({
      margin: [PAGE_MARGIN_X, 18, PAGE_MARGIN_X, 0],
      columns: [
        { text: name, style: "footer", width: "*" },
        {
          text: `Seite ${currentPage} von ${pageCount}`,
          style: "footer",
          alignment: "right",
          width: "auto",
        },
      ],
    }),
    pageBreakBefore: keepHeadingWithNext,
  };
}
