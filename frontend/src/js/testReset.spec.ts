import { describe, expect, it, vi } from "vitest";
import { onTestReset, runTestResets } from "@/js/testReset";

// Quellen ohne Specs und Test-Hilfen (Muster `glossary.spec.ts`)
const sources = import.meta.glob<string>(
  ["../**/*.ts", "!../**/*.spec.ts", "!../test/**"],
  { query: "?raw", import: "default", eager: true },
);

/**
 * Modulweiter Zustand, der einen Lauf hält: `let` mit einem Promise im Typ
 * oder Startwert (nicht nur als Rückgabe eines Funktionstyps) bzw. eine
 * Sammlung von Promises. `createFlight` meldet sich selbst an.
 */
const RUN_STATE = [
  /^(?:export\s+)?let\s+\w+[^\n]*?(?<!=>\s*)\bPromise\b/m,
  /^(?:export\s+)?(?:let|const)\s+\w+\s*=\s*new\s+(?:Map|Set|WeakMap)<[^\n]*\bPromise\b/m,
];

describe("onTestReset", () => {
  it("runTestResets ruft jede Anmeldung auf", () => {
    const reset = vi.fn();
    onTestReset(reset);
    runTestResets();
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("liest die Quellen", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(Object.keys(sources)).toContain("../store/imageUploads.ts");
  });

  // Ein Lauf auf Modulebene überlebt `createPinia()`; ohne Zurücksetzen
  // hängt sich der Aufruf eines späteren Tests an ihn (W.89, W.93). Store-
  // gebundene Läufe gehören an die Store-Instanz (`recipeStore.ts`,
  // `flightsOf`), sonst `createFlight` oder `onTestReset` (Rule frontend.md,
  // „Testreihenfolge“).
  it("Läufe auf Modulebene melden ein Zurücksetzen an", () => {
    const missing = Object.entries(sources)
      .filter(([, text]) => RUN_STATE.some((re) => re.test(text)))
      .filter(([, text]) => !text.includes("onTestReset("))
      .map(([path]) => path);
    expect(missing).toEqual([]);
  });

  it("erkennt Lauf-Zustand, aber keine Funktionstypen", () => {
    const hit = (line: string) => RUN_STATE.some((re) => re.test(line));
    expect(hit("let tail: Promise<unknown> = Promise.resolve();")).toBe(true);
    expect(
      hit("let run: { key: string; result: Promise<boolean> } | null"),
    ).toBe(true);
    expect(hit("const runs = new Map<string, Promise<void>>();")).toBe(true);
    expect(
      hit("let updateSW: ((reload?: boolean) => Promise<void>) | undefined;"),
    ).toBe(false);
    expect(hit("  let local: Promise<void> | null = null;")).toBe(false);
  });
});
