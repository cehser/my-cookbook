/**
 * Szenarien des Screenshot-Harness. Neue Szenarien hier eintragen; Aufruf
 * per `npm run shots -- <name|all> [ausgabeordner]`.
 *
 * Die drei Beispiele stellen die Bilder aus W.38 nach
 * (`docs/plans/w38-datenverlust/`).
 */

import type { Recipe } from "../../src/types/recipe.ts";
import type { Scenario } from "./types.ts";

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
const lasagne = {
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
    ingredients: lasagne.data.ingredients,
    steps: lasagne.data.steps,
    sections: [{ section: "" }],
    lastUpdated: "2026-11-17T13:20:00Z",
  },
});

const editorSeed = {
  user,
  serverRecipes: [
    lasagne,
    {
      ...apfelkuchen,
      id: "3f9a2c71-5b8e-4d02-b6a4-9e1c7d3f2a58",
      tags: ["Kuchen", "Weihnachten", "Weihnachtsplätzchen"],
    },
  ],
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
];
