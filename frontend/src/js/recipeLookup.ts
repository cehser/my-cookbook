import type { DataSource } from "@/store/recipeStore";

/**
 * Zustand der Rezeptansicht für eine ID (R-09):
 * - `found`: in der Liste oder vorgemerkt (`pendingCreates`)
 * - `loading`: Liste noch nicht verbindlich geladen (Kaltstart, vorläufiger
 *   Cache), sonst flackerte „nicht gefunden“
 * - `not-found`: Liste von der API, kein Treffer
 * - `unavailable`: Liste nur aus dem Cache bzw. gar nicht ladbar (offline,
 *   Server-Ausfall), kein Treffer: Das Rezept kann trotzdem existieren.
 */
export type RecipeLookupState =
  "found" | "loading" | "not-found" | "unavailable";

export function recipeLookupState(args: {
  id: string;
  recipeIds: readonly string[];
  pendingIds: readonly string[];
  listSource: DataSource | null;
}): RecipeLookupState {
  const { id, recipeIds, pendingIds, listSource } = args;
  if (recipeIds.includes(id) || pendingIds.includes(id)) return "found";
  if (listSource === null) return "loading";
  return listSource === "api" ? "not-found" : "unavailable";
}
