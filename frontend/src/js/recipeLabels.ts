/**
 * Texte zu Rezeptangaben, gemeinsam für Ansicht und PDF (10.1).
 */

export const DIFFICULTY_LABELS: Record<string, string> = {
  easy: "Einfach",
  medium: "Mittel",
  hard: "Schwer",
};

const HACCP_LABELS: Record<string, string> = {
  control_point: "Kontrollpunkt",
  critical_control_point: "Kritischer Kontrollpunkt",
};

/**
 * HACCP-Hinweis eines Schritts (R-03) als Einträge. Gespeichert als Objekt
 * (`{ control_point: "…" }`, Backend `dict[str, Any]`), in alten YAML-Dateien
 * auch als Text. Leeres Objekt (Vorgabe des Backends) ergibt nichts.
 */
export function haccpEntries(
  haccp: unknown,
): { label: string; text: string }[] {
  if (typeof haccp === "string") {
    return haccp.trim() ? [{ label: "", text: haccp.trim() }] : [];
  }
  if (!haccp || typeof haccp !== "object") return [];
  return Object.entries(haccp as Record<string, unknown>)
    .filter(([, v]) => ["string", "number"].includes(typeof v))
    .map(([k, v]) => ({ label: HACCP_LABELS[k] ?? "", text: String(v).trim() }))
    .filter((e) => e.text);
}
