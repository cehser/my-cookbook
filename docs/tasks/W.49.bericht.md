# Bericht W.49: Screenshot-Szenarien je Thema aufteilen

> Branch `W.49-szenarien-je-thema` · Basis `2052ab8` · Stand `97a0a25` · 2026-11-23 · Dauer: 20:38 – 20:44 (6 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
`frontend/scripts/shots/scenarios.ts` ist durch den Ordner `scenarios/` ersetzt: `common.ts`, sechs Themendateien und `index.ts`. `run.ts` importiert aus `./scenarios/index.ts`. Alle 30 Szenarien sind unverändert; neue Szenarien landen künftig in der jeweiligen Themendatei.

## Commits
- `4fcfd58` refactor(frontend): Screenshot-Szenarien je Thema aufteilen
- `97a0a25` docs(frontend): Rule screenshots.md auf Szenarien je Thema umgestellt

## Verifikation
- `npm run shots -- --list` vor und nach dem Umbau: je 30 Szenarien. Verglichen per `Compare-Object` auf den sortierten Zeilen → keine Unterschiede. Die Reihenfolge ändert sich (jetzt nach Thema gruppiert, siehe Abweichungen); Namen und Beschreibungen sind gleich.
- `npm run lint:check` → grün
- `npm run typecheck` (`vue-tsc` und `tsc -p scripts/shots`) → grün
- `npm test` → 685 Tests grün, Suite 16,1 s
- `npm run build` → ok (Grundlage für die Shots)
- Sichtprüfung: `rezept-ohne-bild` (Thema rezept) und `profil-pending` (Thema profil) per `npm run shots` erzeugt und angesehen: Inhalt wie erwartet. Bilder nicht committen und wieder gelöscht.
- Prüfzeit: ~3 min; größter Posten: `npm ci`/Build
- Tests: +0 / −0; Suite vorher nicht gemessen, nachher 16,1 s; langsamste Tests nicht erhoben
- Prüfskripte: nur Scratchpad (Listenvergleich, nicht abgelegt)
- Backend-Verifikation entfällt (nur Frontend-Skripte und Rule berührt).

## Struktur und Doku
- Gewachsene Dateien: `rezept.ts` ~230 Zeilen (zwölf Szenarien, bisher so verteilt); neue Module: `scenarios/*`; bewusste Duplikate: keine
- `.claude/rules/screenshots.md` angepasst (Aufbau, Regel „Neu“). `CLAUDE.md` unberührt, stimmt noch.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Die Reihenfolge der Szenarien in `--list` und `all` folgt jetzt `index.ts` (vormerkung, rezept, editor, profil, verwaltung, ki-import) statt der bisherigen gemischten Reihenfolge. Anders ist bei Themendateien nicht möglich. Der `diff` ist daher auf sortierten Zeilen gelaufen.
- `rezept-nur-auf-geraet` und `rezept-abgelehnt` liegen in `vormerkung.ts` (Auftragsvorschlag: W.38-Bilder dort); `edit-nicht-ladbar` in `editor.ts`, `rezept-menue-*` und `rezept-loeschen/zutaten/teilen` in `rezept.ts`.
- `common.ts` enthält `SERVER_ID`, `apfelkuchen`, `user`, `profileUser`, `adminUser`; alles andere liegt in der Datei des einzigen Nutzers.
- Das Kommentarfragment „vor den übrigen, damit parallele Ergänzungen am Ende nicht kollidieren“ entfällt.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- keine. Der Ausgabeordner von `npm run shots` ist relativ zum Repo-Root (Worktree: eine Ebene zu hoch beim Aufruf mit `../…` aus `frontend/`); kein Fehler, nur beim Aufruf beachten.

## Status je Roadmap-Punkt
- `W.49` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.49 Screenshot-Szenarien je Thema aufteilen · 2026-11-23 · 97a0a25`
