/**
 * Textliste aus Import und Altbestand (`processing`, `notes`): Liste
 * erwartet, ein einzelner Text geduldet, andere Werte fallen weg. Zahlen
 * werden zu Text. Leere Einträge bleiben (der Editor braucht sie für ein
 * gerade angelegtes Feld); die Anzeige filtert sie selbst.
 */
export function textList(value: unknown): string[] {
  const list: unknown[] = Array.isArray(value)
    ? value
    : value === undefined || value === null
      ? []
      : [value];
  return list
    .filter((x): x is string | number =>
      ["string", "number"].includes(typeof x),
    )
    .map(String);
}
