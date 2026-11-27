/** Rezeptansicht (U.4, U.11, U.15, U.21). */

import type { DeviceName, Scenario, Theme } from "../types.ts";
import { SERVER_ID, apfelkuchen, user } from "./common.ts";

const LASAGNE_ID = "3f9a6c2e-81d4-4b7a-9e05-7c1d2b8a4f36";
const LINSEN_ID = "a47e2b19-5c83-4d6f-8b20-e93f1c7d5a68";
const KEKSE_ID = "5c1e9d47-2a63-4f8b-b071-d84e3a6f2c19";
const UNKNOWN_ID = "00000000-dead-4bee-8f00-000000000404";

// U.4: Rezeptinhalt (Notizen, HACCP, Infozeile, ohne Bild, nicht gefunden)
const lasagne = {
  id: LASAGNE_ID,
  recipe_name: "Lasagne",
  tags: ["Pasta"],
  data: {
    subtitle: "klassisch mit Ragù und Béchamel",
    author: "Oma",
    prep_time: 45,
    total_time: 210,
    difficulty: "medium",
    notes:
      "Ragù am Vortag kochen, dann schmeckt es besser.\nLasagne vor dem Anschneiden 10 Minuten ruhen lassen.",
    yields: [{ unit: "Portionen", value: 6 }],
    sections: [{ section: "Ragù" }, { section: "Béchamel" }],
    ingredients: [
      {
        name: "Zwiebel",
        amounts: [{ amount: 1, unit: "" }],
        section: "Ragù",
        processing: ["fein gewürfelt"],
      },
      {
        name: "Hackfleisch",
        amounts: [{ amount: 600, unit: "g" }],
        section: "Ragù",
        notes: ["halb Rind, halb Schwein"],
      },
      {
        name: "Milch",
        amounts: [{ amount: 900, unit: "ml" }],
        section: "Béchamel",
      },
      {
        name: "Muskatnuss",
        amounts: [{ amount: null, unit: "" }],
        section: "Béchamel",
        processing: ["frisch gerieben"],
      },
    ],
    steps: [
      {
        step: "Zwiebel glasig dünsten, Hackfleisch zugeben und krümelig braten.",
        section: "Ragù",
        haccp: {
          critical_control_point: "Kerntemperatur mindestens 75 °C",
        },
      },
      {
        step: "Mit Tomaten 2 Stunden schmoren.",
        section: "Ragù",
        notes: ["Wird es zu dick, etwas Wasser angießen."],
      },
      {
        step: "Butter schmelzen, Mehl einrühren, Milch nach und nach zugeben.",
        section: "Béchamel",
      },
    ],
  },
};

// 13.2: Schätzung zur Lasagne (Werte je Portion, Annahmen je Zutat)
function lasagneNutrition(stale: boolean) {
  const item = (
    ingredient: string,
    grams: number,
    kcal: number,
    protein_g: number,
    fat_g: number,
    carbs_g: number,
  ) => ({ ingredient, grams, kcal, protein_g, fat_g, carbs_g });
  const items = [
    item("Zwiebel", 80, 32, 1, 0, 6),
    item("Hackfleisch", 600, 1500, 108, 120, 0),
    item("Milch", 928, 576, 31, 32, 43),
    item("Muskatnuss", 1, 5, 0, 0.4, 0.5),
  ];
  // Wie das Backend: Summe der Annahmen geteilt durch die Portionen (≈ 350 kcal)
  const per = (key: "kcal" | "protein_g" | "fat_g" | "carbs_g") =>
    items.reduce((sum, i) => sum + i[key], 0) / 6;
  return {
    per_portion: {
      kcal: per("kcal"),
      protein_g: per("protein_g"),
      fat_g: per("fat_g"),
      carbs_g: per("carbs_g"),
    },
    portions: 6,
    unit: "Portionen",
    items,
    basis: "shots",
    model: "gpt-6-luna",
    estimated_at: "2026-11-24T12:00:00+00:00",
    stale,
  };
}
const linsen = {
  id: LINSEN_ID,
  recipe_name: "Linsensuppe",
  tags: ["Suppe"],
  data: {
    total_time: 40,
    yields: [{ unit: "Portionen", value: 4 }],
    ingredients: [
      { name: "Linsen", amounts: [{ amount: 250, unit: "g" }], section: "" },
      { name: "Möhren", amounts: [{ amount: 2, unit: "" }], section: "" },
    ],
    steps: [
      { step: "Gemüse würfeln und anschwitzen.", section: "" },
      { step: "Linsen zugeben und 30 Minuten köcheln.", section: "" },
    ],
  },
};

