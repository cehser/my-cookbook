/** Home: Karten, Kartenmenü, Tags an der Karte, FAB (U.14). */

import type { Recipe } from "../../../src/types/recipe.ts";
import type { Scenario, ServerRecipe } from "../types.ts";
import { apfelkuchen, user } from "./common.ts";

const card = (
  id: string,
  recipe_name: string,
  tags: string[],
  subtitle = "",
): ServerRecipe => ({
  id,
  recipe_name,
  tags,
  data: {
    subtitle,
    ingredients: [{ name: "Salz", amounts: [{ amount: 1, unit: "Prise" }] }],
    steps: [{ step: "Kochen.", section: "" }],
  },
});

const recipes: ServerRecipe[] = [
  apfelkuchen,
  card("1d5b2a40-1111-4c1a-9a01-000000000001", "Bohneneintopf", ["Suppe"]),
  card("1d5b2a40-1111-4c1a-9a01-000000000002", "Couscous-Salat", ["Salat"]),
  card("1d5b2a40-1111-4c1a-9a01-000000000003", "Dinkelbrot", ["Brot"]),
  card("1d5b2a40-1111-4c1a-9a01-000000000004", "Erbsensuppe", ["Suppe"]),
  card("1d5b2a40-1111-4c1a-9a01-000000000005", "Flammkuchen", ["Ofen"]),
  card("1d5b2a40-1111-4c1a-9a01-000000000006", "Gulasch", ["Fleisch"]),
  card("1d5b2a40-1111-4c1a-9a01-000000000007", "Hefezopf", ["Kuchen"]),
];

/** Entwurf eines neuen Rezepts (7.1) und eines bestehenden, je Nutzer */
const draftsSeed = {
  [`draft:${user.sub}:7a1e0000-0000-4000-8000-000000000071`]: JSON.stringify({
    savedAt: "2026-11-23T18:05:00Z",
    sub: user.sub,
    isNew: true,
    recipe: {
      recipe_uuid: "7a1e0000-0000-4000-8000-000000000071",
      recipe_name: "Zwetschgendatschi",
      ingredients: [],
      steps: [],
      sections: [{ section: "" }],
      lastUpdated: "2026-11-23T18:05:00Z",
    },
  }),
  [`draft:${user.sub}:7a1e0000-0000-4000-8000-000000000072`]: JSON.stringify({
    savedAt: "2026-11-23T18:10:00Z",
    sub: user.sub,
    isNew: true,
    recipe: {
      recipe_uuid: "7a1e0000-0000-4000-8000-000000000072",
      recipe_name: "",
      ingredients: [],
      steps: [],
      sections: [{ section: "" }],
      lastUpdated: "2026-11-23T18:10:00Z",
    },
  }),
  [`draft:${user.sub}:${apfelkuchen.id}`]: JSON.stringify({
    savedAt: "2026-11-23T17:00:00Z",
    sub: user.sub,
    recipe: {
      recipe_uuid: apfelkuchen.id,
      recipe_name: "Apfelkuchen",
      ingredients: [],
      steps: [],
      sections: [{ section: "" }],
      lastUpdated: "2026-11-23T17:00:00Z",
    },
  }),
};

/**
 * Lange Liste (W.83): Startseite scrollt auch auf dem Desktop. Das Ziel
 * „Zwiebelkuchen“ ist eine vorgemerkte Anlage (POST 503): Sie steht
 * vollständig im Store und erscheint sofort in voller Länge. Ein Serverrezept
 * zeigte erst die kurze Listenzeile, der Browser klemmte die Position dabei
 * auf 0, und der Fall aus W.71 (Rezept übernimmt die Position der
 * Startseite) wäre nicht zu sehen.
 */
const zwiebelkuchen: Recipe = {
  recipe_uuid: "1d5b2a40-2222-4c1a-9a01-000000000099",
  recipe_name: "Zwiebelkuchen",
  tags: ["Alltag"],
  ingredients: [
    { name: "Zwiebeln", amounts: [{ amount: 1, unit: "kg" }], section: "" },
  ],
  steps: Array.from({ length: 30 }, (_, n) => ({
    step: `Schritt ${n + 1}: Zwiebeln schneiden, dünsten und abschmecken.`,
    section: "",
  })),
  sections: [{ section: "" }],
  lastUpdated: "2026-11-26T10:00:00Z",
};

const longSeed = {
  user,
  serverRecipes: [
    ...recipes,
    ...[
      "Kartoffelsalat",
      "Linsencurry",
      "Minestrone",
      "Nudelauflauf",
      "Ofengemüse",
      "Pfannkuchen",
      "Quiche",
      "Risotto",
      "Spätzle",
      "Tomatensuppe",
      "Waffeln",
    ].map((name, i) =>
      card(`1d5b2a40-2222-4c1a-9a01-0000000000${10 + i}`, name, ["Alltag"]),
    ),
  ],
  pending: [{ recipe: zwiebelkuchen }],
};

