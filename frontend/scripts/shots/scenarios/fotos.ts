/**
 * Vorgemerkte Fotos (12.8): Ein gespeichertes, noch nicht hochgeladenes
 * Titelfoto liegt in der Upload-Vormerkung `imageUploads:<sub>:<uuid>` und
 * erscheint in Karte und Rezeptkopf. Der Upload scheitert hier (503), die
 * Vormerkung bleibt. Fotos als SVG (Textdaten, base64 für den Seed).
 */

import type { Recipe } from "../../../src/types/recipe.ts";
import type { MockResponses, Scenario, ServerRecipe } from "../types.ts";
import { REVISION } from "../mockApi.ts";
import { user } from "./common.ts";

const ID = {
  apfel: "6c1f0000-0000-4000-8000-000000000b01",
  brot: "6c1f0000-0000-4000-8000-000000000b02",
  lasagne: "6c1f0000-0000-4000-8000-000000000b03",
  suppe: "6c1f0000-0000-4000-8000-000000000b04",
};

const content = (step: string) => ({
  ingredients: [
    { name: "Mehl", amounts: [{ amount: 500, unit: "g" }], section: "" },
    { name: "Salz", amounts: [{ amount: 1, unit: "TL" }], section: "" },
  ],
  steps: [{ step, section: "" }],
});

const server = (id: string, recipe_name: string, tags: string[]) =>
  ({
    id,
    recipe_name,
    tags,
    data: { subtitle: "Familienrezept", ...content("Wie immer.") },
  }) satisfies ServerRecipe;

const serverRecipes: ServerRecipe[] = [
  server(ID.apfel, "Apfelkuchen", ["Kuchen"]),
  server(ID.brot, "Dinkelbrot", ["Brot"]),
  server(ID.lasagne, "Lasagne", ["Ofen"]),
  server(ID.suppe, "Linsensuppe", ["Suppe"]),
];

/** Einfaches „Foto“: Verlauf mit Teller und Speise in den Farben `c1`/`c2`. */
function photo(c1: string, c2: string, food: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
<rect width="1200" height="900" fill="url(#g)"/>
<ellipse cx="600" cy="500" rx="390" ry="300" fill="#f4f1ea"/>
<ellipse cx="600" cy="490" rx="300" ry="220" fill="${food}"/>
<ellipse cx="540" cy="430" rx="90" ry="50" fill="#ffffff" opacity="0.25"/>
</svg>`;
  return {
    type: "image/svg+xml",
    name: "foto.svg",
    data: { __base64: Buffer.from(svg).toString("base64") },
  };
}

/** Eintrag der Upload-Vormerkung, wie ihn `queueImageUploads` schreibt. */
const upload = (uuid: string, stored: ReturnType<typeof photo> | null) => ({
  sub: user.sub,
  uuid,
  photoId: `6c1f0000-0000-4000-8000-0000000f${uuid.slice(-4)}`,
  photo: stored,
});

const local = (id: string, recipe_name: string): Recipe => ({
  recipe_uuid: id,
  recipe_name,
  subtitle: "auf diesem Gerät geändert",
  tags: [],
  ...content("Neu auf diesem Gerät beschrieben."),
  sections: [{ section: "" }],
  lastUpdated: "2026-11-26T09:00:00Z",
});

/** Apfelkuchen: Foto mit offener Änderung (Kennzeichen „Geändert“) */
const changed = {
  sub: user.sub,
  recipe: local(ID.apfel, "Apfelkuchen"),
  base: { ...local(ID.apfel, "Apfelkuchen"), subtitle: "Familienrezept" },
  baseRevision: REVISION,
  changeId: "6c1f0000-0000-4000-8000-0000000c0b01",
  sentChangeIds: [],
  queuedAt: 1764147600000,
};

const seed = {
  user,
  serverRecipes,
  idb: {
    pendingUpdates: [changed],
    [`imageUploads:${user.sub}:${ID.apfel}`]: upload(
      ID.apfel,
      photo("#c8553d", "#f28f3b", "#e0a458"),
    ),
    // Upload wartet nur auf Netz: Foto ohne Kennzeichen
    [`imageUploads:${user.sub}:${ID.brot}`]: upload(
      ID.brot,
      photo("#3d5a80", "#98c1d9", "#b08968"),
    ),
  },
};

/** Übertragung und Upload scheitern: Vormerkungen bleiben */
const outage: MockResponses = {
  "PUT /recipes/:id": { status: 503 },
  "GET /recipes/:id/images": { status: 503 },
};

export const scenarios: Scenario[] = [
  {
    name: "fotos-karten",
    description:
      "Übersicht (12.8): vorgemerkte Fotos an Apfelkuchen (mit „Geändert“) und Dinkelbrot (Upload wartet nur auf Netz, ohne Kennzeichen)",
    route: "/",
    seed,
    responses: outage,
    devices: ["iphone"],
    waitForText: "Dinkelbrot",
  },
  {
    name: "fotos-kopf",
    description:
      "Rezeptansicht (12.8): vorgemerktes Foto im Kopf (Dinkelbrot, ohne Kennzeichen)",
    route: `/recipe/${ID.brot}`,
    seed,
    responses: outage,
    devices: ["iphone"],
    waitForText: "Dinkelbrot",
  },
];
