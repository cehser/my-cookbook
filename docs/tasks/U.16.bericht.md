# Bericht U.16: Bildschirm anlassen in geteilten Rezepten

> Branch `U.16-wake-lock-geteilte-rezepte` · Basis `af3d527` (`6b7ee60` + U.4-Merge + `docs`) · Stand `95b0f7a` · 2026-11-23 · Dauer: 17:29 – 17:34 (5 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
`SharedRecipe.vue` hält den Bildschirm per `useWakeLock` an, sobald das Rezept geladen ist, ohne Schalter (C1). Beim Laden und bei Fehlern (404, 410, 5xx, Netzwerkfehler) wird keine Sperre angefordert. Beim Verlassen wird sie freigegeben. Ohne API passiert nichts, ohne Hinweis. Die Rezeptansicht für angemeldete Nutzer ist unverändert.

## Commits
- `dcbbf09` feat(frontend): Bildschirm in geteilten Rezepten anlassen
- `95b0f7a` docs(frontend): Wake Lock in geteilten Rezepten in Regeln
- (dieser Bericht) docs(roadmap): Bericht U.16

## Verifikation
- `npm run lint:check && npm run typecheck && npm test && npm run build` → grün: 52 Testdateien, 537 Tests in 7,92 s, Build in 874 ms. Lauf von 17:32:07 bis 17:32:51.
- Reihenfolge: `SharedRecipe.spec.ts` und `useWakeLock.spec.ts` mit `--sequence.shuffle`, Seeds 3, 42, 1234 → je 16 grün.
- Sichtprüfung: keine (keine sichtbare Änderung).
- Prüfzeit: ~2 min; größter Posten: volle Suite und Build.
- Tests: +8 / −0 (`views/SharedRecipe.spec.ts`: geladen → Anforderung; 404/410/500, Netzwerkfehler, Ladezustand → keine; Freigabe beim Verlassen; ohne API kein Hinweis). Suite ohne neuen Spec 6,99 s (529 Tests), mit 7,92 s (537 Tests); der neue Spec selbst 158 ms. Langsamste: `useToast.spec.ts: zeigt die Meldung an und blendet sie nach 5 s aus` 0,52 s, `index.spec.ts: vite:preloadError während der Navigation → Neuladen auf das Ziel` 0,17 s, `Edit.spec.ts: Erfolg: „Gespeichert.“ …` 0,16 s.
- Prüfskripte: keine.

## Struktur und Doku
- Neue Module: keine. Bewusstes Duplikat: `FakeSentinel` im neuen Spec ist eine verkürzte Kopie aus `useWakeLock.spec.ts` (Auftrag: „als Muster nehmen“). Herauslösen in einen Test-Helfer lohnt erst bei einer dritten Nutzung.
- Rule `.claude/rules/frontend.md` (Koch-Modus): um „geteilte Rezepte: immer an“ ergänzt.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **Basis:** Zwischen `6b7ee60` und HEAD liegt neben `docs`-Commits der Merge von U.4. Den setzt der Auftrag voraus („Start erst nach dem Merge von U.4“).
- `useWakeLock` unverändert, kein Test zeigte einen Fehler.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- keine. Am Gerät prüfen: geteilten Link in Safari (iOS ≥ 16.4) öffnen, Gerät länger als die Auto-Sperre liegen lassen → bleibt an; ungültiger Link → sperrt normal.

## Status je Roadmap-Punkt
- `U.16` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.16 Bildschirm anlassen in geteilten Rezepten · 2026-11-23 · 95b0f7a`
