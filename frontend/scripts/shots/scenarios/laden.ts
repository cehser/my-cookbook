/**
 * Laden der Rezeptansicht (W.87: Skelett) und Rückweg zur Startseite
 * (W.88: Bildfolge über `frames`).
 */

import type { Scenario, ServerRecipe } from "../types.ts";
import { user } from "./common.ts";

const NAMES = [
  "Apfelstrudel",
  "Bohneneintopf",
  "Couscous-Salat",
  "Dinkelbrot",
  "Erbsensuppe",
  "Flammkuchen",
  "Gulasch",
  "Hefezopf",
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
  "Zwiebelkuchen",
];

/** Rezept mit Foto, Zutaten in zwei Abschnitten und vielen Schritten */
const withPhoto = (name: string, i: number): ServerRecipe => ({
  id: `3c7d0000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}`,
  recipe_name: name,
  tags: ["Alltag"],
  first_image_id: `foto-${name.toLowerCase()}`,
  data: {
    yields: [{ value: 4, unit: "Portionen" }],
    sections: [{ section: "Teig" }, { section: "Füllung" }],
    ingredients: [
      { name: "Mehl", amounts: [{ amount: 250, unit: "g" }], section: "Teig" },
      {
        name: "Butter",
        amounts: [{ amount: 125, unit: "g" }],
        section: "Teig",
      },
      { name: "Ei", amounts: [{ amount: 1, unit: "" }], section: "Teig" },
      {
        name: "Zwiebeln",
        amounts: [{ amount: 500, unit: "g" }],
        section: "Füllung",
      },
      {
        name: "Speck",
        amounts: [{ amount: 100, unit: "g" }],
        section: "Füllung",
      },
    ],
    steps: Array.from({ length: 12 }, (_, n) => ({
      step: `Schritt ${n + 1}: vorbereiten, mischen und abschmecken.`,
      section: n < 5 ? "Teig" : "Füllung",
    })),
  },
});

const recipes = NAMES.map(withPhoto);
const target = recipes[15]; // Risotto, weit unten in der Liste
const card = `a:has(h3:has-text('${target.recipe_name}'))`;

/** Alle Rezepte als Favoriten: lange Favoritenliste (W.95) */
const allFavorites = recipes.map((r) => r.id);
const favoriteCard = `#favorites-view a:has(h3:has-text('${recipes[19].recipe_name}'))`;

/** Startseite mit Fotos, gescrollt bis zum Ziel, Rezept geöffnet */
const openTarget = [{ scrollTo: card }, card, { waitFor: "#recipe .step-btn" }];