// U.21: nur Backzeit, keine Gesamtzeit
const kekse = {
  id: KEKSE_ID,
  recipe_name: "Haferkekse",
  tags: ["Gebäck"],
  data: {
    bake_time: 45,
    difficulty: "easy",
    yields: [{ unit: "Stück", value: 12 }],
    ingredients: [
      {
        name: "Haferflocken",
        amounts: [{ amount: 200, unit: "g" }],
        section: "",
      },
      { name: "Butter", amounts: [{ amount: 100, unit: "g" }], section: "" },
    ],
    steps: [
      { step: "Alles verkneten und Kekse formen.", section: "" },
      { step: "Bei 180 °C backen.", section: "" },
    ],
  },
};

// U.26: Mengen als Bruch; 3 Portionen, damit Drittel beim Umrechnen entstehen
const PFANNKUCHEN_ID = "7b2d4e81-9c36-4a5f-8e17-2f6a0c9d3b54";
const pfannkuchen = {
  id: PFANNKUCHEN_ID,
  recipe_name: "Pfannkuchen",
  tags: ["Süß"],
  data: {
    total_time: 30,
    yields: [{ unit: "Portionen", value: 3 }],
    ingredients: [
      { name: "Mehl", amounts: [{ amount: 200, unit: "g" }], section: "" },
      { name: "Milch", amounts: [{ amount: 0.5, unit: "l" }], section: "" },
      { name: "Eier", amounts: [{ amount: 2, unit: "" }], section: "" },
      { name: "Zucker", amounts: [{ amount: 1, unit: "EL" }], section: "" },
      { name: "Salz", amounts: [{ amount: 0.25, unit: "TL" }], section: "" },
      {
        name: "Backpulver",
        amounts: [{ amount: 0.3, unit: "TL" }],
        section: "",
      },
      { name: "Butter", amounts: [{ amount: 1.5, unit: "EL" }], section: "" },
    ],
    steps: [
      { step: "Alles zu einem glatten Teig verrühren.", section: "" },
      { step: "In Butter portionsweise ausbacken.", section: "" },
    ],
  },
};
const brueche = {
  route: `/recipe/${PFANNKUCHEN_ID}`,
  seed: { user, serverRecipes: [pfannkuchen] },
  themes: ["hell"] as Theme[],
  waitForText: "Alles zu einem glatten Teig",
};

// U.22: Bild nur verlinkt (fremde Seite, im Shot nicht erreichbar)
const verlinkt = {
  ...apfelkuchen,
  data: {
    ...apfelkuchen.data,
    imageurl: "https://bilder.example/apfelkuchen.jpg",
  },
};

