/**
 * Schalter der Gerätediagnose (W.101). Klein und ohne Aufzeichnungscode: Die
 * Aufzeichnung (`diagnostics.ts`) lädt erst, wenn der Schalter an ist, sonst
 * laufen weder Listener noch Messungen.
 */
import type { Router } from "vue-router";

/** localStorage-Schlüssel, gilt je Gerät */
export const DIAGNOSTICS_KEY = "my-cookbook-diagnostics";

let appRouter: Router | null = null;

/** Diagnosemodus auf diesem Gerät eingeschaltet? */
export function diagnosticsEnabled(): boolean {
  try {
    return localStorage.getItem(DIAGNOSTICS_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Einbindung (Router, einmal): merkt sich den Router und startet die
 * Aufzeichnung, falls eingeschaltet.
 */
export async function initDiagnostics(router: Router): Promise<void> {
  appRouter = router;
  if (!diagnosticsEnabled()) return;
  const { startDiagnostics } = await import("./diagnostics");
  startDiagnostics(router);
}

/** Schalter im Profil: speichern und Aufzeichnung sofort starten bzw. stoppen. */
export async function setDiagnosticsEnabled(on: boolean): Promise<void> {
  try {
    if (on) localStorage.setItem(DIAGNOSTICS_KEY, "1");
    else localStorage.removeItem(DIAGNOSTICS_KEY);
  } catch {
    // ohne localStorage gilt der Schalter nur bis zum Neuladen
  }
  const { startDiagnostics, stopDiagnostics } = await import("./diagnostics");
  if (!on) stopDiagnostics();
  else if (appRouter) startDiagnostics(appRouter);
}
