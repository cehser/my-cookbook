/**
 * Zurücksetzen von Modulzustand zwischen Specs (W.93). Läufe auf Modulebene
 * (Single-Flights, Warteschlangen) überleben `createPinia()`: Ein Lauf, den
 * ein Test nicht abwartet, nähme sonst den Aufruf des nächsten Tests mit
 * (W.89). Module melden ihr Zurücksetzen hier an, `src/test/setup.ts` ruft
 * nach jedem Test alle auf. Ein laufender Lauf läuft dabei weiter, nur
 * schließt sich ihm kein neuer Aufruf mehr an.
 *
 * Ohne Importe: `src/test/setup.ts` lädt dieses Modul für jede Spec-Datei.
 * Im Build entfällt die Anmeldung (`MODE` ist dort nie `test`).
 */
const resets = new Set<() => void>();

/** Zurücksetzen anmelden (Modulebene, nur in Specs wirksam). */
export function onTestReset(reset: () => void): void {
  if (import.meta.env.MODE === "test") resets.add(reset);
}

/** Nur Tests: alle angemeldeten Zurücksetzungen ausführen. */
export function runTestResets(): void {
  for (const reset of resets) reset();
}
