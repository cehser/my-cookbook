# Bericht W.95: Suche, Favoriten und Profil beginnen oben

> Branch `W.95-tabs-oben` · Basis `5868bc4` (HEAD-Start `840db14`, nur `docs(roadmap)` dazwischen) · Stand `e5cedcc` (vor dem Bericht) · 2026-11-27 · Dauer: 17:17 – 17:33 (16 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Wer per Bottom Nav (oder sonst per `push`/`replace`) zu Suche, Favoriten oder Profil wechselt, sieht die Seite von oben, ohne Zwischenbild an der alten Position. Zurück/Vor überlässt die Position weiter dem Browser (`auto`, W.99). Startseite (W.79/W.88) und Rezept (W.83) sind unverändert.

**Lösung (zentral, ohne `scrollBehavior`):** Routen mit `meta.startsAtTop` (Favorites, Search, Settings) scrollen im `afterEach` des Routers auf 0, vor dem Einhängen der neuen Seite im selben Task. Zurück/Vor erkennt `routerHistory.listen` (öffentliche API von `createWebHistory`): Der Listener läuft synchron im `popstate`-Handler, vor den Guards (Mikrotasks); das erste `beforeEach` danach merkt sich das Ziel in einem `WeakSet`. Ausgenommen: Start (Neuladen stellt der Browser her), gleiche Route (Query/Hash), gescheiterte Navigation.
**Warum nicht `scrollBehavior`:** vue-router 5.5.1 setzt damit in `createRouter` `history.scrollRestoration = "manual"` (`dist/vue-router.js:1039`), das machte W.99 rückgängig. **Warum nicht je View:** Eine View kennt die Art der Navigation nicht; die Erkennung bräuchte es ohnehin zentral, drei Kopien von `scrollToTop` kämen dazu.

## Commits
- `779246e` feat(frontend): Suche, Favoriten und Profil beginnen oben
- `451265a` test(frontend): Bildfolgen für Favoriten mit langer Liste und Verlauf
- `a2a9565` docs(frontend): Bildfolgen W.95 vorher/nachher
- `e5cedcc` docs(frontend): Tabs beginnen oben in den Rules
- (dieser Bericht) docs(frontend): Bericht W.95

## Verifikation
- `npm run lint:check` → grün (34 s)
- `npm run typecheck` → grün (24 s)
- `npm test` → 108 Dateien, 1609 Tests grün, Seed `1795797147598`, 31,2 s
- `npm run build` → grün (9 s)
- Gegenprobe Specs: Pop-Erkennung aus → „Zurück/Vor (popstate)“ rot; Scrollen aus → 5 Tests rot (3× push, replace, push nach Pop). Danach wieder grün.
- Sichtprüfung per Bildfolgen (Harness, iPhone hell, Feld `nav` und `scrollY` je Frame), Kontaktbögen in `docs/plans/W.95-tabs-oben/`:
  - `wechsel-favoriten-lang` vorher (Router von `840db14`): Favoriten erscheinen bei y=549 (gekürzte Position der Startseite 595). Nachher: erstes Bild der Favoriten bei y=0, kein Frame dazwischen; zurück per Bottom Nav Startseite bei 595 (gemerkte Stelle).
  - `wechsel-suche`, `wechsel-favoriten` nachher: Ziel bei y=0, Rückkehr bei 595.
  - `verlauf-favoriten`: Favoriten bei 549 → Startseite 595 → Zurück im Verlauf: Favoriten bei 549 (Browser stellt her), `popstate` und neue Ansicht im selben Frame.
  - `rueckweg-knopf`, `rueckweg-verlauf`: Startseite bei 595, neue Ansicht im Frame des `popstate` (wie W.99).
- Prüfzeit: ~2 min Verifikation, ~4 min Bildfolgen; größter Posten: Lint bzw. zwei Builds (vorher/nachher)
- Tests: +8 / −0 (`router/index.spec.ts` 8 → 16); Suite vorher nicht gemessen, nachher 31,2 s; Router-Spec 1,4–2,4 s
- Prüfskripte: Szenarien wiederholbar in `frontend/scripts/shots/scenarios/laden.ts`; Kontaktbogen-Skript nur Scratchpad

## Struktur und Doku
- Gewachsene Dateien, neue Module, Duplikate: keine (`router/index.ts` +36 Zeilen)
- Rules: nachgetragen in `.claude/rules/frontend.md` (Abschnitt „Rezept beginnt oben“ → „Suche, Favoriten und Profil beginnen oben“, alte Aussage „Suche und Favoriten behalten die Wiederherstellung des Browsers“ ersetzt) und `.claude/rules/screenshots.md` (neue Szenarien). Kommentar in `Recipe.vue` angepasst.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- keine. Suche mit vielen Treffern nicht eigens als Bildfolge: Die Suche ohne Eingabe ist kürzer als der Viewport; der Mechanismus ist für alle drei Routen derselbe (Specs je Route, Bildfolge mit langer Favoritenliste).

## Nachgetragen in Specs/Plänen
- `docs/plans/W.95-tabs-oben/`: Kontaktbögen vorher/nachher

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Startseite übernimmt beim ersten Betreten fremde Position** (vorbestehend, Beleg `verlauf-favoriten` erste Version: Start auf `/favorites`, gescrollt auf 549, dann Home per Bottom Nav → Home bei 549). `HomeView.enter()` scrollt nur bei gemerkter Position > 0. Fix wäre XS (immer setzen bzw. bei 0 nach oben), berührt aber W.79/W.88, deshalb nicht mitgenommen. Aufwand XS.
- Favoriten und Suche werden beim Zurück neu gemountet, Kartenbilder blenden erneut ein (sichtbar in `bildfolge-verlauf-favoriten-nachher.png`). Vorbestehend, nur bei Bedarf (KeepAlive bewusst nur Startseite).
- Grenze der Pop-Erkennung: Bricht ein Leave-Guard eine Zurück-Navigation ab (Editor „Bleiben“), bleibt die Kennung bis zum nächsten `beforeEach` stehen; die nächste Navigation gälte dann als Verlauf (kein Scrollen). Vom Editor führt kein direkter Weg zu den drei Tabs; kein Handlungsbedarf, nur notiert.

## Status je Roadmap-Punkt
- `W.95` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.95 Suche, Favoriten und Profil beginnen oben · 2026-11-27 · <sha nach Merge>`
