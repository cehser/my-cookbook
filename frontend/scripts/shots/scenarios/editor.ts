/** Editor (U.5, U.6 Zeilen, U.19 Abschnitte) und Ladefehler im Editor. */

import type { DeviceName, Scenario } from "../types.ts";
import { SERVER_ID, apfelkuchen, user } from "./common.ts";

// U.5: Editor mit Bild, Tags, Ergibt; Entwurf mit Zeitstempel
const editLasagne = {
  id: SERVER_ID,
  recipe_name: "Lasagne alla Bolognese",
  tags: ["Pasta", "Ofen"],
  data: {
    subtitle: "wie bei Oma",
    yields: [{ unit: "Portionen", value: 6 }],
    author: "Oma Erna",
    ingredients: [
      {
        name: "Rinderhack",
        amounts: [{ amount: 400, unit: "g" }],
        section: "",
      },
      { name: "Zwiebel", amounts: [{ amount: 1, unit: "Stück" }], section: "" },
    ],
    steps: [{ step: "Zwiebel würfeln und glasig dünsten.", section: "" }],
  },
};

const lasagneDraft = JSON.stringify({
  savedAt: "2026-11-17T13:20:00Z",
  recipe: {
    recipe_uuid: SERVER_ID,
    recipe_name: "Lasagne alla Bolognese",
    subtitle: "wie bei Oma, mit Béchamel",
    tags: ["Pasta", "Ofen"],
    yields: [{ unit: "Portionen", value: 6 }],
    author: "Oma Erna",
    ingredients: editLasagne.data.ingredients,
    steps: editLasagne.data.steps,
    sections: [{ section: "" }],
    lastUpdated: "2026-11-17T13:20:00Z",
  },
});

const editorSeed = {
  user,
  serverRecipes: [
    editLasagne,
    {
      ...apfelkuchen,
      id: "3f9a2c71-5b8e-4d02-b6a4-9e1c7d3f2a58",
      tags: ["Kuchen", "Weihnachten", "Weihnachtsplätzchen"],
    },
  ],
};

/** Neues Rezept (7.1): frische UUID, nur im Editor, nicht auf dem Server */
const NEW_ID = "7a1e0000-0000-4000-8000-000000000071";

