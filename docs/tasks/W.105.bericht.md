# Bericht W.105: Rückbau des Versuchs gegen den braunen Balken

> Branch `W.105-rueckbau` · Basis `5b90c0c` (main@af1fffb + docs(roadmap)) · Stand siehe Commits · 2026-11-28 · Dauer: 09:45 – 09:53 (8 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Der Code aus W.104 ist vollständig entfernt (`git revert` von `014886a`, lief ohne Konflikte; seitdem hatte kein Commit die Dateien geändert). `leaveHeader.ts`, Router-Einbindung, CSS-Klassen, `headerHide` und `header.hidden` in der Diagnose sowie der Schalter „Stufe 2“ samt Specs sind weg. Der Frontend-Stand entspricht in diesen Dateien genau dem vor W.104 (`git diff 014886a^` leer). `main.ts` entfernt beim Start den localStorage-Schlüssel `my-cookbook-header-variant`. Die Rule hält fest, dass der Balken hingenommen wird.

## Commits
- `2f3c856` refactor(frontend): Versuch Kopfleiste beim Zurück zurückbauen
- `093b201` fix(frontend): Schalter des Versuchs W.104 aus localStorage entfernen
- `9b4176d` docs(frontend): Balken nach der Wischgeste als hingenommen vermerken
- (dieser Bericht) docs(frontend): Bericht W.105

## Verifikation
- `npm run lint:check` → 0 Fehler
- `npm run typecheck` → ok
- `npm test` → 108 Dateien, 1613 Tests grün (Seed 1795855852967, 27,6 s); zweiter Vollauf mit JSON-Reporter ebenfalls 1613/1613
- `npm run build` → ok
- Diagnosemodus: Specs `diagnostics.spec.ts`, `DiagnosticsPanel.spec.ts` im Vollauf grün (Stand W.101/W.102)
- Bildfolgen `rueckweg-knopf`, `rueckweg-verlauf` (iPhone hell) auf dem neuen Stand: Endzustand Startseite bei `scrollY` 595, `popstate` und neue Ansicht im selben Frame (Knopf: Frame 3, Verlauf: Frame 2), kein Zwischenzustand. Gleiche Werte wie in den Bildfolgen aus W.104. Ein eigener Vorher-Lauf auf `main` entfiel, denn der Code entspricht dem Stand, den W.104 als Basis gemessen hat.
- Sichtprüfung: nur die Frame-Daten (`-frames.json`), keine Bildbetrachtung
- Prüfzeit: ~2 min; größter Posten: Vollauf plus Build (1:46 min)
- Tests: +0 / −9 (die W.104-Specs); Suite vorher (W.104) 1622 Tests 29,9 s, nachher 1613 Tests 27,6 s; langsamste: `router/index.spec.ts > Neue Navigation beginnt oben (W.95) Startseite per Zurück → keine eigene Scrollsetzung` 0,86 s, `useToast.spec.ts > Stapel (W.80)` 0,84 s
- Prüfskripte: nur Scratchpad

## Struktur und Doku
- `frontend/src/js/leaveHeader.ts` entfällt, `main.ts` wächst um 7 Zeilen. Keine Duplikate.
- Rule `.claude/rules/frontend.md`: Statt „Kopfleiste beim Zurück aus“ steht jetzt der Punkt „Brauner Balken nach der Wischgeste: hingenommen“ mit Beleg (2 ms / 18 ms / 418 ms) und dem Hinweis auf den Restschlüssel in `main.ts`. Der Punkt „Gerätediagnose“ (W.101) nennt den Balken weiter als Zweck. Das ist historisch richtig, deshalb unverändert.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Commit-Typ des Rückbaus ist `refactor`, nicht `revert`: Die Typliste der globalen CLAUDE.md kennt kein `revert`. Der Body nennt den zurückgenommenen Commit.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- Das Entfernen von `my-cookbook-header-variant` in `main.ts` kann bei Gelegenheit ganz entfallen, sobald das Gerät des PO einmal gestartet hat (ohne Spec, bedeutungslos, XS).

## Status je Roadmap-Punkt
- `W.105` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.105 Rückbau des Versuchs gegen den braunen Balken (W.104 widerlegt, Balken hingenommen) · 2026-11-28 · 9b4176d`
