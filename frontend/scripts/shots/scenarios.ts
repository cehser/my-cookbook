/**
 * Szenarien des Screenshot-Harness. Neue Szenarien hier eintragen; Aufruf
 * per `npm run shots -- <name|all> [ausgabeordner]`.
 *
 * Die drei Beispiele stellen die Bilder aus W.38 nach
 * (`docs/plans/w38-datenverlust/`).
 */

import type { Recipe } from "../../src/types/recipe.ts";
import type { Scenario, Step } from "./types.ts";

const LOCAL_ID = "5d2c8f1e-7a43-4b0e-9c61-2f7e3a9b1c04";
const SERVER_ID = "8b1e4c7a-2d39-4f56-a0e8-6c3b9d2f7e15";

const marmorkuchen: Recipe = {
  recipe_uuid: LOCAL_ID,
  recipe_name: "Marmorkuchen",
  subtitle: "offline angelegt",
  tags: ["Kuchen"],
  yields: [{ unit: "Stück", value: 12 }],
  ingredients: [
    { name: "Mehl", amounts: [{ amount: 300, unit: "g" }], section: "" },
    { name: "Zucker", amounts: [{ amount: 200, unit: "g" }], section: "" },
    { name: "Eier", amounts: [{ amount: 4, unit: "" }], section: "" },
    { name: "Kakao", amounts: [{ amount: 2, unit: "EL" }], section: "" },
  ],
  steps: [
    { step: "Alles verrühren.", section: "" },
    { step: "30 Minuten bei 180 °C backen.", section: "" },
  ],
  sections: [{ section: "" }],
  lastUpdated: "2026-11-18T10:00:00Z",
};

const apfelkuchen = {
  id: SERVER_ID,
  recipe_name: "Apfelkuchen",
  tags: ["Kuchen"],
  data: {
    subtitle: "vom Server",
    ingredients: [
      { name: "Äpfel", amounts: [{ amount: 1, unit: "kg" }], section: "" },
    ],
    steps: [{ step: "Äpfel schälen.", section: "" }],
  },
};

const user = {
  sub: "c0ffee00-0000-4000-8000-000000000001",
  name: "Test",
  role: "editor",
};

const profileUser = {
  ...user,
  name: "Lena Neumann",
  email: "lena@example.org",
};

function adminUser(name: string, role: string) {
  return {
    oidc_sub: crypto.randomUUID(),
    display_name: name,
    email: null,
    given_name: null,
    family_name: null,
    role,
    created_at: "2026-11-01T10:00:00Z",
    last_login: null,
  };
}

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

// KI-Import (U.7): FAB → „KI-Import“, drei erzeugte Seiten, Erkennen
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

// U.9: Verwaltung als Admin; alle Abschnitte laden ihre Daten
const adminSelf = { ...profileUser, role: "admin" };

const adminResponses = {
  "GET /admin/users": {
    status: 200,
    body: [
      {
        ...adminUser("Lena Neumann", "admin"),
        oidc_sub: adminSelf.sub,
        email: "lena@example.org",
        last_login: "2026-11-23T08:00:00Z",
      },
      {
        ...adminUser("Max Neumann", "pending"),
        email: "max@example.org",
        created_at: "2026-11-21T18:30:00Z",
      },
      { ...adminUser("Tom", "editor"), email: "tom@example.org" },
      { ...adminUser("Oma", "readonly"), email: "oma@example.org" },
    ],
  },
  "GET /admin/settings": {
    status: 200,
    body: {
      max_share_days: 30,
      ai_model_text: "gpt-6-luna",
      ai_model_image: "gpt-6-luna",
      openai_key_configured: true,
    },
  },
  "GET /admin/shares": {
    status: 200,
    body: [
      {
        id: "s1",
        recipe_id: SERVER_ID,
        recipe_name: "Apfelkuchen",
        token: "a1b2c3d4e5f6",
        created_by: user.sub,
        created_by_name: "Lena Neumann",
        created_at: "2026-11-20T09:15:00Z",
        expires_at: "2027-12-12T09:15:00Z",
        is_active: true,
      },
      {
        id: "s2",
        recipe_id: SERVER_ID,
        recipe_name: "Zwetschgendatschi",
        token: "f6e5d4c3b2a1",
        created_by: user.sub,
        created_by_name: "Tom",
        created_at: "2026-09-01T09:15:00Z",
        expires_at: "2026-10-01T09:15:00Z",
        is_active: true,
      },
      {
        id: "s3",
        recipe_id: SERVER_ID,
        recipe_name: "Linsensuppe",
        token: "0a1b2c3d4e5f",
        created_by: user.sub,
        created_by_name: "Tom",
        created_at: "2026-10-01T09:15:00Z",
        expires_at: null,
        is_active: false,
      },
    ],
  },
  "GET /admin/external-images": { status: 200, body: { count: 3 } },
  "POST /admin/ai/test": {
    status: 200,
    body: {
      ok: true,
      models: [
        { purpose: "Text/URL", model: "gpt-6-luna", available: true },
        { purpose: "Foto", model: "gpt-6-luna", available: true },
      ],
    },
  },
};

// U.4: Rezeptinhalt (Notizen, HACCP, Infozeile, ohne Bild, nicht gefunden)
const LASAGNE_ID = "3f9a6c2e-81d4-4b7a-9e05-7c1d2b8a4f36";
const LINSEN_ID = "a47e2b19-5c83-4d6f-8b20-e93f1c7d5a68";
const UNKNOWN_ID = "00000000-dead-4bee-8f00-000000000404";