export const scenarios: Scenario[] = [
  {
    name: "edit-neu-leer",
    description:
      "Neues Rezept (7.1, FAB): Editor im Modus „neu“, Titel mit Fokus, je eine leere Zutat- und Schrittzeile",
    route: `/edit/${NEW_ID}?neu=1`,
    seed: editorSeed,
    waitForText: "Rezept-Inhalt",
  },
  {
    name: "edit-oben",
    description:
      "Editor oben (U.5): Kopfleiste mit Status, Titel, Tags als Chips, Bild, Ergibt",
    route: `/edit/${SERVER_ID}`,
    seed: editorSeed,
    waitForText: "Ergibt",
  },
  {
    name: "edit-entwurf-banner",
    description:
      "Editor mit wiederhergestelltem Entwurf (U.5): Banner „Entwurf vom …“, Status „Entwurf gesichert“",
    route: `/edit/${SERVER_ID}`,
    seed: {
      ...editorSeed,
      localStorage: { [`draft:${SERVER_ID}`]: lasagneDraft },
    },
    waitForText: "wiederhergestellt",
  },
  {
    name: "edit-verlassen-sheet",
    description:
      "Editor mit Änderungen (Entwurf) → Schließen (U.5): Sheet Speichern / Als Entwurf behalten / Verwerfen / Weiter bearbeiten",
    route: `/edit/${SERVER_ID}`,
    seed: {
      ...editorSeed,
      localStorage: { [`draft:${SERVER_ID}`]: lasagneDraft },
    },
    waitForText: "wiederhergestellt",
    clicks: [".edit-close"],
  },
  {
    name: "edit-tag-sheet",
    description:
      "Editor → „＋ Tag“ (U.5): Tag-Sheet mit Suche, Häkchen und Auswahl",
    route: `/edit/${SERVER_ID}`,
    seed: editorSeed,
    waitForText: "Ergibt",
    clicks: [".edit-tag-add"],
  },
  {
    name: "edit-weitere-angaben-zu",
    description:
      "Editor ganze Seite (U.5): Reihenfolge, „Weitere Angaben“ zugeklappt am Ende",
    route: `/edit/${SERVER_ID}`,
    seed: editorSeed,
    waitForText: "Ergibt",
    fullPage: true,
  },
  {
    name: "edit-weitere-angaben-offen",
    description:
      "Editor ganze Seite (U.5): „Weitere Angaben“ aufgeklappt (Autor, Quelle, Zeiten, Schwierigkeit, Exponent, Notizen)",
    route: `/edit/${SERVER_ID}`,
    seed: editorSeed,
    waitForText: "Ergibt",
    clicks: [".more-details-summary"],
    fullPage: true,
  },
  {
    name: "edit-nicht-ladbar",
    description:
      "Editor eines Server-Rezepts, Detail-GET 503 ohne Cache: Meldung, Speichern ausgegraut",
    route: `/edit/${SERVER_ID}`,
    seed: { user, serverRecipes: [apfelkuchen] },
    responses: { "GET /recipes/:id": { status: 503 } },
    waitForText: "Rezept konnte nicht geladen werden",
  },
  // 12.4: Speichern gegen die Basis, inzwischen anderswo gespeichert (409)
  {
    name: "edit-konflikt-sheet",
    description:
      "Editor (12.4): Untertitel geändert, Speichern → 409, Minimal-Sheet „… wurde inzwischen geändert“ mit Meine übernehmen / Meine verwerfen / Abbrechen",
    route: `/edit/${SERVER_ID}`,
    seed: editorSeed,
    responses: {
      "PUT /recipes/:id": {
        status: 409,
        body: {
          detail: {
            code: "conflict",
            current: {
              id: SERVER_ID,
              recipe_name: editLasagne.recipe_name,
              data: {
                ...editLasagne.data,
                sections: [{ section: "" }],
                subtitle: "wie bei Oma, mit Ricotta",
              },
              tags: editLasagne.tags,
              first_image_id: null,
              created_by: user.sub,
              updated_by: user.sub,
              created_at: "2026-11-18T12:00:00Z",
              updated_at: "2026-11-24T19:30:00Z",
              revision: "00000000-0000-4000-8000-0000000000bb",
            },
          },
        },
      },
    },
    devices: ["iphone-se", "desktop"],
    waitForText: "Ergibt",
    clicks: [
      { fill: "#v2-subtitle", text: "wie bei Oma, mit Béchamel" },
      ".edit-save",
    ],
  },
  {
    name: "edit-konflikt-sheet-altentwurf",
    description:
      "Editor (12.4, O17): Altentwurf ohne Revision weicht vom Server ab, Speichern → Sheet „… Stand auf dem Server weicht ab“",
    route: `/edit/${SERVER_ID}`,
    seed: {
      ...editorSeed,
      localStorage: { [`draft:${SERVER_ID}`]: lasagneDraft },
    },
    devices: ["iphone-se"],
    waitForText: "wiederhergestellt",
    clicks: [".edit-save"],
  },
  // U.22: Bild nur verlinkt, Hinweis unter dem Bild
  {
    name: "edit-bild-verlinkt",
    description:
      "Editor eines Rezepts mit nur verlinktem Bild (U.22): Hinweis „Bild nur verlinkt“ mit „Bild übernehmen“ unter dem Bild",
    route: `/edit/${SERVER_ID}`,
    seed: {
      user,
      serverRecipes: [
        {
          ...editLasagne,
          data: {
            ...editLasagne.data,
            imageurl: "https://bilder.example/lasagne.jpg",
          },
        },
      ],
    },
    waitForText: "Bild nur verlinkt",
  },
  // U.6: Editor-Zeilen (Zutaten, ⋯-Menü, Löschen, Schritte, leeres Rezept)
  ...editRowScenarios(),
  // U.19: Abschnitte nur bei Bedarf (Aufteilen, Menü, Löschen)
  ...editSectionScenarios(),
  // W.63/W.64: beschriftete Zusatzzeilen, Platzhalter der Zeitfelder
  ...editExtraScenarios(),
];

