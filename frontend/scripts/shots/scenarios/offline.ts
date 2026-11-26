/**
 * Offline speichern (12.6): Kennzeichen vorgemerkter Änderungen an Karte und
 * Rezeptkopf, Minimal-Sheet für Konflikt und „Auf dem Server gelöscht“,
 * Toast der Übertragung. Die Vormerkung liegt in IndexedDB
 * `pendingUpdates` (Eintrag wie `PendingUpdate`).
 */

import type { Recipe } from "../../../src/types/recipe.ts";
import type { MockResponses, Scenario, ServerRecipe } from "../types.ts";
import { REVISION } from "../mockApi.ts";
import { user } from "./common.ts";

const ID = {
  apfel: "6c1f0000-0000-4000-8000-000000000a01",
  lasagne: "6c1f0000-0000-4000-8000-000000000a02",
  gulasch: "6c1f0000-0000-4000-8000-000000000a03",
  linsen: "6c1f0000-0000-4000-8000-000000000a04",
  brot: "6c1f0000-0000-4000-8000-000000000a05",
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
    data: { subtitle: "Stand auf dem Server", ...content("Wie immer.") },
  }) satisfies ServerRecipe;

/** Gulasch fehlt: auf dem Server gelöscht */
const serverRecipes: ServerRecipe[] = [
  server(ID.apfel, "Apfelkuchen", ["Kuchen"]),
  server(ID.lasagne, "Lasagne", ["Ofen"]),
  server(ID.linsen, "Linsensuppe", ["Suppe"]),
  server(ID.brot, "Dinkelbrot", ["Brot"]),
];

const local = (id: string, recipe_name: string, subtitle: string): Recipe => ({
  recipe_uuid: id,
  recipe_name,
  subtitle,
  tags: [],
  ...content("Neu auf diesem Gerät beschrieben."),
  sections: [{ section: "" }],
  lastUpdated: "2026-11-26T09:00:00Z",
});

/** Eintrag in `pendingUpdates`, wie ihn `queueUpdate` schreibt. */
const entry = (
  id: string,
  recipe_name: string,
  extra: Record<string, unknown> = {},
) => ({
  sub: user.sub,
  recipe: local(id, recipe_name, "auf diesem Gerät geändert"),
  base: local(id, recipe_name, "Stand auf dem Server"),
  baseRevision: REVISION,
  changeId: `6c1f0000-0000-4000-8000-0000000c${id.slice(-4)}`,
  sentChangeIds: [],
  queuedAt: 1764147600000,
  ...extra,
});

const changed = entry(ID.apfel, "Apfelkuchen");
const conflict = entry(ID.lasagne, "Lasagne", {
  state: "conflict",
  server: local(ID.lasagne, "Lasagne", "anderswo geändert"),
  serverRevision: "00000000-0000-4000-8000-0000000000bb",
});
const gone = entry(ID.gulasch, "Gulasch", { state: "gone" });
const rejected = entry(ID.linsen, "Linsensuppe", {
  state: "rejected",
  status: 403,
  reason: "keine Berechtigung",
});

const seed = {
  user,
  serverRecipes,
  idb: { pendingUpdates: [changed, conflict, gone, rejected] },
};

/** Übertragung des geänderten Rezepts scheitert: Kennzeichen bleiben */
const outage: MockResponses = { "PUT /recipes/:id": { status: 503 } };

export const scenarios: Scenario[] = [
  {
    name: "offline-karten",
    description:
      "Übersicht (12.6): Karten mit „Geändert auf diesem Gerät“, „Konflikt“, „Auf dem Server gelöscht“, „Vom Server abgelehnt: …“ (letzte drei als Knopf)",
    route: "/",
    seed,
    responses: outage,
    devices: ["iphone", "desktop"],
    waitForText: "Konflikt",
  },
  {
    name: "offline-kopf-geaendert",
    description:
      "Rezeptansicht (12.6): lokale Fassung mit Kennzeichen „Geändert auf diesem Gerät“ im Kopf",
    route: `/recipe/${ID.apfel}`,
    seed,
    responses: outage,
    devices: ["iphone", "desktop"],
    waitForText: "Geändert auf diesem Gerät",
  },
  {
    name: "offline-kopf-konflikt",
    description:
      "Rezeptansicht (12.6): Kennzeichen „Konflikt“ als Knopf im Kopf",
    route: `/recipe/${ID.lasagne}`,
    seed,
    responses: outage,
    devices: ["iphone", "desktop"],
    waitForText: "Konflikt",
  },
  {
    name: "offline-konflikt-sheet",
    description:
      "Minimal-Sheet bei Konflikt (12.6): Meine übernehmen / Meine als Kopie behalten / Meine verwerfen / Abbrechen",
    route: `/recipe/${ID.lasagne}`,
    seed,
    responses: outage,
    devices: ["iphone", "desktop"],
    waitForText: "Konflikt",
    clicks: ["#recipe_title button.local-badge"],
  },
  {
    name: "offline-geloescht-sheet",
    description:
      "Minimal-Sheet „Auf dem Server gelöscht“ (12.6): Wieder anlegen / Verwerfen / Abbrechen",
    route: `/recipe/${ID.gulasch}`,
    seed,
    responses: outage,
    devices: ["iphone", "desktop"],
    waitForText: "Auf dem Server gelöscht",
    clicks: ["#recipe_title button.local-badge"],
  },
  {
    name: "offline-toast-entscheidung",
    description:
      "Toast der Übertragung (12.6): PUT trifft auf fremden Stand → „1 Änderung braucht deine Entscheidung.“ mit „Ansehen“, kein Sheet",
    route: "/",
    seed: { user, serverRecipes, idb: { pendingUpdates: [changed] } },
    responses: {
      "PUT /recipes/:id": {
        status: 409,
        body: {
          detail: {
            code: "conflict",
            current: {
              id: ID.apfel,
              recipe_name: "Apfelkuchen",
              data: {
                subtitle: "anderswo geändert",
                sections: [{ section: "" }],
                ...content("Wie immer."),
              },
              tags: ["Kuchen"],
              first_image_id: null,
              created_by: user.sub,
              updated_by: user.sub,
              created_at: "2026-11-18T12:00:00Z",
              updated_at: "2026-11-26T08:30:00Z",
              revision: "00000000-0000-4000-8000-0000000000bb",
            },
          },
        },
      },
    },
    devices: ["iphone", "desktop"],
    waitForText: "braucht deine Entscheidung",
  },
];
