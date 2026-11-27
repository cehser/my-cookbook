/**
 * Typen des Screenshot-Harness: Szenario = Route + Seed + Mock-Antworten + Geräte.
 */

import type { Recipe } from "../../src/types/recipe.ts";

/** Rezept, wie es der Server hat (Liste und Detail-GET). */
export interface ServerRecipe {
  id: string;
  recipe_name: string;
  /** JSONB-Inhalt wie im Backend (`ingredients`, `steps`, `subtitle` …) */
  data?: Record<string, unknown>;
  tags?: string[];
  /** Vorgabe: der `sub` des Seed-Nutzers */
  created_by?: string | null;
  /** Foto (Liste und Detail); der Server liefert dazu ein erzeugtes SVG */
  first_image_id?: string | null;
}

/** Eintrag der Vormerkung (IndexedDB `pendingCreates`), vgl. `PendingCreate`. */
export interface PendingSeed {
  recipe: Recipe;
  /** Vorgabe: der `sub` des Seed-Nutzers */
  sub?: string | null;
  rejected?: number;
  foreign?: true;
  deleted?: true;
}

export interface Seed {
  /** Angemeldeter Nutzer; `null` = ohne Sitzung */
  user?: { sub: string; name: string; email?: string; role: string } | null;
  /** Rezepte auf dem Server (Liste, Detail-GET), nicht im Cache */
  serverRecipes?: ServerRecipe[];
  /** Vormerkung lokal angelegter Rezepte */
  pending?: PendingSeed[];
  /** Weitere Schlüssel in IndexedDB `keyval-store`/`keyval` (z. B. `recipe:<id>`) */
  idb?: Record<string, unknown>;
  /** Weitere localStorage-Einträge (Werte als String) */
  localStorage?: Record<string, string>;
}

/** Antwort der Mock-API; `body` fehlt → Vorgabe des Endpunkts. */
export interface MockResponse {
  status: number;
  body?: unknown;
  delayMs?: number;
}

/**
 * Antworten je Endpunkt, Schlüssel `"<METHODE> <Pfad>"` unter `/api/v1`,
 * Platzhalter `:name` für ein Segment, z. B. `"GET /recipes/:id"`,
 * `"POST /recipes"`. Überschreibt die Vorgaben des Mock-Servers.
 */
export type MockResponses = Record<string, MockResponse>;

/**
 * Schritt vor dem Foto: CSS-Selektor = anklicken; `upload` = Dateifeld, das
 * je Eintrag in `images` ein erzeugtes Seitenbild (PNG mit dieser Überschrift)
 * bekommt, danach auf `waitFor` warten; `fill` = Text in ein Feld eintragen;
 * `scrollTo` = Element in den Blick holen; `waitFor` = auf ein Element warten,
 * ohne zu scrollen (W.83: Scrollposition nach einer Navigation zeigen).
 */
export type Step =
  | string
  /** Taste drücken, z. B. `Escape` (Sheet schließen) */
  | { press: string }
  | { upload: string; images: string[]; waitFor?: string }
  | { fill: string; text: string }
  | { scrollTo: string }
  | { waitFor: string }
  /** Zurück im Verlauf wie Browser bzw. Geste (`history.back()`, W.88) */
  | { historyBack: true }
  /**
   * Seite neu laden wie der Browser (W.102: Wiederherstellung beim Start);
   * nur in `clicks`, in `frames` endete damit die Messung
   */
  | { reload: true };

export type DeviceName = "iphone" | "iphone-se" | "desktop";
export type Theme = "hell" | "dunkel";

export interface Scenario {
  /** Dateiname: `<gerät>-<thema>-<name>.png` */
  name: string;
  description: string;
  /** Route der App, z. B. `/recipe/<id>` */
  route: string;
  seed: Seed;
  responses?: MockResponses;
  /** Vorgabe: `["iphone"]` */
  devices?: DeviceName[];
  /** Vorgabe: hell und dunkel */
  themes?: Theme[];
  /** Erst fotografieren, wenn dieser Text sichtbar ist */
  waitForText?: string;
  /**
   * Danach der Reihe nach: Selektor anklicken (z. B. ein Menü öffnen),
   * Bilder in ein Dateifeld legen oder zu einem Element scrollen.
   */
  clicks?: Step[];
  /** Ganze Seite statt nur Viewport */
  fullPage?: boolean;
  /**
   * Nicht auf Netzruhe warten (W.87): für Szenarien mit absichtlich
   * hängender Antwort (Ladezustand), sonst liefe `networkidle` in den Timeout
   */
  skipNetworkIdle?: boolean;
  /**
   * Bildfolge (W.88): nach `clicks` diese Schritte ausführen und dabei jedes
   * gemalte Bild (CDP-Screencast) samt Messung je Frame (Ansicht, Deckkraft,
   * Scrollposition, Bilder, Bildabrufe) ablegen. Nur Chromium.
   */
  frames?: Step[];
}
