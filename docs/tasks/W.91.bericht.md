# Bericht W.91: Seitenwechsel ohne Überblendung

> Branch `W.91-ohne-ueberblendung` · Basis `d65e6c9` (HEAD-Basis `ec98def`, nur `docs(roadmap)`) · Stand `16cab36` · 2026-11-27 · Dauer: 11:36 – 11:59 (23 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Seiten wechseln sofort, ohne Überblendung. In allen Bildfolgen wechseln Route, sichtbare Seite, Bottom Nav und Scrollposition im selben Bild. Das gilt für Hinweg, Rückweg per Knopf und Verlauf, Startseite ↔ Suche/Favoriten und Rezept → Editor → zurück. `instantSwap` und `nextTick` beim Betreten der Startseite sind zurückgebaut. Leave-Guard, `scrollRestoration = "manual"` auf `/` und `scrollToTop` im Rezept bleiben, jeweils begründet.

## Commits
- `6e922fb` test(frontend): Bildfolgen für Suche, Favoriten und Editor
- `6bbdd5e` fix(frontend): Seitenwechsel ohne Überblendung
- `16cab36` docs(frontend): Seitenwechsel ohne Überblendung in Rules und Bildfolgen

## Workarounds: Entscheidung je Bildfolge (Punkt 2)
Jeder Workaround wurde einzeln weggelassen, neu gebaut und per Bildfolge gemessen (iPhone 390 × 844, Chromium).
- **Leave-Guard (`leftAt`) bleibt.** Ohne ihn landet die Rückkehr bei `scrollY 0` statt `579`, per Knopf und nach Suche → Startseite. `onDeactivated` läuft erst nach dem Einhängen der neuen Seite. Dann ist die Startseite schon aus dem Dokument, und das Rezept hat die Position auf 0 gesetzt.
- **`nextTick` in `HomeView.enter` entfällt.** Ohne ihn sind Rückweg per Knopf und Verlauf sowie Suche/Favoriten → Startseite in einem Bild bei 579. In `onActivated` steht die Startseite schon im Dokument.
- **`scrollToTop` in `Recipe.vue` bleibt.**
  - Ohne ihn beginnt das Rezept im Harness trotzdem oben, aber nur zufällig: Es rendert zuerst kurz mit 844 px (Ladezustand), und der Browser klemmt die Position.
  - Ein Rezept, das beim ersten Bild schon länger ist, behielte ohne Überblendung die Position der Startseite.
  - Kommentar neu begründet; der alte Grund (`out-in`) ist weggefallen.
- **`history.scrollRestoration = "manual"` auf `/` bleibt.**
  - Ohne die Umschaltung zeigte der Harness keinen Zwischenframe; Rückweg per Knopf und Verlauf landeten bei 579.
  - Der Browser stellt aber schon auf `popstate` her (belegt in W.88), bevor der Router die Navigation aufgelöst hat. `requireAuth` → `onNavigation` wartet auf `hasCachedRecipes()` (IndexedDB, eigener Task). In diesem Fenster kann ein Bild mit dem Rezept an Position 579 gemalt werden, auf langsamen Geräten wahrscheinlich.
  - Das Fenster ist aus dem Ablauf abgeleitet, nicht gemessen.
- **`useToastClearance("nav", showBottomNav)`:** keine Änderung nötig. Toast-Lage, Bottom Nav und `has-bottom-nav` folgen der Route jetzt im selben Durchlauf wie die Seite (Spec).

## Bildfolgen (Punkt 3)
Kontaktbögen in `docs/plans/W.91-seitenwechsel/bildfolge-{vorher,nachher}-<szenario>.png`:

| Weg | vorher | nachher |
|---|---|---|
| Hinweg Startseite → Rezept | 68 ms: Route gewechselt, Bottom Nav weg, Startseite rückt 579 → 543 und blendet ~180 ms aus, dann leere Fläche, dann blendet das Rezept ein (fertig nach 485 ms) | ein Wechsel bei 63–87 ms, Startseite samt Bottom Nav weg, Rezept bei `y 0` |
| Rückweg per Knopf / per Verlauf | schon seit W.88 ein Bild (579) | unverändert ein Bild (579), Desktop 1105 |
| Startseite ↔ Suche / Favoriten | je ~400 ms Aus- und Einblenden, Leerphase | je ein Bild, zurück bei 579 |
| Rezept → Editor → Schließen | je ~400 ms Aus- und Einblenden | je ein Bild |

- **W.79/W.83:** `home-rezept-oben` und `home-rezept-zurueck` (iPhone, Desktop) zeigen das Rezept oben und die Startseite an der gemerkten Stelle.
- **Befund:** Ohne Einblenden ist jetzt der eigene Ladeaufbau des Rezepts sichtbar. Hinweg:
  - 107 ms: Kopf ohne Bild und ohne Titel. Das Bild hat bis zum Laden keine Höhe, der Titel liegt absolut am unteren Bildrand und damit außerhalb.
  - 157 ms: Bild ohne Schritte.
  - ab 174 ms: vollständig.
  - Vorher lag das unter der Deckkraft 0–0,3 des Einblendens. Das ist kein Wechselfehler (Route, Nav und Position stimmen), siehe Folgepunkt.

## Verifikation
- `npm run lint:check` → 0 Fehler (31,8 s)
- `npm run typecheck` → 0 Fehler (23,3 s)
- `npm test` → 103 Dateien, 1565 Tests grün (Seed `1795776983300`, 61,3 s parallel zur Last). Ein zweiter ganzer Lauf mit JSON-Reporter war ebenfalls grün, Suite 20,2 s. `App.spec.ts` und `HomeView.spec.ts` zusätzlich viermal mit wechselnden Seeds grün.
- `npm run build` → ok (11,2 s)
- Sichtprüfung (Shot-Harness, Chromium):
  - Bildfolgen vorher/nachher: sechs Wege auf dem iPhone, Hinweg und Rückweg auch auf dem Desktop
  - Workaround-Varianten A–D
  - W.79/W.83-Szenarien
- Mutationsprobe: Mit wieder eingesetzter `<transition mode="out-in">` scheitert die neue App-Spec.
- Prüfzeit: ~2,5 min; größter Posten: `npm test`
- Tests: +2 / −1
  - neu: `App.spec.ts` „Seitenwechsel ohne Überblendung …“ (Ansicht, Bottom Nav, `has-bottom-nav`, `toasts-clear-nav` nach einem Tick, keine Transition)
  - neu: `HomeView.spec.ts` „Rückweg: an der gemerkten Position im selben Durchlauf …“
  - entfernt: `App.spec.ts` W.88 `instantSwap`
  - Suite vorher nicht gemessen, nachher 20,2 s
  - langsamste: `index.spec.ts > Eintrag der Startseite manual …` 0,98 s, `EditLeave.spec.ts > Speichern: speichert einmal …` 0,43 s
- Die Warnungen „Failed to resolve component: router-link“ im Testlauf stammen nicht aus den geänderten Specs; `App.spec.ts` allein zeigt keine.
- Prüfskripte:
  - Bildfolgen wiederholbar im Harness: `npm run shots -- hinweg-rezept|rueckweg-knopf|rueckweg-verlauf|wechsel-suche|wechsel-favoriten|wechsel-editor`
  - Kontaktbogen- und Auswertungsskript (`sheet.mjs`, `summary.mjs`) nur im Scratchpad

## Struktur und Doku
- Gewachsene Dateien, neue Module, bewusste Duplikate: keine. `App.vue` −30 Zeilen, `laden.ts` +51.
- Rules nachgetragen:
  - `.claude/rules/frontend.md`, Abschnitt „Startseite bleibt erhalten“: KeepAlive ohne Transition, „Seitenwechsel ohne Überblendung“ samt PO-Begründung und Fehlerklasse, Leave-Guard und `scrollRestoration` neu begründet, `nextTick` entfallen, „Rezept beginnt oben“ ohne `out-in`. Der offene Hinweis „Hinweg“ ist entfernt.
  - `.claude/rules/screenshots.md`: Szenarien `wechsel-*`.
- Die CLAUDE.md bleibt unberührt.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Bildfolgen nur in Chromium (wie W.87/W.88). WebKit wäre eine neue Abhängigkeit.

## Nachgetragen in Specs/Plänen
- `docs/plans/W.91-seitenwechsel/`:
  - Kontaktbögen `bildfolge-vorher|nachher-{hinweg-rezept,rueckweg-knopf,rueckweg-verlauf,wechsel-suche,wechsel-favoriten,wechsel-editor}.png`
  - `iphone|desktop-hell-home-rezept-oben|zurueck.png`
  - In den Nachher-Bögen von Rückweg und Wechseln sind Bilder nach dem Wechsel Hover-Übergänge unter dem Mauszeiger, kein Flackern.

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Gerätetest 12.10 (PO):**
  - iOS-Wischgeste zurück: Safari zeigt ein Standbild, danach soll die Startseite ohne Wiedererscheinen des Rezepts in einem Bild stehen.
  - Hinweg ohne Versatz.
  - Rückweg ohne Sprung des Rezepts (`scrollRestoration` in WebKit weiter unbestätigt).
  - Direkter Einstieg (Deep-Link, Neuladen, PWA-Neustart) unverändert.
- **Folgepunkt (S): Rezeptkopf ohne Aufbau beim Öffnen.** Bildfläche in `RecipeHeader` vor dem Laden reservieren (etwa `aspect-ratio` mit `object-fit: cover`, Gestaltungsentscheidung zum Zuschnitt), damit Titel und Inhalt nicht nachrutschen. Optional Zutaten und Schritte aus dem Detail-Cache schon im ersten Bild. Sichtbar seit dem Wegfall des Einblendens (`bildfolge-nachher-hinweg-rezept.png`, 107 → 174 ms).

## Status je Roadmap-Punkt
- `W.91` fertig (Gerätetest in 12.10)

## Vorschlag Roadmap-Zeilen
`- [x] W.91 Seitenwechsel ohne Überblendung · 2026-11-27 · 16cab36`
