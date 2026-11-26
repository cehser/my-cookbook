import { describe, expect, it } from "vitest";

/**
 * Glossar (U.10, docs/DEVELOPMENT-GUIDELINES.md „Begriffe“): ersetzte
 * Begriffe dürfen in `src` nicht zurückkommen, auch nicht in Kommentaren.
 * Specs sind ausgenommen (sie prüfen u. a., dass ein Begriff fehlt).
 */
const FORBIDDEN: { pattern: RegExp; use: string }[] = [
  { pattern: /\bAI-(Rezept-)?Import/, use: "KI-Import" },
  { pattern: /Share-Links?\b/, use: "Link bzw. Geteilte Links" },
  { pattern: /\bUnits\b/, use: "Portionen" },
  // „Freigabe“ nur für das Freischalten wartender Nutzer, nie für Links
  { pattern: /\bFreigaben\b/, use: "Geteilte Links" },
  // Nährwerte (13.2)
  { pattern: /\bProteine?\b/, use: "Eiweiß" },
  { pattern: /\bKalorien\b/, use: "kcal bzw. Kilokalorien" },
  { pattern: /\bKohlehydrate/, use: "Kohlenhydrate" },
  // Speichern und Konflikt (12.4, O11)
  { pattern: /[Ss]ynchronisier/, use: "übertragen bzw. auf diesem Gerät" },
  // Offline-Bearbeitung (12.6, O11): „auf diesem Gerät“, „übertragen“
  {
    pattern: /[Ll]okal gespeichert|[Oo]ffline gespeichert/,
    use: "auf diesem Gerät gespeichert",
  },
  {
    pattern: /Online-Start/,
    use: "übertragen, sobald eine Verbindung besteht",
  },
];

const sources = import.meta.glob<string>(
  ["./**/*.{ts,vue,css}", "!./**/*.spec.ts"],
  { query: "?raw", import: "default", eager: true },
);

describe("Glossar", () => {
  it("liest die Quellen", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
  });

  it.each(FORBIDDEN)("kein $pattern in src (statt: $use)", ({ pattern }) => {
    const hits = Object.entries(sources).flatMap(([file, text]) =>
      text
        .split("\n")
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => pattern.test(line))
        .map(({ i }) => `${file}:${i + 1}`),
    );
    expect(hits).toEqual([]);
  });
});
