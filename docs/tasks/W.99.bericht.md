# Bericht W.99: Zurückwischen ohne Leerphase

> Branch `W.99-wischgeste` · Basis `7928458` · Stand `eaae65a` (+ Bericht) · 2026-11-27 · Dauer: 14:06 – 14:48 (42 min, davon Warten auf die Antwort 25 min) · Status: fertig (Gerätetest durch PO offen)

## Ergebnis
Die Annahme im Auftrag trifft nicht zu. `hasCachedRecipes` merkt sich den Cache schon (`knownRecipes`), also liest nur die Initialnavigation einer Seite IndexedDB. Ab dann steht die Startseite nach `popstate` im selben Task, nach weniger als 0,2 ms, ohne Frame dazwischen. Nach Freigabe (ANTWORT) ist deshalb `history.scrollRestoration = "manual"` auf `/` entfernt. Alle Einträge bleiben jetzt `auto`. Die Bildfolgen sind unverändert: Rückweg per Knopf und per Verlauf sowie die Wechsel zu Suche und Favoriten landen in einem Bild an der gemerkten Stelle. Ob die Leerphase nach der Wischgeste damit verschwindet, zeigt erst der Gerätetest. `manual` ist dafür der Hauptverdacht, das ist eine Annahme.

## Commits
- `972e9b4` test(frontend): Harness misst popstate bis Ansichtswechsel
- `53d6b5e` test(frontend): Guard entscheidet bei bekanntem Cache ohne Makrotask
- `e0d4e6b` docs(frontend): Navigation ohne Warten in Rule und Router-Kommentar
- `eaae65a` fix(frontend): scrollRestoration auf der Startseite wieder auto
- Bericht (dieser Commit)

## Verifikation
- `npm run lint:check` → ohne Befund (25 s)
- `npm run typecheck` → ohne Befund (16 s)
- `npm test` → 105 Dateien, 1587 Tests grün, Seed `1795787169360`, Dauer 12,75 s
- `npm run build` → erfolgreich (5 s)
- Neue bzw. geänderte Specs (`session.spec.ts`, `offlineCache.spec.ts`, `router/index.spec.ts`) 5× mit wechselnden Seeds: jeweils 81 grün.
- Gegenprobe Specs: Ohne Merker (`if (!knownRecipes)` entfernt) scheitern 2 Specs in `offlineCache.spec.ts`. In `session.spec.ts` prüft die Gegenprobe, dass eine Cache-Abfrage mit Makrotask den Guard warten lässt.
- Sichtprüfung über Bildfolgen im Harness (Chromium, iPhone 390 × 844). Messung `popstate` → Startseite im DOM (Feld `nav`, je 3 Läufe `rueckweg-verlauf`):

  | Build | Zeit | Frames dazwischen | erstes Bild |
  |---|---|---|---|
  | `main` (Merker, `manual`) | < 0,2 ms, selber Task | 0 | Startseite y=579 |
  | nachher (Merker, `auto`) | < 0,2 ms, selber Task | 0 | Startseite y=579 |
  | ohne Merker, `auto` (IndexedDB bei jeder Navigation) | 5,2–9,5 ms | 0 | Startseite y=579 |
  | Testbuild, Guard wartet 50 ms, `auto` | 59 ms | 3 | **Rezept bei y=579**, dann Startseite |
  | Testbuild, Guard wartet 50 ms, `manual` | 62 ms | 3 | Rezept bei y=0, dann Startseite |

  - `rueckweg-knopf`, `wechsel-suche`, `wechsel-favoriten`, `hinweg-rezept` (W.83: Rezept bei y=0) und `wechsel-editor` sind vorher und nachher gleich: Route, Seite, Bottom Nav und Position wechseln im selben Bild.
  - `wechsel-editor`: Beim Zurück zum Rezept rendert dieses in 2 von 4 Läufen ein Bild im Ladezustand (Höhe 844, y=0). Das kam auch vorher vor, die Einträge von Rezept und Editor waren schon immer `auto`. Es ist der eigene Ladeaufbau, kein Effekt von `scrollRestoration`.
  - **Erste Navigation mit IndexedDB-Wartezeit:** Beim Zurück gibt es sie im echten Ablauf nicht. Die erste Guard-Prüfung einer Seite ist immer die Initialnavigation, sie setzt den Merker. Nur ohne Cache wird bei jeder Navigation neu gelesen, `false` merkt sich der Merker nicht. In Chromium dauert die Lesung 5–10 ms, ohne Frame dazwischen. Erst ein künstlich langsamer Guard (50 ms) zeigt den W.88-Effekt mit `auto`: ein Bild des Rezepts an der Position der Startseite (`bildfolge-guard-50ms-auto.png`). Wie schnell IndexedDB am iPhone liest, ist nicht gemessen.