export const scenarios: Scenario[] = [
  // U.23: geteiltes Rezept ohne Anmeldung, Knopf „PDF“ in der Kopfzeile
  {
    name: "geteilt-pdf",
    description:
      "Geteiltes Rezept ohne Anmeldung (U.23): Knopf „PDF“ in der Kopfzeile",
    route: "/s/shots-token",
    seed: { user: null },
    responses: {
      "GET /shared/:token": {
        status: 200,
        body: {
          recipe_name: linsen.recipe_name,
          data: linsen.data,
          tags: linsen.tags,
          shared_by: "Anna",
          shared_at: "2026-11-20T10:00:00Z",
          first_image_id: null,
        },
      },
    },
    waitForText: "Linsen zugeben",
  },
  // U.11: Rückfrage, Zutaten-Sheet und Teilen auf AppSheet
  {
    name: "rezept-loeschen-rueckfrage",
    description:
      "Rezeptansicht als editor (U.11): ⋮ → Löschen öffnet die Rückfrage „Löschen“/„Behalten“",
    route: `/recipe/${SERVER_ID}`,
    seed: { user, serverRecipes: [apfelkuchen] },
    waitForText: "Äpfel schälen.",
    clicks: [
      "button[title='Menü']",
      "[role=menu] [role=menuitem]:has-text('Löschen')",
    ],
  },
  {
    name: "rezept-zutaten-sheet",
    description:
      "Rezeptansicht am iPhone (U.11): Zutaten-Sheet mit abgedunkeltem Hintergrund und Abschnitts-Chips",
    route: `/recipe/${SERVER_ID}`,
    seed: {
      user,
      serverRecipes: [
        {
          ...apfelkuchen,
          data: {
            subtitle: "vom Server",
            sections: [{ section: "Teig" }, { section: "Belag" }],
            ingredients: [
              {
                name: "Mehl",
                amounts: [{ amount: 250, unit: "g" }],
                section: "Teig",
              },
              {
                name: "Butter",
                amounts: [{ amount: 125, unit: "g" }],
                section: "Teig",
              },
              {
                name: "Äpfel",
                amounts: [{ amount: 1, unit: "kg" }],
                section: "Belag",
              },
              {
                name: "Zimt",
                amounts: [{ amount: 1, unit: "TL" }],
                section: "Belag",
              },
            ],
            steps: [
              { step: "Teig kneten.", section: "Teig" },
              { step: "Äpfel schälen.", section: "Belag" },
            ],
          },
        },
      ],
    },
    waitForText: "Äpfel schälen.",
    clicks: [".bottom-bar-collapsed", "[role=dialog] .filter-option >> nth=1"],
  },
  {
    name: "rezept-teilen-sheet",
    description:
      "Rezeptansicht als editor (U.11): ⋮ → Teilen öffnet das Teilen-Sheet mit einem Link",
    route: `/recipe/${SERVER_ID}`,
    seed: { user, serverRecipes: [apfelkuchen] },
    responses: {
      "GET /shares/config": { status: 200, body: { max_share_days: 30 } },
      "GET /recipes/:id/shares": {
        status: 200,
        body: [
          {
            id: "s1",
            token: "a1b2c3d4e5f6",
            recipe_id: SERVER_ID,
            created_at: "2026-11-20T09:15:00Z",
            expires_at: "2026-11-27T09:15:00Z",
          },
        ],
      },
    },
    waitForText: "Äpfel schälen.",
    clicks: [
      "button[title='Menü']",
      "[role=menu] [role=menuitem]:has-text('Teilen')",
    ],
  },
  // U.14: Teilen nach „Erstellen“ (R-12)
  {
    name: "rezept-teilen-erstellt",
    description:
      "Teilen-Sheet (U.14, R-12): nach „Erstellen“ neuer Link oben, Teilen/Kopieren/Widerrufen mit 44 pt",
    route: `/recipe/${SERVER_ID}`,
    seed: { user, serverRecipes: [apfelkuchen] },
    responses: {
      "GET /shares/config": { status: 200, body: { max_share_days: 30 } },
      "GET /recipes/:id/shares": { status: 200, body: [] },
      "POST /recipes/:id/share": {
        status: 201,
        body: {
          id: "s2",
          token: "f6e5d4c3b2a1",
          recipe_id: SERVER_ID,
          created_by: user.sub,
          created_at: "2026-11-23T18:00:00Z",
          expires_at: "2026-11-30T18:00:00Z",
          is_active: true,
        },
      },
    },
    waitForText: "Äpfel schälen.",
    clicks: [
      "button[title='Menü']",
      "[role=menu] [role=menuitem]:has-text('Teilen')",
      "[role=dialog] button:has-text('Erstellen')",
    ],
  },
  // W.80: Toast über der Zutatenleiste (unter 768 px), sonst unten rechts
  {
    name: "rezept-toast",
    description:
      "Rezeptansicht (W.80): Toast über der festen Zutatenleiste, unter 768 px mittig; Desktop unten rechts",
    route: `/recipe/${SERVER_ID}`,
    seed: { user, serverRecipes: [apfelkuchen] },
    responses: {
      "POST /ai/recipes/:id/nutrition": { status: 503, delayMs: 120000 },
    },
    devices: ["iphone", "iphone-se", "desktop"],
    waitForText: "Äpfel schälen.",
    clicks: [
      "button[title='Menü']",
      "[role=menu] [role=menuitem]:has-text('Nährwerte schätzen')",
      { scrollTo: ".toast" },
    ],
  },
  // U.15: ⋮-Menü
  {
    name: "rezept-menue-readonly",
    description:
      "Rezeptansicht als readonly (U.15): ⋮-Menü mit „Bildschirm anlassen“, ohne Bearbeiten",
    route: `/recipe/${SERVER_ID}`,
    seed: {
      user: { ...user, role: "readonly" },
      serverRecipes: [apfelkuchen],
    },
    waitForText: "Äpfel schälen.",
    clicks: ["button[title='Menü']"],
  },
  {
    name: "rezept-menue-editor",
    description:
      "Rezeptansicht als editor (U.15): ⋮-Menü mit Bearbeiten-Einträgen und „Als Datei exportieren“",
    route: `/recipe/${SERVER_ID}`,
    seed: { user, serverRecipes: [apfelkuchen] },
    waitForText: "Äpfel schälen.",
    clicks: ["button[title='Menü']"],
  },
  // U.4: Rezeptinhalt
  {
    name: "rezept-notizen-haccp",
    description:
      "Rezeptansicht (U.4): Schritt-Notiz, HACCP-Hinweis am Schritt, Infozeile, Notizblock zu",
    route: `/recipe/${LASAGNE_ID}`,
    seed: { user, serverRecipes: [lasagne] },
    waitForText: "Kerntemperatur mindestens 75 °C",
    fullPage: true,
  },
  {
    name: "rezept-notizen-auf",
    description:
      "Rezeptansicht (U.4): Infozeile und aufgeklappte Rezept-Notizen vor „Zubereitung“",
    route: `/recipe/${LASAGNE_ID}`,
    seed: { user, serverRecipes: [lasagne] },
    waitForText: "Ragù am Vortag kochen",
    clicks: ["details.recipe-notes summary"],
  },
  {
    name: "rezept-zutaten-verarbeitung",
    description:
      "Zutaten-Sheet „Nur aktuell“ (U.4): Verarbeitung hinter dem Namen, Zutat-Notiz darunter",
    route: `/recipe/${LASAGNE_ID}`,
    seed: { user, serverRecipes: [lasagne] },
    waitForText: "Kerntemperatur mindestens 75 °C",
    clicks: [".step-btn >> nth=0", ".bottom-bar-collapsed"],
  },
  // U.21: Infozeile und Fußzeile statt Info-Sheet
  {
    name: "rezept-nur-backzeit",
    description:
      "Rezept nur mit Backzeit (U.21): Infozeile „Backen 45 Min.“, Stück, Schwierigkeit; kein ⓘ",
    route: `/recipe/${KEKSE_ID}`,
    seed: { user, serverRecipes: [kekse] },
    waitForText: "Bei 180 °C backen",
  },
  {
    name: "rezept-gesamt-und-backzeit",
    description:
      "Rezept mit Gesamt- und Backzeit (W.64): Infozeile „1 Std. 40 Min. · Backen 45 Min.“, Stück, Schwierigkeit",
    route: `/recipe/${KEKSE_ID}`,
    seed: {
      user,
      serverRecipes: [{ ...kekse, data: { ...kekse.data, total_time: 100 } }],
    },
    devices: ["iphone-se", "desktop"],
    waitForText: "Bei 180 °C backen",
  },
  {
    name: "rezept-alle-zeiten",
    description:
      "Rezept mit allen vier Zeiten, Portionen und Schwierigkeit bei 375 px (W.64): Umbruch der Infozeile",
    route: `/recipe/${KEKSE_ID}`,
    seed: {
      user,
      serverRecipes: [
        {
          ...kekse,
          data: {
            ...kekse.data,
            prep_time: 20,
            cook_time: 15,
            total_time: 100,
            difficulty: "medium",
          },
        },
      ],
    },
    devices: ["iphone-se"],
    waitForText: "Bei 180 °C backen",
  },
  {
    name: "rezept-fusszeile",
    description:
      "Rezept mit Gesamtzeit (U.21), ans Ende gescrollt: Quelle und Autor als Fußzeile unter der Zubereitung, frei über der Zutatenleiste (Infozeile mit Gesamtzeit: `rezept-notizen-auf`)",
    route: `/recipe/${LASAGNE_ID}`,
    seed: {
      user,
      serverRecipes: [
        {
          ...lasagne,
          data: {
            ...lasagne.data,
            author: "Oma Erna",
            source_url: "https://www.chefkoch.de/rezepte/lasagne",
            // länger als der Viewport, damit `scrollTo` wirklich scrollt
            sections: [...lasagne.data.sections, { section: "Schichten" }],
            steps: [
              ...lasagne.data.steps,
              {
                step: "Ragù, Platten und Béchamel abwechselnd schichten.",
                section: "Schichten",
              },
              {
                step: "Mit Parmesan bestreuen und 45 Minuten bei 180 °C backen.",
                section: "Schichten",
              },
            ],
          },
        },
      ],
    },
    waitForText: "Kerntemperatur mindestens 75 °C",
    // Vollseite ginge nicht: Die feste Zutatenleiste bliebe an der
    // Viewport-Kante und deckte das Rezeptende ab.
    clicks: [{ scrollTo: ".recipe-source" }],
  },
  // U.22: Hinweis „Bild nur verlinkt“ für Bearbeiter
  {
    name: "rezept-bild-verlinkt",
    description:
      "Rezept mit nur verlinktem Bild als editor (U.22): Hinweis „Bild nur verlinkt“ mit „Bild übernehmen“ unter der Zubereitung",
    route: `/recipe/${SERVER_ID}`,
    seed: { user, serverRecipes: [verlinkt] },
    waitForText: "Bild nur verlinkt",
    clicks: [{ scrollTo: ".linked-image-hint" }],
  },
  {
    name: "rezept-bild-verlinkt-fehler",
    description:
      "„Bild übernehmen“ scheitert (502, U.22): Meldung mit Grund vom Server, Hinweis bleibt",
    route: `/recipe/${SERVER_ID}`,
    seed: { user, serverRecipes: [verlinkt] },
    responses: {
      "POST /recipes/:id/image-from-url": {
        status: 502,
        body: { detail: "Bild nicht erreichbar (HTTP 404)" },
      },
    },
    waitForText: "Bild nur verlinkt",
    clicks: [{ scrollTo: ".linked-image-hint" }, ".linked-image-hint button"],
  },
  {
    name: "rezept-bild-verlinkt-leser",
    description:
      "Dasselbe Rezept als readonly (U.22): kein Hinweis, Leseansicht bleibt ruhig",
    route: `/recipe/${SERVER_ID}`,
    seed: { user: { ...user, role: "readonly" }, serverRecipes: [verlinkt] },
    waitForText: "Äpfel schälen.",
  },
  // U.26: Brüche in der Zutatenliste
  {
    ...brueche,
    name: "rezept-brueche",
    description:
      "Zutaten-Sheet (U.26), 3 Portionen wie gespeichert: ½ l, ¼ TL, 1½ EL als Bruch, 0,3 TL bleibt dezimal",
    clicks: [".bottom-bar-collapsed"],
  },
  {
    ...brueche,
    name: "rezept-brueche-umgerechnet",
    description:
      "Zutaten-Sheet (U.26), auf 4 Portionen umgerechnet: ⅔ l, 2⅔ Eier, 1⅓ EL, ⅓ TL, 2 EL; 270 g und 0,4 TL dezimal",
    clicks: [
      ".bottom-bar-collapsed",
      "[role=dialog] [aria-label='Portion mehr']",
    ],
  },
  // W.94: Bildfläche im Kopf fest 4:3, Foto mittig beschnitten
  ...(["quer", "hoch"] as const).map((format) => ({
    name: `rezept-kopf-${format}`,
    description: `Rezeptkopf mit ${
      format === "quer" ? "Quer" : "Hoch"
    }formatfoto (W.94): Fläche 4:3 (höchstens 60vh), Foto mittig beschnitten, Titel über dem unteren Rand`,
    route: `/recipe/${LASAGNE_ID}`,
    seed: {
      user,
      serverRecipes: [
        {
          ...lasagne,
          first_image_id: format === "hoch" ? "hoch-lasagne" : "quer-lasagne",
        },
      ],
    },
    devices: ["iphone", "desktop"] as DeviceName[],
    waitForText: "Kerntemperatur mindestens 75 °C",
    clicks: [{ waitFor: ".recipe-image-frame.loaded" }],
  })),
  {
    name: "rezept-ohne-bild",
    description:
      "Rezept ohne Bild (U.4, R-14/U.17): kompakter Titelblock ohne Bildfläche",
    route: `/recipe/${LINSEN_ID}`,
    seed: { user, serverRecipes: [linsen] },
    waitForText: "Linsen zugeben",
  },
  {
    name: "rezept-nicht-gefunden",
    description:
      "Unbekannte Rezept-ID, Liste von der API (U.4, R-09): „Rezept nicht gefunden“",
    route: `/recipe/${UNKNOWN_ID}`,
    seed: { user, serverRecipes: [linsen] },
    waitForText: "Rezept nicht gefunden",
  },
  {
    name: "rezept-nicht-verfuegbar",
    description:
      "Unbekannte Rezept-ID, Liste nicht ladbar (503, kein Cache; U.4, R-09): „Rezept nicht verfügbar“",
    route: `/recipe/${UNKNOWN_ID}`,
    seed: { user, serverRecipes: [linsen] },
    responses: { "GET /recipes": { status: 503 } },
    waitForText: "Rezept nicht verfügbar",
  },
  // 13.2: Nährwerte unter der Infozeile, zugeklappt, aufgeklappt, veraltet
  ...(["", "offen", "veraltet"] as const).map((variant) => ({
    name: `rezept-naehrwerte${variant ? `-${variant}` : ""}`,
    description: `Rezeptansicht mit Nährwerten (13.2)${
      variant === "offen"
        ? ": aufgeklappt mit Annahmen je Zutat"
        : variant === "veraltet"
          ? ": veraltet mit „Neu schätzen“"
          : ""
    }`,
    route: `/recipe/${LASAGNE_ID}`,
    seed: {
      user,
      serverRecipes: [
        {
          ...lasagne,
          data: {
            ...lasagne.data,
            nutrition: lasagneNutrition(variant === "veraltet"),
          },
        },
      ],
    },
    devices: ["iphone-se", "desktop"] as DeviceName[],
    waitForText: "je Portion (geschätzt)",
    clicks: variant === "offen" ? [".recipe-nutrition summary"] : [],
  })),
];
