/**
 * Erstes unlesbares Mengenfeld im Editor (Zutat oder „Ergibt“). Solange ein
 * solches Feld rot ist, hält das Rezept noch den alten Wert: Speichern würde
 * still etwas anderes speichern, als das Feld zeigt, deshalb sperrt
 * `saveRecipe` dann. Die Felder markieren sich selbst mit `aria-invalid`
 * (`useQuantityInput`); gesucht wird in Dokumentreihenfolge.
 */
export interface InvalidQuantity {
  field: HTMLElement;
  message: string;
}

const SELECTOR = "input[aria-invalid='true'][inputmode='decimal']";

export function findInvalidQuantity(
  root: HTMLElement | null | undefined,
): InvalidQuantity | null {
  const field = root?.querySelector<HTMLElement>(SELECTOR);
  if (!field) return null;
  const row = field.closest<HTMLElement>(".ingredient-row");
  if (!row) return { field, message: "Menge bei „Ergibt“ korrigieren." };
  const rows = Array.from(row.parentElement?.children ?? []);
  const line = rows.indexOf(row) + 1;
  const section = row.closest<HTMLElement>("[data-section-name]")?.dataset
    .sectionName;
  const where = section ? ` („${section}“)` : "";
  return { field, message: `Menge in Zeile ${line}${where} korrigieren.` };
}
