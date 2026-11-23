/**
 * Anzeige einer Rezeptzeit (R-08). Zeiten sind heute Freitext („45 Minuten“,
 * „1h 30 Min.“) und werden so gezeigt, wie sie gespeichert sind, ohne
 * angehängtes „Min“. U.20 ersetzt das durch Minuten mit der Formatierung
 * „1 Std. 30 Min.“.
 */
export function formatRecipeTime(value: string | null | undefined): string {
  return (value ?? "").trim();
}
