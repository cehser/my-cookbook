# Bericht W.102: Startseite beim ersten Betreten, Ausreißer im Löschtest

> Branch `W.102-startseite-loeschtest` · Basis `9ec9775` (HEAD-Start `28b057e`, nur `docs(roadmap)` dazwischen) · Stand `021e6f2` (vor dem Bericht) · 2026-11-27/28 · Dauer: 23:36 – 00:06 (30 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
**W.102:** Wer per neuer Navigation (Bottom Nav, `push`/`replace`) zur Startseite wechselt, sieht sie an der gemerkten Stelle bzw. oben, nicht mehr an der Position der vorigen Seite. Zurück/Vor und Start bzw. Neuladen bleiben unverändert.
**W.103:** Ursache des Ausreißers ist die echte Uhr: Der Test prüfte die Toast-Dauer `dueAt - Date.now()` mit 100 ms Toleranz, `dueAt` entsteht im Mock vor Mount, Menü und Klick. Unter Last vergingen mehr als 100 ms (Fund: `expected 4885 to be greater than 4900`). Jetzt steht die Uhr, die Dauer wird exakt geprüft.

**Lösung W.102 (Router, Mechanismus aus W.95):** Route `/` bekommt `meta.startsAtTop`. Bei neuer Navigation setzt der Router im `afterEach` auf 0, danach setzt `HomeView.enter()` bei der Aktivierung eine gemerkte Position > 0 im selben Task (kein Bild bei 0, belegt in `wechsel-favoriten-lang`). Zurück/Vor erkennt der Router schon (`routerHistory.listen`), beim Start (`START_LOCATION`) setzt er nichts. **Warum nicht in `enter`:** `enter` kennt die Art der Navigation nicht. Die Erkennung von Zurück/Vor bzw. Start gibt es nur im Router, sie hätte nach außen gereicht oder ein zweites Mal gebaut werden müssen. `enter` bleibt wie bisher (nur > 0). Dadurch deckt der Fix auch den zweiten Fall ab: Wird die Startseite ganz oben verlassen (Merker 0), übernahm sie beim nächsten Betreten ebenfalls die fremde Position.

## Commits
- `e264f67` fix(frontend): Startseite ohne gemerkte Position beginnt oben
- `380397a` test(frontend): Bildfolgen Start auf Favoriten und Neuladen der Startseite
- `39c83e2` test(frontend): Löschtest mit stehender Uhr statt Toleranz
- `021e6f2` docs(frontend): Startseite oben und Löschtest-Ursache in den Rules

## Verifikation
- `npm run lint:check` → grün (27 s)
- `npm run typecheck` → grün (20 s)
- `npm test` → 108 Dateien, 1613 Tests grün, Seed `1795820618682`, 16,6 s
- `npm run build` → grün (8 s)
- **W.102, Specs mit Gegenprobe** (`router/index.spec.ts`): `startsAtTop` an `/` aus → „Startseite per push → oben“ und die Routenliste rot. Pop-Erkennung aus → „Startseite per Zurück“ und „Zurück/Vor (popstate)“ rot. Danach wieder grün.
- **W.102, Bildfolgen** (Harness, iPhone hell, `scrollY` je Frame aus `-frames.json`):
  - `start-favoriten` (neu): vorher Favoriten 549 → Startseite **549**, nachher Favoriten 549 → Startseite **0** im ersten Bild der Startseite, kein Zwischenbild.
  - `wechsel-favoriten-lang`: Startseite 595 → Favoriten 0 → Startseite 595, kein Bild bei 0 auf der Startseite (unverändert).
  - `rueckweg-knopf`: Rezept 0 → Startseite 595, Ansicht im Frame des `popstate`. `rueckweg-verlauf`: ebenso (unverändert).
  - `verlauf-favoriten`: Favoriten 549 → Startseite 595 → Zurück: Favoriten 549 (unverändert).
  - Kontaktbögen in `docs/plans/W.102-startseite-oben/`.
- **Neuladen auf `/`** (Auftrag 1, neue Szenarien mit Harness-Schritt `{ reload: true }`):
  - `neuladen-start`: ohne Merker gescrollt auf 595 → nach Neuladen 595, der Browser stellt her (`auto`). Vorher und nachher gleich: Der Router setzt beim Start nichts.
  - `neuladen-start-gemerkt`: Merker 300 in localStorage (`my-cookbook-ui-state`), gescrollt auf 595 → nach Neuladen **300**. Vorher und nachher gleich. `restoreUIState` in `onMounted` lädt den Merker, `enter()` setzt ihn und überstimmt damit die Wiederherstellung des Browsers. Das Verhalten bestand schon vorher und ist hier unverändert, siehe „Offen“.
- **W.103, Reproduktion:** 12 volle Suiten in Serie (geplant 20, abgebrochen, weil die Läufe meinen Arbeitsbaum mitten in den W.102-Gegenproben prüften; die roten Läufe 9 und 12 kamen von diesen Gegenproben und sind ungültig). Lauf 6 rot, Seed `1795819303847`: `AssertionError: expected 4885 to be greater than 4900`. Mit diesem Seed 3 volle Suiten grün, also zeitabhängig und nicht reihenfolgeabhängig. **Deterministisch nachgestellt** mit einer Busy-Wait von 150 ms im `push`-Mock (Lastspitze wie unter der Suite): vorher rot (`expected 4835 to be greater than 4900`), nach der Behebung mit derselben Busy-Wait grün. Die Busy-Wait ist nicht eingecheckt.
- **W.103, Beleg nach der Behebung:** 30 Läufe der Datei mit wechselnden Seeds, alle grün, parallel zu 10 vollen Suiten in Serie, ebenfalls alle grün (1613 Tests je Lauf, 20–66 s unter der Doppellast).
- **Weitere betroffene Tests:** In den Specs gibt es keine weitere zeitabhängige Prüfung mit Toleranz. `dueAt` im Mock steht nur noch in `pendingUpdates.spec.ts:565` (+60 s, kein Vergleich der Dauer) und `pendingFavorites.spec.ts:299` (in der Vergangenheit), beide unkritisch.
- Prüfzeit: ~2 min Verifikation, ~8 min Bildfolgen samt zwei Builds, ~15 min Serienläufe (im Hintergrund); größter Posten: Serienläufe
- Tests: +4 / −1 (`router/index.spec.ts` 16 → 19: ein Test aufgeteilt und erweitert; `HomeView.spec.ts` +1). Suite vorher 20–40 s in der Serie (ohne Last ~21 s), nachher 16,6 s; langsamste Tests nicht erfasst (Vitest ohne Durations-Reporter im Projekt)
- Prüfskripte: Szenarien wiederholbar in `frontend/scripts/shots/scenarios/laden.ts`; Serien- und Kontaktbogen-Skript nur im Scratchpad

## Struktur und Doku
- Gewachsene Dateien, neue Module, Duplikate: keine (`router/index.ts` +9 Zeilen, Kommentare)
- Rules: nachgetragen in `.claude/rules/frontend.md` (Startseite ohne gemerkte Position oben, Merker über Sitzungen und beim Neuladen, Aussage „Startseite bekommt kein `startsAtTop`“ korrigiert, Testfalle „Echte Uhr mit Toleranz“) und `.claude/rules/screenshots.md` (Schritt `reload`, neue Szenarien)

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Reproduktion mit 12 statt 20 Suiten. Der Fund kam in Lauf 6, danach habe ich die Serie abgebrochen (Grund siehe Verifikation). Die Ursache ist deterministisch nachgestellt und belegt.
- „Seed rot → grün“ nicht als Seed-Beleg möglich: Mit dem Seed war der Fehler schon vor der Behebung nicht reproduzierbar (zeitabhängig). Ersatzbeleg ist die Busy-Wait, die vor der Behebung rot und danach grün ist.

## Nachgetragen in Specs/Plänen
- `docs/plans/W.102-startseite-oben/`: Kontaktbögen `start-favoriten` vorher/nachher, `wechsel-favoriten-lang` und `rueckweg-verlauf` nachher

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Neuladen mit gemerkter Position:** Mit einem Merker > 0 aus localStorage überstimmt `enter()` beim Neuladen auf `/` die Wiederherstellung des Browsers. Der Merker stammt vom letzten Verlassen der Startseite, nicht vom Stand beim Neuladen (Harness: 595 → 300). Das Verhalten bestand schon vorher. Möglicher Fix: `enter()` setzt den Merker beim Start nicht, oder der Merker wird nur je Sitzung gehalten (`sessionStorage`). Das ist eine fachliche Entscheidung, weil damit auch das erste Betreten nach einem Kaltstart auf einer anderen Seite die alte Position verlöre. Aufwand XS–S.
- Die Hervorhebung der Bottom Nav wechselt etwa 3–4 Frames nach der Seite (sichtbar in beiden Kontaktbögen `start-favoriten`, vorbestehend, vermutlich ein CSS-Übergang, nicht geprüft). Nur bei Bedarf, Aufwand XS.

## Status je Roadmap-Punkt
- `W.102` fertig
- `W.103` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.102 Startseite beim ersten Betreten an gemerkter Stelle bzw. oben · 2026-11-28 · <sha nach Merge>`
`- [x] W.103 Ausreißer im Löschtest (echte Uhr) behoben · 2026-11-28 · <sha nach Merge>`
