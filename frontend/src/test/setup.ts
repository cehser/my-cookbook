/**
 * Für jede Spec-Datei (`vitest.config.ts`, `setupFiles`, W.93): Nach jedem
 * Test Läufe auf Modulebene zurücksetzen (`js/testReset.ts`), damit sich ein
 * Aufruf nicht an einen Lauf eines früheren Tests hängt (W.89).
 *
 * Nur `js/testReset.ts` importieren (ohne Importe, ohne Seiteneffekte): Was
 * hier geladen wird, lädt jede Spec-Datei vor ihren `vi.mock`. Kein Warten
 * auf Läufe: Mit Fake-Timern hinge ein solches `afterEach`.
 */
import { afterEach } from "vitest";
import { runTestResets } from "@/js/testReset";

afterEach(() => {
  runTestResets();
});
