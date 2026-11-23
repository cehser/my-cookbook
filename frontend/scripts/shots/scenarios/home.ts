/** Home: Karten, Kartenmenü, Tags an der Karte, FAB (U.14). */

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

export const scenarios: Scenario[] = [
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
