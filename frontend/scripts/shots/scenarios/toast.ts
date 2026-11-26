/** Toast-Farben je Art (W.84): Hinweis, Erfolg, Warnung, Fehler. */

import type { DeviceName, Scenario } from "../types.ts";
import { SERVER_ID, apfelkuchen, user } from "./common.ts";

const devices: DeviceName[] = ["iphone", "desktop"];
const seed = {
  user: { ...user, role: "admin" },
  serverRecipes: [
    apfelkuchen,
    {
      id: "1d5b2a40-1111-4c1a-9a01-000000000084",
      recipe_name: "Bohneneintopf",
      tags: ["Suppe"],
      data: { steps: [{ step: "Kochen.", section: "" }] },
    },
  ],
};

export const scenarios: Scenario[] = [
  {
    name: "toast-hinweis",
    description:
      "Hinweis (info, Vorgabe): „Rezept gelöscht.“ mit Rückgängig, neutral statt türkis",
    route: "/",
    seed,
    devices,
    waitForText: "Bohneneintopf",
    clicks: [
      "button[aria-label='Aktionen für Bohneneintopf']",
      "[role=menu] [role=menuitem]:has-text('Löschen')",
      { scrollTo: ".toast" },
    ],
  },
  {
    name: "toast-erfolg",
    description:
      "Erfolg: Editor, Untertitel geändert, Speichern → „Gespeichert.“",
    route: `/edit/${SERVER_ID}`,
    seed,
    devices,
    waitForText: "Rezept-Inhalt",
    clicks: [
      { fill: "#v2-subtitle", text: "vom Server, mit Zimt" },
      ".edit-save",
      { scrollTo: ".toast" },
    ],
  },
  {
    name: "toast-warnung",
    description:
      "Warnung: Editor, Titel geleert, Speichern → Hinweis zum Titel",
    route: `/edit/${SERVER_ID}`,
    seed,
    devices,
    waitForText: "Rezept-Inhalt",
    clicks: [
      { fill: "#v2-name", text: "" },
      ".edit-save",
      { scrollTo: ".toast" },
    ],
  },
  {
    name: "toast-fehler",
    description:
      "Fehler: Detail nicht ladbar (Listenzeile), ⋮ → „Als Datei exportieren“ → Meldung",
    route: `/recipe/${SERVER_ID}`,
    seed,
    responses: { "GET /recipes/:id": { status: 503 } },
    devices,
    waitForText: "Apfelkuchen",
    clicks: [
      "button[title='Menü']",
      "[role=menu] [role=menuitem]:has-text('Als Datei exportieren')",
      { scrollTo: ".toast" },
    ],
  },
];
