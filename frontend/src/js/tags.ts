import type { Recipe } from "@/types/recipe";

/**
 * Tag-Auswahl (Konzept 4.3, `TagPicker`): Vorschläge aus den geladenen
 * Rezepten, Abgleich ohne Rücksicht auf Groß-/Kleinschreibung mit der
 * vorhandenen Schreibweise.
 */

const collator = new Intl.Collator("de", { sensitivity: "base" });

const fold = (s: string) => s.trim().toLocaleLowerCase("de");

/** Alle Tags der Rezepte, je Schreibung einmal, alphabetisch. */
export function collectTags(recipes: readonly Recipe[]): string[] {
  const tags = new Set<string>();
  for (const r of recipes) r.tags?.forEach((t) => t.trim() && tags.add(t));
  return Array.from(tags).sort(collator.compare);
}

/** Vorhandene Schreibweise eines Tags, sonst `undefined`. */
export function findTag(
  tags: readonly string[],
  name: string,
): string | undefined {
  const key = fold(name);
  return tags.find((t) => fold(t) === key);
}

/** Tags, die den Suchtext enthalten (ohne Suchtext alle). */
export function filterTags(tags: readonly string[], query: string): string[] {
  const q = fold(query);
  return q ? tags.filter((t) => fold(t).includes(q)) : [...tags];
}

/**
 * Liste für das Sheet: ohne Suchtext ausgewählte oben, dann die übrigen,
 * je alphabetisch; mit Suchtext die Treffer alphabetisch.
 */
export function pickerList(
  all: readonly string[],
  selected: readonly string[],
  query: string,
): string[] {
  const merged = [...all];
  for (const s of selected) if (!findTag(merged, s)) merged.push(s);
  merged.sort(collator.compare);
  const hits = filterTags(merged, query);
  if (fold(query)) return hits;
  const isSel = (t: string) => !!findTag(selected, t);
  return [...hits.filter(isSel), ...hits.filter((t) => !isSel(t))];
}

/**
 * Tag hinzufügen bzw. entfernen. Beim Hinzufügen gilt die vorhandene
 * Schreibweise aus `known` (z. B. „kuchen“ → „Kuchen“).
 */
export function toggleTag(
  selected: readonly string[],
  name: string,
  known: readonly string[],
): string[] {
  const existing = findTag(selected, name);
  if (existing) return selected.filter((t) => t !== existing);
  const spelled = findTag(known, name) ?? name.trim();
  return spelled ? [...selected, spelled] : [...selected];
}
