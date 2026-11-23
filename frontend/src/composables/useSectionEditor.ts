import { useUndoToast, type RecipeRef } from "@/composables/useUndoToast";
import { sectionLabel, sectionNameError } from "@/js/recipeSections";
import type { Ingredient, Recipe, Step } from "@/types/recipe";

type Item = Ingredient | Step;
type Kind = "ingredients" | "steps";
const KINDS: Kind[] = ["ingredients", "steps"];

/** Einträge eines Abschnitts mit ihrem Index in der flachen Liste */
function itemsOf(recipe: Recipe, kind: Kind, name: string) {
  const list: Item[] = recipe[kind];
  return list.flatMap((item, index) =>
    item.section === name ? [{ item, index }] : [],
  );
}

/** `section` aller Einträge von `from` auf `to` (Namen sind eindeutig, E-13) */
function moveItems(recipe: Recipe, from: string, to: string) {
  for (const kind of KINDS) {
    for (const { item } of itemsOf(recipe, kind, from)) item.section = to;
  }
}

/**
 * Abschnitte im Editor (Konzept Editor 4.1 B, Regeln 1–3, D3, D4). Jede
 * Operation ist eine einzige Änderung am Rezept und damit ein Schritt im
 * Verlauf (↶ ↷). Namensfehler kommen als Text zurück, sonst `null`.
 */
export function useSectionEditor(recipe: RecipeRef) {
  const { undoToast } = useUndoToast(recipe);

  const otherNames = (r: Recipe, except = -1) =>
    r.sections.filter((_, i) => i !== except).map((s) => s.section);

  /**
   * Umbenennen; zieht `section` an den Einträgen mit. Leer nur, wenn es der
   * einzige Abschnitt ist (Überschrift entfernen, Regel 3).
   */
  function renameSection(index: number, name: string): string | null {
    const r = recipe.value;
    const section = r?.sections[index];
    if (!r || !section) return null;
    const error = sectionNameError(
      name,
      otherNames(r, index),
      r.sections.length === 1,
    );
    if (error) return error;
    const trimmed = name.trim();
    if (trimmed === section.section) return null;
    moveItems(r, section.section, trimmed);
    section.section = trimmed;
    return null;
  }

  /** „+ Abschnitt“: am Ende, nur mit Namen (Regel 2) */
  function addSection(name: string): string | null {
    const r = recipe.value;
    if (!r) return null;
    const error = sectionNameError(name, otherNames(r));
    if (error) return error;
    r.sections.push({ section: name.trim() });
    return null;
  }

  /**
   * „In Abschnitte aufteilen“: Der bisherige Teil bekommt `current`, dahinter
   * kommt `added`. Beide Pflicht und verschieden; nie zwei unbenannte (E-13).
   * Fehler je Feld.
   */
  function splitSections(
    current: string,
    added: string,
  ): [string | null, string | null] {
    const r = recipe.value;
    if (!r || r.sections.length !== 1) return [null, null];
    const errors: [string | null, string | null] = [
      sectionNameError(current, []),
      sectionNameError(added, current.trim() ? [current] : []),
    ];
    if (errors[0] || errors[1]) return errors;
    const section = r.sections[0]!;
    const name = current.trim();
    moveItems(r, section.section, name);
    section.section = name;
    r.sections.push({ section: added.trim() });
    return [null, null];
  }

  function moveSection(index: number, direction: "up" | "down") {
    const arr = recipe.value?.sections;
    if (!arr) return;
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= arr.length || !arr[index]) return;
    [arr[index], arr[target]] = [arr[target]!, arr[index]!];
  }

  /**
   * Löschen (D4): Inhalt in `target` übernehmen oder mit Inhalt löschen
   * (`target` = `null`). Übernommene Einträge stehen als Block hinter denen
   * des Ziels (bzw. davor, wenn der gelöschte Abschnitt vorher stand). Bleibt
   * ein Abschnitt übrig, wird er unbenannt und die Gliederung verschwindet.
   * Danach Toast mit Rückgängig: Abschnitt und Einträge an ihre alte Stelle.
   */
  function deleteSection(index: number, target: string | null) {
    const r = recipe.value;
    const removed = r?.sections[index];
    if (!r || !removed || r.sections.length < 2) return;
    const name = removed.section;
    const targetIndex =
      target === null ? -1 : r.sections.findIndex((s) => s.section === target);
    if (target !== null && (targetIndex < 0 || targetIndex === index)) return;

    // Einträge herausnehmen (Index merken, absteigend entfernen)
    const taken = {} as Record<Kind, { item: Item; index: number }[]>;
    for (const kind of KINDS) {
      const list: Item[] = r[kind];
      taken[kind] = itemsOf(r, kind, name);
      for (const { index: i } of [...taken[kind]].reverse()) list.splice(i, 1);
    }
    r.sections.splice(index, 1);

    if (target !== null) {
      for (const kind of KINDS) {
        const list: Item[] = r[kind];
        const block = taken[kind].map(({ item }) => item);
        block.forEach((item) => (item.section = target));
        const own = itemsOf(r, kind, target);
        const at = !own.length
          ? list.length
          : index < targetIndex
            ? own[0]!.index
            : own.at(-1)!.index + 1;
        list.splice(at, 0, ...block);
      }
    }

    // Ein Abschnitt übrig: wieder unbenannt (Konzept 4.1)
    const rest = r.sections[0]!;
    const collapsed = r.sections.length === 1 && rest.section ? rest : null;
    const collapsedName = collapsed?.section ?? "";
    if (collapsed) {
      moveItems(r, collapsedName, "");
      collapsed.section = "";
    }

    const counted = taken.ingredients.length + taken.steps.length;
    const text =
      target !== null && counted
        ? `Abschnitt „${sectionLabel(name)}“ gelöscht, Inhalt in „${sectionLabel(target)}“.`
        : `Abschnitt „${sectionLabel(name)}“ gelöscht.`;
    undoToast(text, () => {
      if (collapsed && r.sections.includes(collapsed) && !collapsed.section) {
        moveItems(r, "", collapsedName);
        collapsed.section = collapsedName;
      }
      for (const kind of KINDS) {
        const list: Item[] = r[kind];
        for (const { item } of taken[kind]) {
          const at = list.indexOf(item);
          if (at >= 0) list.splice(at, 1);
          item.section = name;
        }
        for (const { item, index: i } of taken[kind]) {
          list.splice(Math.min(i, list.length), 0, item);
        }
      }
      r.sections.splice(Math.min(index, r.sections.length), 0, removed);
    });
  }

  return {
    renameSection,
    addSection,
    splitSections,
    moveSection,
    deleteSection,
  };
}