export const scenarios: Scenario[] = [
  {
    name: "rezept-skelett",
    description:
      "Rezept öffnen ohne Detail-Cache, langsame API (W.87): Kopf aus der Listenzeile, Zutaten und Schritte als Skelett",
    route: `/recipe/${target.id}`,
    seed: { user, serverRecipes: recipes },
    responses: { "GET /recipes/:id": { status: 200, delayMs: 60_000 } },
    skipNetworkIdle: true,
    devices: ["iphone", "desktop"],
    waitForText: target.recipe_name,
    clicks: [{ waitFor: "[data-testid=recipe-skeleton]" }],
  },
  {
    name: "rezept-skelett-zutaten",
    description:
      "… Zutaten-Sheet am iPhone während des Ladens (W.87): Skelett statt leerer Liste",
    route: `/recipe/${target.id}`,
    seed: { user, serverRecipes: recipes },
    responses: { "GET /recipes/:id": { status: 200, delayMs: 60_000 } },
    skipNetworkIdle: true,
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: [
      { waitFor: "[data-testid=recipe-skeleton]" },
      ".bottom-bar-collapsed",
      { waitFor: "[role=dialog] [data-testid=recipe-skeleton]" },
    ],
  },
  {
    name: "rueckweg-knopf",
    description:
      "Bildfolge (W.88): Startseite mit Fotos gescrollt → Rezept → Zurück per Knopf",
    route: "/",
    seed: { user, serverRecipes: recipes },
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: openTarget,
    frames: [".view-header button[title='Zurück']"],
  },
  {
    name: "rueckweg-verlauf",
    description:
      "Bildfolge (W.88): … Zurück über den Verlauf (Browser bzw. Geste)",
    route: "/",
    seed: { user, serverRecipes: recipes },
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: openTarget,
    frames: [{ historyBack: true }],
  },
  {
    name: "hinweg-rezept",
    description:
      "Bildfolge (W.88): Startseite mit Fotos gescrollt → Rezept öffnen (nicht verschlechtern)",
    route: "/",
    seed: { user, serverRecipes: recipes },
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: [{ scrollTo: card }],
    frames: [card],
  },
  {
    name: "wechsel-suche",
    description:
      "Bildfolge (W.91): Startseite gescrollt → Suche → Startseite über die Bottom Nav",
    route: "/",
    seed: { user, serverRecipes: recipes },
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: [{ scrollTo: card }],
    frames: [
      ".bottom-nav a[href='/search']",
      { waitFor: "#search-view" },
      ".bottom-nav a[href='/']",
      { waitFor: "#home-view" },
    ],
  },
  {
    name: "wechsel-favoriten",
    description:
      "Bildfolge (W.91): Startseite gescrollt → Favoriten → Startseite über die Bottom Nav",
    route: "/",
    seed: { user, serverRecipes: recipes },
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: [{ scrollTo: card }],
    frames: [
      ".bottom-nav a[href='/favorites']",
      { waitFor: "#favorites-view" },
      ".bottom-nav a[href='/']",
      { waitFor: "#home-view" },
    ],
  },
  {
    name: "wechsel-favoriten-lang",
    description:
      "Bildfolge (W.95): Startseite gescrollt → Favoriten mit langer Liste (beginnt oben) → Startseite über die Bottom Nav (gemerkte Stelle)",
    route: "/",
    seed: { user, serverRecipes: recipes },
    responses: { "GET /favorites": { status: 200, body: allFavorites } },
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: [{ scrollTo: card }],
    frames: [
      ".bottom-nav a[href='/favorites']",
      { waitFor: "#favorites-view" },
      ".bottom-nav a[href='/']",
      { waitFor: "#home-view" },
    ],
  },
  {
    name: "verlauf-favoriten",
    description:
      "Bildfolge (W.95): Startseite gescrollt → Favoriten (oben) weiter gescrollt → Startseite über die Bottom Nav → Zurück im Verlauf (Browser stellt die Favoriten-Position her)",
    route: "/",
    seed: { user, serverRecipes: recipes },
    responses: { "GET /favorites": { status: 200, body: allFavorites } },
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: [
      { scrollTo: card },
      ".bottom-nav a[href='/favorites']",
      { waitFor: "#favorites-view" },
      { scrollTo: favoriteCard },
    ],
    frames: [
      ".bottom-nav a[href='/']",
      { waitFor: "#home-view" },
      { historyBack: true },
      { waitFor: "#favorites-view" },
    ],
  },
  {
    name: "start-favoriten",
    description:
      "Bildfolge (W.102): Start auf den Favoriten, gescrollt → Startseite über die Bottom Nav (erstes Betreten, nichts gemerkt: oben)",
    route: "/favorites",
    seed: { user, serverRecipes: recipes },
    responses: { "GET /favorites": { status: 200, body: allFavorites } },
    themes: ["hell"],
    waitForText: recipes[0].recipe_name,
    clicks: [{ scrollTo: favoriteCard }],
    frames: [".bottom-nav a[href='/']", { waitFor: "#home-view" }],
  },
  {
    name: "neuladen-start",
    description:
      "Bildfolge (W.102): Startseite gescrollt → Neuladen (Browser stellt her, nichts gemerkt)",
    route: "/",
    seed: { user, serverRecipes: recipes },
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: [{ scrollTo: card }, { reload: true }],
    frames: [{ waitFor: "#home-view" }],
  },
  {
    name: "neuladen-start-gemerkt",
    description:
      "Bildfolge (W.102): … mit gemerkter Position 300 aus der vorigen Sitzung (localStorage)",
    route: "/",
    seed: {
      user,
      serverRecipes: recipes,
      localStorage: {
        "my-cookbook-ui-state": JSON.stringify({
          gallery: { scrollPosition: 300 },
        }),
      },
    },
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: [{ scrollTo: card }, { reload: true }],
    frames: [{ waitFor: "#home-view" }],
  },
  {
    name: "wechsel-editor",
    description:
      "Bildfolge (W.91): Rezept → Bearbeiten → Schließen (zurück zum Rezept)",
    route: `/recipe/${target.id}`,
    seed: { user, serverRecipes: recipes },
    themes: ["hell"],
    waitForText: target.recipe_name,
    clicks: [
      { waitFor: "#recipe .step-btn" },
      "#recipe .view-header button[aria-label='Menü']",
    ],
    frames: [
      "[role=menu] [role=menuitem]:has-text('Bearbeiten')",
      { waitFor: "#edit-v2" },
      ".edit-close",
      { waitFor: "#recipe .step-btn" },
    ],
  },
];
