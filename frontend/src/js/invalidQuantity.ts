/**
 * Erstes unlesbares Mengenfeld im Editor (Zutat, „Ergibt“, Zeiten). Solange ein
 * solches Feld rot ist, hält das Rezept noch den alten Wert: Speichern würde
 * still etwas anderes speichern, als das Feld zeigt, deshalb sperrt
 * `saveRecipe` dann. Die Felder markieren sich selbst mit `aria-invalid`
 * (`useQuantityInput`); gesucht wird in Dokumentreihenfolge.
 */
export interface InvalidQuantity {
  field: HTMLElement;
  message: string;
}

// Mengenfelder (`inputmode=decimal`) und Felder mit eigenem Text
// (`data-invalid-message`, z. B. die Zeiten in „Weitere Angaben“, U.20)
const SELECTOR =
  "input[aria-invalid='true'][inputmode='decimal'], input[aria-invalid='true'][data-invalid-message]";

export function findInvalidQuantity(
  root: HTMLElement | null | undefined,
): InvalidQuantity | null {
  const field = root?.querySelector<HTMLElement>(SELECTOR);
  if (!field) return null;
  if (field.dataset.invalidMessage) {
    return { field, message: field.dataset.invalidMessage };
  }
  const row = field.closest<HTMLElement>(".ingredient-row");
  if (!row) return { field, message: "Menge bei „Ergibt“ korrigieren." };
  const rows = Array.from(row.parentElement?.children ?? []);
  const line = rows.indexOf(row) + 1;
  const section = row.closest<HTMLElement>("[data-section-name]")?.dataset
    .sectionName;
  const where = section ? ` („${section}“)` : "";
  return { field, message: `Menge in Zeile ${line}${where} korrigieren.` };
}