export const scenarios: Scenario[] = [
  {
    name: "suche",
    description:
      "Suche (U.24): Suchfeld und Auswahlfelder mit Rand ≥ 3:1, ohne Fokus (die Suche fokussiert beim Öffnen, Klick daneben)",
    route: "/search",
    seed: { user, serverRecipes: recipes },
    waitForText: "Suche nach Rezepten",
    clicks: ["text=Suche nach Rezepten"],
  },
  {
    name: "suche-fokus",
    description:
      "Suche (U.24): Suchfeld fokussiert, Rand in Primär mit Fokusring",
    route: "/search",
    seed: { user, serverRecipes: recipes },
    waitForText: "Suche nach Rezepten",
    clicks: [".search-input"],
  },
  {
    name: "home-entwuerfe",
    description:
      "Home (7.1): „Entwürfe“ mit neuem Rezept (Titel bzw. „Neues Rezept“) und bearbeitetem Rezept",
    route: "/",
    seed: { user, serverRecipes: recipes, localStorage: draftsSeed },
    waitForText: "Entwürfe",
  },
  {
    name: "home-karten",
    description:
      "Home als editor (U.14): Karten mit Stern und ⋮ (44 pt), FAB, Platz unter dem Raster",
    route: "/",
    seed: { user, serverRecipes: recipes },
    waitForText: "Hefezopf",
    fullPage: true,
  },
  {
    name: "home-fab",
    description:
      "Home (U.14, H-04): FAB offen, nur „Neues Rezept“ und „KI-Import“",
    route: "/",
    seed: { user, serverRecipes: recipes },
    waitForText: "Hefezopf",
    clicks: [".fab-button"],
  },
  {
    name: "home-fab-nav",
    description:
      "Home (W.71): FAB über der Bottom Nav (Safe-Area am Gerät, im Harness 0)",
    route: "/",
    seed: { user, serverRecipes: recipes },
    devices: ["iphone", "iphone-se", "desktop"],
    waitForText: "Hefezopf",
  },
  {
    name: "home-toast",
    description:
      "Home (W.80): Toast „gelöscht“ direkt über der Bottom Nav (unter 768 px mittig), FAB weicht nach oben aus",
    route: "/",
    seed: { user: { ...user, role: "admin" }, serverRecipes: recipes },
    devices: ["iphone", "iphone-se", "desktop"],
    waitForText: "Hefezopf",
    clicks: [
      "button[aria-label='Aktionen für Bohneneintopf']",
      "[role=menu] [role=menuitem]:has-text('Löschen')",
      { scrollTo: ".toast" },
    ],
  },
  {
    name: "home-rezept-oben",
    description:
      "Home ganz nach unten gescrollt → Rezept öffnen (W.83): Rezept beginnt oben",
    route: "/",
    seed: longSeed,
    responses: { "POST /recipes": { status: 503 } },
    devices: ["iphone", "desktop"],
    themes: ["hell"],
    waitForText: "Zwiebelkuchen",
    clicks: [
      { scrollTo: "a:has(h3:has-text('Zwiebelkuchen'))" },
      "a:has(h3:has-text('Zwiebelkuchen'))",
      { waitFor: "#recipe h1" },
    ],
  },
  {
    name: "home-rezept-zurueck",
    description:
      "… und zurück (W.79/W.83): Startseite wieder an der gemerkten Stelle",
    route: "/",
    seed: longSeed,
    responses: { "POST /recipes": { status: 503 } },
    devices: ["iphone", "desktop"],
    themes: ["hell"],
    waitForText: "Zwiebelkuchen",
    clicks: [
      { scrollTo: "a:has(h3:has-text('Zwiebelkuchen'))" },
      "a:has(h3:has-text('Zwiebelkuchen'))",
      { waitFor: "#recipe h1" },
      ".view-header button[title='Zurück']",
      { waitFor: ".home-view, h3:has-text('Zwiebelkuchen')" },
    ],
  },
  {
    name: "home-kartenmenue",
    description:
      "Home (U.14, H-05): Kartenmenü der zweiten Reihe liegt über der Karte darunter",
    route: "/",
    seed: { user: { ...user, role: "admin" }, serverRecipes: recipes },
    waitForText: "Hefezopf",
    clicks: ["button[aria-label='Aktionen für Couscous-Salat']"],
  },
  {
    name: "home-kartenmenue-unten",
    description:
      "Home (U.14, H-05): Kartenmenü der untersten Reihe über FAB und Bottom Nav bzw. nach oben geöffnet",
    route: "/",
    seed: {
      user: { ...user, role: "admin" },
      serverRecipes: [
        ...recipes,
        ...["Kartoffelsalat", "Linsencurry", "Minestrone", "Nudelauflauf"].map(
          (name, i) =>
            card(`1d5b2a40-1111-4c1a-9a01-00000000001${i}`, name, ["Alltag"]),
        ),
      ],
    },
    waitForText: "Nudelauflauf",
    clicks: [
      { scrollTo: "button[aria-label='Aktionen für Nudelauflauf']" },
      "button[aria-label='Aktionen für Nudelauflauf']",
    ],
  },
  {
    name: "home-tag-sheet",
    description:
      "Home (U.14): Kartenmenü → Tags öffnet den TagPicker, Änderung sofort gespeichert",
    route: "/",
    seed: { user, serverRecipes: recipes },
    waitForText: "Hefezopf",
    clicks: [
      "button[aria-label='Aktionen für Apfelkuchen']",
      "[role=menu] [role=menuitem]:has-text('Tags')",
      "[role=dialog] [role=checkbox]:has-text('Ofen')",
    ],
  },
];
