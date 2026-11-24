import type { AIImageSource } from "@/api/ai";
import type { Recipe } from "@/types/recipe";

/**
 * Herkunft des Bilds eines KI-Imports (W.65, Text und HTML seit W.69): Link,
 * Quelle und die importierte Seite (nur bei `jsonld`/`og`, sonst leer). Gilt
 * nur im Editor bis zum Speichern, nie im Rezept.
 */
export interface ImageOrigin {
  url: string;
  source: AIImageSource;
  pageUrl: string;
}

/** Hinweis an der Vorschau, z. B. „Bild aus den Seitenangaben von chefkoch.de“. */
export function imageOriginText(origin: ImageOrigin): string {
  if (origin.source === "ai") return "Bild von der KI gefunden";
  let host = "";
  try {
    host = new URL(origin.pageUrl).hostname.replace(/^www\./, "");
  } catch {
    // keine gültige URL: ohne Host
  }
  return host
    ? `Bild aus den Seitenangaben von ${host}`
    : "Bild aus den Seitenangaben";
}

/**
 * Bild nur verlinkt (E6, U.22): `imageurl` ist ein `http…`-Link (wie der
 * Filter im Backend) und es gibt kein gespeichertes Foto (`first_image_id`).
 */
export function isLinkedImageOnly(recipe: Recipe | null | undefined): boolean {
  const url = recipe?.imageurl;
  return (
    typeof url === "string" && url.startsWith("http") && !recipe?.first_image_id
  );
}

/**
 * Hinweis „Bild nur verlinkt“ zeigen: nur für Bearbeiter (`canEdit`), nur für
 * Rezepte, die der Server hat (nicht vorgemerkt), und nur ohne eigenes Foto.
 */
export function showLinkedImageHint(
  recipe: Recipe | null | undefined,
  opts: { canEdit: boolean; local: boolean },
): boolean {
  return opts.canEdit && !opts.local && isLinkedImageOnly(recipe);
}

/**
 * Vor dem Speichern (U.25): Ist ein Foto gewählt oder entfernt
 * (`photoChanged`), ersetzt es das verlinkte Bild, `imageurl` wird am Rezept
 * geleert. Sonst erschiene der Link nach dem Speichern wieder bzw. der Server
 * lüde ihn herunter. Liefert `settle`: wartet das Speichern ab und setzt den
 * Link zurück, wenn es scheitert (Ergebnis leer oder Ausnahme); sonst ginge er
 * mit „Behalten“ und erneutem Speichern verloren.
 */
export function dropLinkForSave(
  recipe: Recipe,
  photoChanged: boolean,
): <T>(saving: Promise<T>) => Promise<T> {
  const link = recipe.imageurl;
  const drop = photoChanged && !!link;
  if (drop) recipe.imageurl = null;
  return async (saving) => {
    let saved = false;
    try {
      const result = await saving;
      saved = !!result;
      return result;
    } finally {
      // Nur zurück, solange niemand den Link inzwischen anders gesetzt hat
      if (drop && !saved && recipe.imageurl == null) recipe.imageurl = link;
    }
  };
}

/**
 * Rezept nach „Bild übernehmen“ an Ort und Stelle angleichen: Bildfelder
 * laut Server, sonst unverändert (Ansicht bzw. Editor behalten ihren Stand).
 */
export function applyAdoptedImage(target: Recipe, adopted: Recipe): void {
  target.imageurl = adopted.imageurl ?? null;
  target.first_image_id = adopted.first_image_id;
}