const lasagne = {
  id: LASAGNE_ID,
  recipe_name: "Lasagne",
  tags: ["Pasta"],
  data: {
    subtitle: "klassisch mit Ragù und Béchamel",
    author: "Oma",
    prep_time: "45 Minuten",
    total_time: "3 Stunden 30 Minuten",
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

const linsen = {
  id: LINSEN_ID,
  recipe_name: "Linsensuppe",
  tags: ["Suppe"],
  data: {
    total_time: "40 Min.",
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

export const scenarios: Scenario[] = [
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
    name: "rezept-nur-auf-geraet",
    description:
      "Vorgemerktes Rezept, Übertragung scheitert (POST 503): Kennzeichnung „Nur auf diesem Gerät“",
    route: `/recipe/${LOCAL_ID}`,
    seed: { user, pending: [{ recipe: marmorkuchen }] },
    responses: { "POST /recipes": { status: 503 } },
    waitForText: "Nur auf diesem Gerät",
  },
  {
    name: "rezept-abgelehnt",
    description:
      "Vorgemerktes Rezept, vom Server abgelehnt (403): Kennzeichnung „Vom Server abgelehnt“",
    route: `/recipe/${LOCAL_ID}`,
    seed: { user, pending: [{ recipe: marmorkuchen, rejected: 403 }] },
    responses: { "POST /recipes": { status: 403 } },
    waitForText: "Vom Server abgelehnt",
  },
  // U.11: Rückfrage, Zutaten-Sheet und Teilen auf AppSheet (vor den übrigen,
  // damit parallele Ergänzungen am Ende nicht kollidieren)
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
  {
    name: "edit-nicht-ladbar",
    description:
      "Editor eines Server-Rezepts, Detail-GET 503 ohne Cache: Meldung, Speichern ausgegraut",
    route: `/edit/${SERVER_ID}`,
    seed: { user, serverRecipes: [apfelkuchen] },
    responses: { "GET /recipes/:id": { status: 503 } },
    waitForText: "Rezept konnte nicht geladen werden",
  },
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
  {
    name: "profil-editor",
    description:
      "Profil als editor (U.8): Name, E-Mail, Rolle „Bearbeiten“, Darstellung „nur dieses Gerät“",
    route: "/settings",
    seed: { user: profileUser },
    themes: ["hell"],
    waitForText: "lena@example.org",
  },
  {
    name: "profil-admin",
    description:
      "Profil als admin (U.8): Zeile „Verwaltung“ mit Untertitel, Zähler 2 an Zeile und Profil-Tab",
    route: "/settings",
    seed: { user: { ...profileUser, role: "admin" } },
    responses: {
      "GET /admin/users": {
        status: 200,
        body: [
          adminUser("Lena Neumann", "admin"),
          adminUser("Max Neumann", "pending"),
          adminUser("Oma", "pending"),
          adminUser("Tom", "editor"),
        ],
      },
    },
    themes: ["hell"],
    waitForText: "Nutzer, KI, Freigaben, Wartung",
  },
  {
    name: "profil-pending",
    description:
      "Profil als pending (U.8): Rolle „Wartet auf Freigabe“, keine Verwaltung",
    route: "/settings",
    seed: { user: { ...profileUser, role: "pending" } },
    themes: ["hell"],
    waitForText: "Wartet auf Freigabe",
  },
  // U.7: KI-Import als AppSheet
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
    name: "ki-import-ergebnis",
    description:
      "KI-Import (U.7): Rezept erkannt, „Rezept importieren“ und „Verwerfen“",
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
      { scrollTo: "[role=dialog] .recipe-preview" },
    ],
  },
  // U.4: Rezeptinhalt
  {
    name: "verwaltung-nutzer",
    description:
      "Verwaltung als admin (U.9): Kopfzeile, Sprungleiste, ein Wartender mit „Freischalten als …“, Mitglieder",
    route: "/administration#nutzer",
    seed: { user: adminSelf },
    responses: adminResponses,
    waitForText: "Max Neumann",
  },
  {
    name: "verwaltung-freigaben",
    description:
      "Verwaltung › Freigaben (U.9): Max. Laufzeit, Karte mit „Link kopieren“/„Widerrufen“, inaktive eingeklappt",
    route: "/administration#freigaben",
    seed: { user: adminSelf },
    responses: adminResponses,
    waitForText: "Link kopieren",
  },
  {
    name: "verwaltung-ki",
    description:
      "Verwaltung › KI-Import (U.9) nach „Speichern und prüfen“: Ergebnis je Modell; darunter Wartung mit Anzahl",
    route: "/administration#ki-import",
    seed: { user: adminSelf },
    responses: adminResponses,
    waitForText: "OpenAI-Schlüssel",
    clicks: ["button:has-text('Speichern und prüfen')"],
  },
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
  {
    name: "rezept-info-zeiten",
    description:
      "Info-Sheet (U.4): Autor und Einzelzeiten, ohne angehängtes „Min“",
    route: `/recipe/${LASAGNE_ID}`,
    seed: { user, serverRecipes: [lasagne] },
    waitForText: "Kerntemperatur mindestens 75 °C",
    clicks: ["button[aria-label='Informationen']"],
  },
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
  // U.6: Editor-Zeilen (Zutaten, ⋯-Menü, Löschen, Schritte, leeres Rezept)
  ...editRowScenarios(),
];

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
