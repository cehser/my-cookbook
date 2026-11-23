import type { Section } from "@/types/recipe";

/**
 * Abschnitte, die mindestens einen Eintrag (Zutat oder Schritt) haben.
 * Einträge, deren Abschnitt nicht in `sections` steht („verwaist“),
 * erscheinen als eigene Abschnitte vorneweg.
 *
 * Immer mit der vollständigen Abschnittsliste aufrufen und erst danach
 * filtern, sonst gelten Einträge anderer Abschnitte als verwaist (R-01).
 */
export function effectiveSections(
  sections: Section[],
  items: { section?: string }[],
): Section[] {
  const known = new Set(sections.map((s) => s.section));
  const result: Section[] = [];

  const orphanNames = new Set(
    items.map((i) => i.section ?? "").filter((name) => !known.has(name)),
  );
  for (const name of orphanNames) result.push({ section: name });

  for (const section of sections) {
    if (items.some((i) => (i.section ?? "") === section.section)) {
      result.push(section);
    }
  }
  return result;
}

/** Anzeige des unbenannten Abschnitts im Editor (Regel 3) */
export const UNNAMED_SECTION = "Ohne Überschrift";

/** Name für Anzeige und Meldungen im Editor */
export const sectionLabel = (name: string) => name.trim() || UNNAMED_SECTION;

/**
 * Regeln 1 und 2 beim Laden in den Editor (Konzept Editor 3, D15):
 * - Abschnittsnamen aus Zutaten und Schritten, die in `sections` fehlen,
 *   kommen vorne hinzu, in der Reihenfolge ihres ersten Auftretens (erst
 *   Zutaten, dann Schritte), wie `effectiveSections` sie zeigt.
 * - Doppelte Einträge in `sections` entfallen (der erste bleibt); zwei
 *   gleichnamige Abschnitte zeigten dieselben Einträge (E-13).
 * - Ohne jeden Abschnitt bleibt der unbenannte.
 *
 * Liefert die neue Liste (vorhandene Objekte bleiben erhalten) oder `null`,
 * wenn nichts zu ändern ist.
 */
export function normalizeSections(
  sections: Section[] | undefined,
  ingredients: { section?: string }[],
  steps: { section?: string }[],
): Section[] | null {
  const current = sections ?? [];
  const seen = new Set<string>();
  const unique: Section[] = [];
  for (const s of current) {
    const name = s.section ?? "";
    if (seen.has(name)) continue;
    seen.add(name);
    unique.push(s);
  }
  const orphans: Section[] = [];
  for (const item of [...ingredients, ...steps]) {
    const name = item.section ?? "";
    if (seen.has(name)) continue;
    seen.add(name);
    orphans.push({ section: name });
  }
  const result = [...orphans, ...unique];
  if (!result.length) result.push({ section: "" });
  const unchanged =
    result.length === current.length &&
    result.every((s, i) => s === current[i]);
  return unchanged ? null : result;
}

/**
 * Rezept für den Editor normalisieren (an Ort und Stelle, vor dem
 * Schnappschuss für `isDirty`; Entwürfe beim Lesen, `parseDraft`): fehlende
 * Listen werden leer, fehlendes `section` an Einträgen wird `""`, dann
 * `normalizeSections`. `true`, wenn sich etwas geändert hat.
 */
export function normalizeForEditor(recipe: {
  sections: Section[];
  ingredients: { section: string }[];
  steps: { section: string }[];
}): boolean {
  let changed = false;
  // Entwürfe und Altbestand: Listen können fehlen
  for (const kind of ["ingredients", "steps"] as const) {
    if (!Array.isArray(recipe[kind])) {
      recipe[kind] = [];
      changed = true;
    }
  }
  for (const item of [...recipe.ingredients, ...recipe.steps]) {
    if (typeof item.section !== "string") {
      item.section = "";
      changed = true;
    }
  }
  const sections = normalizeSections(
    recipe.sections,
    recipe.ingredients,
    recipe.steps,
  );
  if (sections) recipe.sections = sections;
  return changed || !!sections;
}

/** Gegliedert: mehrere Abschnitte oder ein einzelner mit Namen (Altbestand) */
export function isStructured(sections: Section[]): boolean {
  return sections.length > 1 || !!sections[0]?.section.trim();
}

const sameName = (a: string, b: string) =>
  a.trim().toLocaleLowerCase("de") === b.trim().toLocaleLowerCase("de");

/**
 * Regel 2: Hinweis, warum `name` nicht geht, sonst `null`. `taken` sind die
 * Namen der übrigen Abschnitte; Groß-/Kleinschreibung zählt nicht.
 */
export function sectionNameError(
  name: string,
  taken: string[],
  allowEmpty = false,
): string | null {
  const trimmed = name.trim();
  if (!trimmed) return allowEmpty ? null : "Bitte einen Namen eingeben.";
  if (taken.some((t) => sameName(t, trimmed))) {
    return `„${trimmed}“ gibt es schon.`;
  }
  return null;
}

/**
 * Abschnitt für den Filter „Nur aktuell“: der aktive, falls er Einträge hat,
 * sonst – solange noch kein Abschnitt aktiv ist – der erste.
 * Ein aktiver Abschnitt ohne Einträge ergibt eine leere Liste.
 */
export function currentSectionOnly(
  effective: Section[],
  active: string | null,
): Section[] {
  if (active === null) return effective.slice(0, 1);
  return effective.filter((s) => s.section === active);
}
