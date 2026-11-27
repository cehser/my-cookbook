# Auftrag W.95: Suche, Favoriten und Profil beginnen oben

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkt W.95 · Basis: `main@<Merge von W.100>` · Aufwand: XS · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Wer über die Bottom Nav zu Suche, Favoriten oder Profil wechselt, sieht die Seite von oben. Zurück und Vor im Verlauf stellen die Position wie bisher wieder her.

## Befund (Prüfung W.91)
- Suche, Favoriten und Profil liegen nicht in `KeepAlive` und setzen keine Scrollposition (`views/SearchView.vue`, `FavoritesView.vue`, `ProfileView.vue`). Der Router hat kein `scrollBehavior`. Nach einem `push` bleibt deshalb `window.scrollY` der Startseite stehen, und der Browser kürzt nur, wenn die Seite kürzer ist.
- Mit leerer Favoritenliste fällt das nicht auf, mit langer Liste bzw. vielen Suchtreffern schon. Das war schon vor W.91 so.
- Rezeptansicht (`scrollToTop`, W.83) und Startseite (eigene Wiederherstellung, W.79) regeln das selbst.

## Erst lesen
- Rule `.claude/rules/frontend.md`: Seitenwechsel ohne Überblendung (W.91), Scroll-Wiederherstellung `auto` (W.99), Startseite bleibt erhalten (W.79), Rezept beginnt oben (W.83)
- Rule `.claude/rules/screenshots.md`: Bildfolgen (`wechsel-suche`, `wechsel-favoriten`, Feld `nav`)
- Code: `router/index.ts`, `components/layout/BottomNav.vue`, die drei Views

## Auftrag
1. **Neue Navigation → oben, Verlauf → Browser:** Bei `push`/`replace` auf Suche, Favoriten bzw. Profil steht die Seite oben, ohne Animation (W.81) und ohne sichtbares Zwischenbild an der alten Position. Bei Zurück/Vor (`popstate`) bleibt die Wiederherstellung des Browsers (`auto`, W.99) unangetastet.
   - Lösung wählen und begründen: zentral (z. B. `scrollBehavior` im Router, das bei `savedPosition` nichts tut und die Startseite und das Rezept ausnimmt) oder je View wie `scrollToTop` in `Recipe.vue`. Das Zusammenspiel mit der eigenen Wiederherstellung der Startseite (Leave-Guard, `enter`) und mit `scrollToTop` im Rezept darf sich nicht ändern.
2. **Beleg per Bildfolge:** Startseite gescrollt → Favoriten bzw. Suche per Bottom Nav: erstes Bild oben. Für Favoriten mit langer Liste (Harness-Daten entsprechend). Zurück zur Startseite: gemerkte Stelle wie bisher. Rückweg Rezept → Startseite (`rueckweg-knopf`, `rueckweg-verlauf`) unverändert.
3. **Specs:** neue Navigation → oben; `popstate` → keine eigene Scrollsetzung; Startseite und Rezept unverändert. Gegenprobe.
4. **Doku:** Rule `frontend.md`, Abschnitt Seitenwechsel bzw. Scrollen.

## Nicht in diesem Auftrag
- Diagnosemodus, Abstand oben (W.100/W.101)

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **`scrollBehavior` und vue-router:** Mit gesetztem `scrollBehavior` stellt vue-router selbst `history.scrollRestoration` auf `manual` (Prüfer W.91: `vue-router.js` ~1039). Das würde W.99 rückgängig machen. Prüfen und entweder ohne `scrollBehavior` lösen oder die Folgen belegen.
- **W.100** ändert Abstände bzw. ggf. `App.vue` und Views. Dieser Auftrag startet nach dessen Merge.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- Tabs per Bottom Nav beginnen oben, Verlauf unverändert (Bildfolgen), W.79/W.83/W.99 unverändert
- Specs mit Gegenprobe
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
