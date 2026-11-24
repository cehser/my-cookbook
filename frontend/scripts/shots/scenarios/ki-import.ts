/** KI-Import als AppSheet (U.7): FAB → „KI-Import“, drei erzeugte Seiten, Erkennen → Editor (7.1). */

import type { Scenario, Step } from "../types.ts";
import { apfelkuchen, user } from "./common.ts";

const openImport: Step[] = [
  ".fab-button",
  ".fab-menu-item:has-text('KI-Import')",
];
const threePages: Step = {
  upload: "[role=dialog] input[type=file]",
  images: ["Hefezopf", "Seite 2", "Seite 3"],
  waitFor: "[role=dialog] .page-item >> nth=2",
};
const recognizeButton: Step =
  "[role=dialog] .tab-pane.active button:has-text('Erkennen')";
const aiResult = {
  model: "gpt-6-luna",
  recipe: {
    recipe_name: "Hefezopf",
    subtitle: "Omas Rezept, drei Seiten",
    ingredients: [],
    steps: [],
  },
};

/** URL-Import (W.65): Antwort wie das Backend sie für Chefkoch liefert (Bild aus JSON-LD). */
const CHEFKOCH_URL =
  "https://www.chefkoch.de/rezepte/4338851730109694/Lemon-Tree-Zitronenpasta-mit-Haehnchen.html";
const urlResult = {
  model: "gpt-6-luna",
  image_source: "jsonld",
  recipe: {
    recipe_name: "Lemon Tree – Zitronenpasta mit Hähnchen",
    source_url: CHEFKOCH_URL,
    // Lädt der Browser beim Foto aus dem Netz (sonst leere Vorschau)
    imageurl:
      "https://img.chefkoch-cdn.de/rezepte/4338851730109694/bilder/1573289/crop-960x540/lemon-tree-zitronenpasta-mit-haehnchen.jpg",
    ingredients: [
      {
        name: "Spaghetti",
        amounts: [{ amount: 400, unit: "g" }],
        section: "",
      },
    ],
    steps: [{ step: "Nudeln kochen.", notes: [], section: "" }],
    sections: [{ section: "" }],
  },
};

export const scenarios: Scenario[] = [
  {
    name: "ki-import-text",
    description:
      "KI-Import (U.24): Reiter „Text oder Link“, Textfeld mit Rand ≥ 3:1",
    route: "/",
    seed: { user, serverRecipes: [apfelkuchen] },
    waitForText: "Alle Rezepte",
    clicks: [
      ...openImport,
      "[role=dialog] [role=tab]:has-text('Text oder Link')",
    ],
  },
  {
    name: "ki-import-seiten",
    description:
      "Startseite als editor (U.7): KI-Import mit drei Seiten, ◀▶ und Entfernen je Seite",
    route: "/",
    seed: { user, serverRecipes: [apfelkuchen] },
    waitForText: "Alle Rezepte",
    clicks: [...openImport, threePages],
  },
  {
    name: "ki-import-erkennung",
    description:
      "KI-Import (U.7): Erkennung läuft, Statuszeile mit Dauerhinweis und „Abbrechen“",
    route: "/",
    seed: { user, serverRecipes: [apfelkuchen] },
    responses: {
      "POST /ai/import/image": {
        status: 200,
        body: aiResult,
        delayMs: 60_000,
      },
    },
    waitForText: "Alle Rezepte",
    clicks: [
      ...openImport,
      threePages,
      recognizeButton,
      { scrollTo: "[role=dialog] [role=status]" },
    ],
  },
  {
    name: "ki-import-entwurf",
    description:
      "KI-Import (W.66): Dialog während der Erkennung geschlossen → neuer Entwurf auf Home, Toast mit „Öffnen“",
    route: "/",
    seed: { user, serverRecipes: [apfelkuchen] },
    responses: {
      "POST /ai/import/image": { status: 200, body: aiResult, delayMs: 1500 },
    },
    devices: ["iphone", "desktop"],
    waitForText: "Alle Rezepte",
    clicks: [
      ...openImport,
      threePages,
      recognizeButton,
      { press: "Escape" },
      // Entwurf und Toast kommen zusammen; der Toast ist fix, kein Ziel fürs Scrollen
      { scrollTo: ".draft-chip" },
    ],
  },
  {
    name: "ki-import-url-bild",
    description:
      "KI-Import per URL (W.65): Editor mit Bild aus den Seitenangaben und Herkunftshinweis",
    route: "/",
    seed: { user, serverRecipes: [apfelkuchen] },
    responses: {
      "POST /ai/import": { status: 200, body: urlResult },
    },
    waitForText: "Alle Rezepte",
    clicks: [
      ...openImport,
      "[role=dialog] [role=tab]:has-text('Text oder Link')",
      { fill: "[role=dialog] textarea", text: CHEFKOCH_URL },
      recognizeButton,
      ".edit-image-origin",
      { scrollTo: ".edit-image" },
    ],
  },
  {
    name: "ki-import-text-bild",
    description:
      "KI-Import per Text (W.69): Bild-Link steht im Text, Editor mit „Bild von der KI gefunden“",
    route: "/",
    seed: { user, serverRecipes: [apfelkuchen] },
    responses: {
      "POST /ai/import": {
        status: 200,
        body: { ...urlResult, image_source: "ai" },
      },
    },
    waitForText: "Alle Rezepte",
    clicks: [
      ...openImport,
      "[role=dialog] [role=tab]:has-text('Text oder Link')",
      {
        fill: "[role=dialog] textarea",
        text: `Lemon Tree – Zitronenpasta mit Hähnchen\nBild: ${urlResult.recipe.imageurl}\n400 g Spaghetti …`,
      },
      recognizeButton,
      ".edit-image-origin",
      { scrollTo: ".edit-image" },
    ],
  },
  {
    name: "ki-import-editor",
    description:
      "KI-Import (7.1): nach dem Erkennen direkt im Editor (Modus „neu“), Vorlage aufgeklappt",
    route: "/",
    seed: { user, serverRecipes: [apfelkuchen] },
    responses: {
      "POST /ai/import/image": { status: 200, body: aiResult },
    },
    waitForText: "Alle Rezepte",
    clicks: [
      ...openImport,
      threePages,
      recognizeButton,
      ".source-images summary",
      { scrollTo: ".source-images" },
    ],
  },
];