function editExtraScenarios(): Scenario[] {
  const ID = "e3a7c915-2d4b-4f61-9c08-5b2e7d1a6f93";
  const suppe = {
    id: ID,
    recipe_name: "Kürbis-Kokos-Suppe",
    data: {
      yields: [{ unit: "Portionen", value: 4 }],
      bake_time: 45,
      ingredients: [
        {
          name: "Hokkaido-Kürbis",
          amounts: [{ amount: 1, unit: "Stück" }],
          processing: ["entkernt und grob gewürfelt"],
          section: "",
        },
        {
          name: "Kokosmilch",
          amounts: [{ amount: 400, unit: "ml" }],
          notes: ["Die fettreiche Sorte nehmen, sonst wird die Suppe wässrig."],
          section: "",
        },
        {
          name: "Gemüsebrühe",
          amounts: [{ amount: 500, unit: "ml" }],
          section: "",
        },
      ],
      steps: [
        {
          step: "Kürbis im Ofen weich backen.",
          section: "",
        },
        {
          step: "Mit Brühe und Kokosmilch pürieren.",
          section: "",
        },
        {
          step: "Zum Schluss mit Salz, Chili- und Kurkumapulver abschmecken.",
          notes: [
            "Die Suppe schmeckt am nächsten Tag doppelt so gut. Dazu passen Garnelenspieße (dann ist das Rezept allerdings nicht mehr vegan).",
          ],
          section: "",
        },
      ],
    },
  };
  const base = {
    route: `/edit/${ID}`,
    seed: { user, serverRecipes: [suppe] },
    waitForText: "Zutaten",
    devices: ["iphone-se", "desktop"] satisfies DeviceName[],
  };
  return [
    {
      ...base,
      name: "edit-zusatz-zutaten",
      description:
        "Editor (W.63): Zutat mit Verarbeitung und langer Notiz, beschriftet und eingerückt; am Desktop auch die Schritte",
      // Zeile 2 mittig: Zeile 1 samt „VERARBEITUNG“ bleibt unter dem Kopf frei
      clicks: [{ scrollTo: ".ingredient-list > .ingredient-row:nth-child(2)" }],
    },
    {
      ...base,
      // Desktop zeigt Schritte schon in edit-zusatz-zutaten (zweispaltig)
      devices: ["iphone-se"],
      name: "edit-zusatz-schritte",
      description:
        "Editor (W.63): Schritt mit langer Notiz, beschriftet, wächst mit",
      clicks: [{ scrollTo: ".section-steps .row-add" }],
    },
    {
      ...base,
      name: "edit-zeitfelder",
      description:
        "Editor (W.64): Zeitfelder, Backzeit 45 eingetragen, übrige leer mit Platzhalter",
      clicks: [".more-details-summary", { scrollTo: "#v2-total_time" }],
    },
  ];
}

function editSectionScenarios(): Scenario[] {
  const ID = "8b2f4e61-3c7d-4a90-b5e8-6d1f2a7c9e34";
  const zutat = (name: string, amount: number, unit: string, section = "") => ({
    name,
    amounts: [{ amount, unit }],
    section,
  });
  const ohne = {
    id: ID,
    recipe_name: "Käsekuchen",
    data: {
      ingredients: [
        zutat("Mehl", 200, "g"),
        zutat("Butter", 100, "g"),
        zutat("Quark", 500, "g"),
        zutat("Eier", 3, "Stück"),
      ],
      steps: [
        { step: "Mürbeteig kneten und kalt stellen.", section: "" },
        { step: "Quark mit Eiern glatt rühren.", section: "" },
      ],
    },
  };
  const mit = {
    id: ID,
    recipe_name: "Käsekuchen",
    data: {
      sections: [{ section: "Teig" }, { section: "Füllung" }],
      ingredients: [
        zutat("Mehl", 200, "g", "Teig"),
        zutat("Butter", 100, "g", "Teig"),
        zutat("Quark", 500, "g", "Füllung"),
        zutat("Eier", 3, "Stück", "Füllung"),
      ],
      steps: [
        { step: "Mürbeteig kneten und kalt stellen.", section: "Teig" },
        { step: "Quark mit Eiern glatt rühren.", section: "Füllung" },
      ],
    },
  };
  const route = `/edit/${ID}`;
  const menu = '[data-section-name="Füllung"] .section-menu-toggle';
  return [
    {
      name: "edit-abschnitte-ohne",
      description:
        "Editor (U.19): Rezept ohne Abschnitte, schlichte Listen, „In Abschnitte aufteilen …“",
      route,
      seed: { user, serverRecipes: [ohne] },
      waitForText: "Zutaten",
      clicks: [{ scrollTo: ".section-steps .section-col-title" }],
    },
    {
      name: "edit-abschnitte-aufteilen",
      description: "Editor (U.19): Sheet „In Abschnitte aufteilen“",
      route,
      seed: { user, serverRecipes: [ohne] },
      waitForText: "Zutaten",
      clicks: [{ scrollTo: ".section-split" }, ".section-split"],
    },
    {
      name: "edit-abschnitte-menue",
      description:
        "Editor (U.19): zwei Abschnitte, Abschnittsmenü offen (Umbenennen, Nach oben/unten, Löschen)",
      route,
      seed: { user, serverRecipes: [mit] },
      waitForText: "Füllung",
      clicks: [{ scrollTo: '[data-section-name="Füllung"]' }, menu],
    },
    {
      name: "edit-abschnitte-loeschen",
      description:
        "Editor (U.19): Abschnitt löschen, Wahl Inhalt übernehmen oder mitlöschen",
      route,
      seed: { user, serverRecipes: [mit] },
      waitForText: "Füllung",
      clicks: [
        { scrollTo: '[data-section-name="Füllung"]' },
        menu,
        "[role=menuitem]:has-text('Löschen')",
      ],
    },
  ];
}