- Kontaktbögen: `docs/plans/W.99-wischgeste/` (vorher/nachher Rückweg per Verlauf und per Knopf, nachher Suche und Favoriten, Testbuild 50 ms mit `auto` und `manual`)
- Prüfzeit: ~1 min Verifikation, dazu ~8 min Bildfolgen und Testbuilds; größter Posten: die Bildfolgen (je Build ein `npm run build` plus Shots)
- Tests: +7 / −1. Neu: 4 in `offlineCache.spec.ts`, 2 in `session.spec.ts`, 1 in `router/index.spec.ts`. Entfernt: der Spec für `manual` in `router/index.spec.ts`. Suite vorher nicht gemessen, nachher 12,75 s. Langsamste: `useToast.spec.ts > Stapel (W.80)` 0,38 s. Der neue Router-Spec braucht 0,20 s, weil `navigate("/favorites")` den Chunk lädt.
- Prüfskripte: Messung `nav` im Harness, wiederholbar mit `npm run shots -- rueckweg-verlauf`. Die Skripte für Kontaktbogen und Auswertung (`sheet.mjs`, `summary.mjs`) und die Testbuilds liegen nur im Scratchpad.

## Struktur und Doku
- Gewachsene Dateien, neue Module, bewusste Duplikate: keine. `settlesWithoutMacrotask` steht als kleiner Helfer in zwei Specs (6 Zeilen). Ein gemeinsamer Test-Helfer lohnt bei zwei Stellen nicht.
- Rule `frontend.md` nachgetragen: Absatz „Scroll-Wiederherstellung des Browsers“ samt „Navigation ohne Warten“ und Grenze ersetzt den Absatz zu `manual`. Ebenso Rule `screenshots.md` (Feld `nav`) und der Kommentar in `router/index.ts`.

## Mitgenommen
- nichts

## Rückfragen
- Auftrag nach dem Befund (Merker vorhanden, 0 Frames) abschließen oder weiter nach der Ursache suchen? → Erweitern um den Versuch, `manual` zu entfernen, mit Bildfolgen. Wird ohne `manual` etwas sichtbar schlechter, bleibt `manual` und der Bericht begründet es. Merker beim Logout nicht zurücksetzen ist in Ordnung. Der Gerätetest bleibt. · Nutzer (über den Master)

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Punkt 1 (Merker) war schon umgesetzt (`knownRecipes` in `offlineCache.ts`, älter als W.99). Neu sind nur der Kommentar und die Specs.
- Der Merker wird beim Logout nicht zurückgesetzt, anders als im Auftrag vorgeschlagen. `clearUserData` lässt Liste und Details im Cache, die Antwort bliebe dieselbe. Ein Zurücksetzen kostete nur eine Lesung. Der Fallstrick aus dem Auftrag tritt nicht ein: Ohne Sitzung führt `ensureAuth` im Hintergrund zum Login (Spec „Cache bekannt → … Login folgt“). Das Verhalten nach dem Logout ist damit wie vor W.99.
- Erweitert per ANTWORT: `scrollRestoration = "manual"` auf `/` entfernt.

## Nachgetragen in Specs/Plänen
- `docs/plans/W.99-wischgeste/`: Kontaktbögen der Bildfolgen

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Gerätetest (PO, nach dem Deploy):** Am iPhone in der PWA und in Safari die Startseite scrollen, ein Rezept öffnen und per Wischgeste vom linken Rand zurück. Erwartet: keine Phase mit nur Hintergrund, die Startseite an der vorherigen Stelle. Zum Vergleich auch zurück per Pfeil. Achten auf einen kurzen Sprung des Rezepts vor dem Wechsel. Das wäre der W.88-Effekt, falls WebKit langsamer entscheidet als Chromium. Nicht erwartet, weil die Guards nach der Initialnavigation ohne Makrotask laufen.
- **Folgepunkt, falls die Leerphase bleibt** (Aufwand S): Gerätediagnose hinter einem Schalter (`?diag=1` bzw. localStorage). Sie zeichnet `popstate`, die ersten Frames (Ansicht, `scrollY`) sowie `pageshow`/`visibilitychange` auf und zeigt sie nach dem Zurück an. Dann ist am Gerät messbar, ob Safari `popstate` erst nach dem Entfernen des Standbilds auslöst oder ob die Seite unvollständig rendert.
- **Folgepunkt, falls die Leerphase bleibt:** `manual` wieder einführen, falls am Gerät ein Sprung des Rezepts zu sehen ist (siehe Grenze in der Rule).

## Status je Roadmap-Punkt
- `W.99` fertig (Gerätetest durch PO offen)

## Vorschlag Roadmap-Zeilen
`- [x] W.99 Zurückwischen ohne Leerphase (scrollRestoration auto, Guard ohne Makrotask belegt; Gerätetest offen) · 2026-11-27 · eaae65a`
