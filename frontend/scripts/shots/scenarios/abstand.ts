/**
 * Abstand oben (W.100) auf Seiten ohne Kopfleiste und Gerätediagnose im
 * Profil (W.101).
 */

import type { Scenario, ServerRecipe } from "../types.ts";
import { apfelkuchen, profileUser, user } from "./common.ts";

const card = (id: string, recipe_name: string): ServerRecipe => ({
  id,
  recipe_name,
  data: {
    ingredients: [{ name: "Salz", amounts: [{ amount: 1, unit: "Prise" }] }],
    steps: [{ step: "Kochen.", section: "" }],
  },
});

const BOHNEN = "1d5b2a40-1111-4c1a-9a01-000000000001";
const recipes: ServerRecipe[] = [
  apfelkuchen,
  card(BOHNEN, "Bohneneintopf"),
  card("1d5b2a40-1111-4c1a-9a01-000000000002", "Couscous-Salat"),
  card("1d5b2a40-1111-4c1a-9a01-000000000003", "Dinkelbrot"),
];

/** „Zuletzt geöffnet“ mit zwei Rezepten */
const recent = JSON.stringify([
  { uuid: apfelkuchen.id, timestamp: 2 },
  { uuid: BOHNEN, timestamp: 1 },
]);

export const scenarios: Scenario[] = [
  {
    name: "abstand-start",
    description:
      "Startseite (W.100): Abstand zwischen Safe Area und „Zuletzt geöffnet“",
    route: "/",
    seed: {
      user,
      serverRecipes: recipes,
      localStorage: { "recent-recipes": recent },
    },
    waitForText: "Zuletzt geöffnet",
  },
  {
    name: "abstand-favoriten",
    description: "Favoriten (W.100): Abstand über der Überschrift",
    route: "/favorites",
    seed: { user, serverRecipes: recipes },
    responses: {
      "GET /favorites": { status: 200, body: [apfelkuchen.id, BOHNEN] },
    },
    waitForText: "2 Favoriten",
  },
  {
    name: "profil-diagnose",
    description:
      "Profil als admin (W.101): Diagnosemodus an, Rezept geöffnet und zurück, Aufzeichnung mit Kopieren und Leeren",
    route: "/",
    seed: {
      user: { ...profileUser, role: "admin" },
      serverRecipes: recipes,
      localStorage: { "my-cookbook-diagnostics": "1" },
    },
    responses: { "GET /admin/users": { status: 200, body: [] } },
    themes: ["hell"],
    waitForText: "Alle Rezepte",
    clicks: [
      `a[href^='/recipe/${BOHNEN}']`,
      { waitFor: ".view-header" },
      { historyBack: true },
      { waitFor: "#home-view" },
      ".bottom-nav a[href='/settings']",
      { scrollTo: ".diag-report" },
    ],
  },
];
