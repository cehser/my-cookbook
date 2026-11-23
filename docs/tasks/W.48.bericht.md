# Bericht W.48: Vitest dauerhaft in zufälliger Reihenfolge

> Branch `W.48-shuffle-dauerhaft` · Basis `6b7ee60` (HEAD-Start `2052ab8`: dazwischen die Merges von U.4, U.5, U.7, U.9, U.16 samt `docs(roadmap)`, wie unter „Fallstricke“ vorausgesetzt) · Stand siehe letzter Commit · 2026-11-23 · Dauer: 20:38 – 20:48 (10 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
`npm test` und damit die CI mischen Dateien und Tests bei jedem Lauf (`sequence.shuffle: true`). Vitest 5.1.0 schreibt den Seed von selbst in den Kopf jeder Ausgabe (`Running tests with seed "<n>"`), eigener Code dafür war nicht nötig; `ci.yml` bleibt unverändert. Alle 60 Spec-Dateien bestehen zehn Seeds ohne Änderung. Der Hydrationsweg von `roleKnown` hat jetzt einen Test.

## Commits
- `0f317ac` test(frontend): Vitest immer in zufälliger Reihenfolge
- `35087af` test(frontend): roleKnown über die Hydration aus dem Cache
- `8e8d0ae` docs(frontend): Rule zu dauerhaftem Shuffle und resetAllMocks präzisieren
- (dieser Bericht)

## Verifikation
- Seed-Ausgabe: Quelle `node_modules/vitest/dist/chunks/index.Di8au7q4.js:8549` (`printBanner`, gibt `ctx.getSeed()` aus, sobald `shuffle` aktiv ist; ohne `--sequence.seed` gilt `Date.now()`). Erscheint im Kopf, nicht in der Fehlerzusammenfassung; für CI-Logs reicht das.
- Probe mit Wegwerf-Spec (`b` erwartet Modulzustand aus `a`), danach gelöscht, nie committet: ohne Seed scheiterte der 3. Lauf mit `Running tests with seed "1795462969684"` und `FAIL src/probe-order.spec.ts > probe > b erwartet a`; `npx vitest run --sequence.seed=1795462969684` → dreimal derselbe Fehlschlag. Mit festen Seeds 1–6 scheiterte nur Seed 3.
- Ganze Suite mit `npx vitest run --sequence.seed=<n>`, Seeds 3, 42, 1234, 7, 99, 2026, 31337, 65535, 111, 8080 → je 60 Dateien / 685 Tests grün (Stand vor dem neuen Test)
- Normallauf `npx vitest run --sequence.shuffle=false` → 60 / 685 grün
- `vmThreads` (Start über `cmd /c "cd /d c:\… && npx vitest run --sequence.seed=<n>"`, `process.cwd()` mit kleinem `c:` belegt): Seeds 3 und 42 → je 60 / 685 grün, Seed im Kopf
- Neuer Test: `recipeStore.spec.ts` mit Seeds 3, 42, 1234 → je 86 grün. Gegenprobe: ohne `this.roleKnown = true` in `showCachedData` scheitert er (`expected false to be true`), danach zurückgesetzt.
- `npm run lint:check` → grün; `npm run typecheck` → grün; `npm test` → 60 Dateien, 686 Tests grün, 6,41 s (Seed 1795463163360); `npm run build` → grün
- Sichtprüfung: keine (keine Oberfläche betroffen)
- Prüfzeit: ~5 min; größter Posten: zehn Seed-Läufe der ganzen Suite (~2 min), Schlussverifikation 59 s
- Tests: +1 / −0; Suite vorher 7,63 s (erster Lauf mit Shuffle, 685 Tests), nachher 6,41 s (686 Tests); langsamste Einzeltests nicht erhoben (Vitest-Standardreporter gibt sie nicht aus)
- Prüfskripte: nur Scratchpad bzw. Einzeiler in der Shell

## Struktur und Doku
- Gewachsene Dateien, neue Module, bewusste Duplikate: keine
- Berührte Aussagen: nachgetragen in `.claude/rules/frontend.md` (Testreihenfolge: Shuffle an, Seed aus dem Kopf, Wiederholung, wackelig vs. reihenfolgeabhängig, `resetAllMocks` setzt auf die Implementierung aus `vi.fn(impl)` der Fabrik zurück, `vi.fn()` ohne liefert danach `undefined`). CLAUDE.md und `DEVELOPMENT-GUIDELINES.md` erwähnen die Testreihenfolge nicht; stimmen noch.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **Keine Spec-Korrekturen:** Der Auftrag rechnete mit Fehlschlägen in den Specs mit nur `clearAllMocks`. Heute nutzen 10 Dateien nur `clearAllMocks` (`App`, `api/ai`, `auth/oidc`, `SourceImages`, `RecipeCard`, `usePendingUsers`, `useRecipeHelper`, `offlineCache`, `Callback`, `ProfileView`), weitere keines von beiden. Geprüft habe ich deshalb die ganze Suite statt einer Auswahl, mit zehn statt fünf Seeds: kein Fehlschlag, also nichts zu beheben. Ein vorsorgliches Umstellen auf `resetAllMocks` ohne Befund habe ich unterlassen (kein Fehler, Risiko neuer `undefined`-Mocks).
- Wackelige Tests: keine beobachtet (kein Seed lieferte einen Fehlschlag, also auch keinen unreproduzierbaren).

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- keine

## Status je Roadmap-Punkt
- `W.48` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.48 Vitest dauerhaft in zufälliger Reihenfolge · 2026-11-23 · <sha des Berichts-Commits>`
