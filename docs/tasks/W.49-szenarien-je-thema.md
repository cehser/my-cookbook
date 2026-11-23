# Auftrag W.49: Screenshot-Szenarien je Thema aufteilen

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt W.49 · Basis: `main@50c1326` · Aufwand: XS · Modell: Sonnet · Start: auto · Exklusiv: nein

## Ziel
Neue Screenshot-Szenarien landen in einer Datei je Thema statt am Ende einer gemeinsamen Datei. Parallele Aufträge kollidieren damit nicht mehr in `frontend/scripts/shots/scenarios.ts`; bei U.4, U.5, U.7 und U.9 kollidierte die Datei jedes Mal. Verhalten und Ausgabe der Szenarien bleiben gleich.

## Erst lesen
1. `.claude/rules/screenshots.md`
2. `frontend/scripts/shots/scenarios.ts` (680 Zeilen, 30 Szenarien), `run.ts` (Import `./scenarios.ts`), `types.ts`, `tsconfig.json`

## Auftrag
1. **Ordner `frontend/scripts/shots/scenarios/`:**
   - `common.ts`: gemeinsame Bausteine, z. B. IDs, `user`, `profileUser`, `adminUser`, Beispielrezepte, die mehrere Themen nutzen
   - je Thema eine Datei mit `export const scenarios: Scenario[]`; Vorschlag: `vormerkung.ts` (W.38-Bilder), `rezept.ts` (U.4, U.11, U.15), `editor.ts` (U.5, `edit-nicht-ladbar`), `profil.ts` (U.8), `verwaltung.ts` (U.9), `ki-import.ts` (U.7)
   - `index.ts` führt sie in fester Reihenfolge zusammen
   - Bausteine, die nur ein Thema nutzt, bleiben in dessen Datei.
2. **`run.ts`** importiert aus `./scenarios/index.ts`. Die alte `scenarios.ts` entfällt.
3. **Nachweis gleichen Verhaltens:**
   - `npm run shots -- --list` vor und nach dem Umbau liefert dieselben 30 Namen und Beschreibungen; die Listen per `diff` vergleichen, das Ergebnis kommt in den Bericht.
   - Typecheck (`tsc -p scripts/shots`) und ESLint grün.
   - Zwei Szenarien aus verschiedenen Themen per `npm run shots` ausführen und die Bilder ansehen. Die Bilder nicht committen.
4. **Rule `screenshots.md`:** „Neues Szenario hier anhängen“ ersetzen durch: neues Szenario in die Themendatei; neues Thema als eigene Datei plus Eintrag in `index.ts`; Gemeinsames nach `common.ts`.

## Ablage
- `frontend/scripts/shots/scenarios/*.ts`, `run.ts`, `.claude/rules/screenshots.md`

## Nicht in diesem Auftrag
- Szenarien inhaltlich ändern, neue Szenarien
- `mockApi.ts`, `seed.ts`

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **Node führt die Dateien direkt aus** (Type-Stripping): Importe mit Endung `.ts`, nur löschbare Syntax (Rule `screenshots.md`).
- **W.48 läuft parallel** (Vitest-Config, Specs) ohne Überschneidung. Laufen weitere Aufträge mit neuen Szenarien, kollidieren sie ein letztes Mal mit diesem Umbau; der Master löst das beim Merge.
- Der Build für die Shots muss aus dem Worktree kommen (`npm run build`), aus großem `C:` oder mit dem Alias-Fix (Rule `frontend.md`).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- `scenarios.ts` ersetzt durch Ordner mit `common.ts`, Themendateien und `index.ts`
- `--list` vor und nach dem Umbau gleich, `diff` im Bericht; Typecheck und Lint grün; zwei Szenarien laufen
- Rule angepasst
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