function editRowScenarios(): Scenario[] {
  const ZEILEN_ID = "c5e1d7a2-94b3-4f08-a6e2-1b7d3c9f0e47";
  const ragu = {
    id: ZEILEN_ID,
    recipe_name: "Ragù alla Bolognese",
    data: {
      yields: [{ unit: "Portionen", value: 4 }],
      ingredients: [
        {
          name: "Rinderhackfleisch",
          amounts: [{ amount: 400, unit: "g" }],
          section: "",
        },
        {
          name: "Zwiebel",
          amounts: [{ amount: 1, unit: "Stück" }],
          processing: ["fein gewürfelt"],
          section: "",
        },
        {
          name: "Rotwein, trocken",
          amounts: [{ amount: 150, unit: "ml" }],
          notes: ["oder Brühe"],
          section: "",
        },
        { name: "Salz", amounts: [{ amount: null, unit: "" }], section: "" },
        {
          name: "Tomaten, passiert",
          amounts: [{ amount: 1.5, unit: "Dosen" }],
          section: "",
        },
      ],
      steps: [
        {
          step: "Zwiebel, Karotte und Sellerie fein würfeln und in Olivenöl glasig dünsten.",
          section: "",
        },
        {
          step: "Hackfleisch zugeben und krümelig braten.",
          notes: ["Bei uns 10 min länger"],
          section: "",
        },
        { step: "Mit Rotwein ablöschen und einkochen lassen.", section: "" },
      ],
    },
  };
  const einzeln = {
    id: ZEILEN_ID,
    recipe_name: "Ragù alla Bolognese",
    data: {
      ingredients: [
        {
          name: "Rinderhackfleisch",
          amounts: [{ amount: 400, unit: "g" }],
          section: "",
        },
      ],
      steps: [],
    },
  };
  const base = {
    route: `/edit/${ZEILEN_ID}`,
    seed: { user, serverRecipes: [ragu] },
    waitForText: "Zutaten",
  };
  const menu =
    ".ingredient-list > .ingredient-row:nth-child(3) .row-menu-toggle";
  return [
    {
      ...base,
      name: "edit-zeilen-zutaten",
      description:
        "Editor (U.6): Zutatzeilen Menge | Einheit | Name | ⋯, Verarbeitung und Notiz als Zusatzzeile",
      clicks: [{ scrollTo: ".section-ingredients .section-col-title" }],
    },
    {
      ...base,
      name: "edit-zeilen-menue",
      description:
        "Editor (U.6): ⋯-Menü einer Zutat mit Notiz, Verarbeitung, Verschieben, Löschen",
      clicks: [{ scrollTo: ".section-ingredients .section-col-title" }, menu],
    },
    {
      ...base,
      name: "edit-zeilen-geloescht",
      description: "Editor (U.6): Zutat gelöscht, Toast mit „Rückgängig“",
      clicks: [
        { scrollTo: ".section-ingredients .section-col-title" },
        menu,
        "[role=menuitem]:has-text('Löschen')",
      ],
    },
    {
      ...base,
      name: "edit-zeilen-schritte",
      description:
        "Editor (U.6): Schritte mit Nummer, mitwachsendem Text und Notiz",
      clicks: [{ scrollTo: ".section-steps .row-add" }],
    },
    {
      ...base,
      seed: { user, serverRecipes: [einzeln] },
      name: "edit-zeilen-leer-hinweis",
      description:
        "Editor (U.6): letzte Zutat gelöscht, Speichern → Hinweis statt Speichern",
      clicks: [
        { scrollTo: ".section-ingredients .row-add" },
        ".ingredient-row .row-menu-toggle",
        "[role=menuitem]:has-text('Löschen')",
        ".edit-save",
      ],
    },
  ];
}
