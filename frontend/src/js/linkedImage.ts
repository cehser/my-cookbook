import type { Recipe } from "@/types/recipe";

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
 * Rezept nach „Bild übernehmen“ an Ort und Stelle angleichen: Bildfelder
 * laut Server, sonst unverändert (Ansicht bzw. Editor behalten ihren Stand).
 */
export function applyAdoptedImage(target: Recipe, adopted: Recipe): void {
  target.imageurl = adopted.imageurl ?? null;
  target.first_image_id = adopted.first_image_id;
}
