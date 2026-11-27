# Auftrag W.91: Seitenwechsel ohne Überblendung

> Erstellt 2026-11-27 vom Master, neu geschnitten nach PO-Entscheidung · Roadmap: `ROADMAP.md` Punkt W.91 · Basis: `main@d65e6c9` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Seiten wechseln sofort, ohne Überblendung. Zu jedem Zeitpunkt passen Route, sichtbare Seite, Bottom Nav, Toast-Lage und Scrollposition zusammen. Damit entfällt die Fehlerklasse aus W.79, W.80, W.81, W.83, W.88 und W.91. Workarounds, die nur der Überblendung wegen existieren, werden zurückgebaut.

## Hintergrund
- **Befund W.91** (Bericht W.87, Bildfolge `docs/plans/W.87-laden/bildfolge-nachher-hinweg.png`): `showBottomNav` folgt der Zielroute. Beim Hinweg verschwinden Bottom Nav und Abstand, während durch `out-in` noch die Startseite ausblendet. Sie rückt dabei 36 px hoch.
- **Ursache der Fehlerklasse:** `<transition name="page" mode="out-in">` in `App.vue`. Zwischen Routenwechsel und Einhängen der neuen Seite zeigen Router (und damit alles, was an `route` hängt), Browser-Scroll und sichtbare Seite verschiedene Stände.
- **PO-Entscheidung 2026-11-27:** Option (a), Überblendung entfernen, Workarounds zurückbauen. Eine spätere Animation, etwa per View Transitions API, wäre ein eigener Punkt.

## Erst lesen
- Bericht `docs/tasks/W.87.bericht.md` (W.88: Befund, Bildfolgen, Behebung)
- Rule `.claude/rules/frontend.md`: „Startseite bleibt erhalten“ (W.79), Rückweg zur Startseite (W.88), Scrollen beim Öffnen (W.83), Toast-Lage (W.80)
- Rule `.claude/rules/screenshots.md`: Bildfolgen (`frames`, `historyBack`)
- Code: `App.vue` (Transition `page`, `instantSwap`, CSS `.page-*`), `router/index.ts` (`afterEach` mit `scrollRestoration`), `views/HomeView.vue` (`onBeforeRouteLeave`/`leftAt`, `enter` mit `nextTick`), `views/Recipe.vue` (`scrollToTop`)

## Auftrag
1. **Überblendung entfernen:** Die `<transition>` um die Router-Ansicht samt CSS `.page-*` und `instantSwap` fällt weg. `KeepAlive` für die Startseite bleibt (W.79). Andere Übergänge (Sheets, Toasts, Menüs) bleiben unberührt.
2. **Workarounds prüfen und zurückbauen:** Für jeden der folgenden einzeln per Bildfolge entscheiden, ob er ohne Überblendung noch nötig ist. Was nicht mehr nötig ist, kommt raus; was bleibt, wird begründet.
   - `history.scrollRestoration` „manual“ auf `/` (W.88). Achtung: Der Browser scrollt beim `popstate` möglicherweise noch, bevor der Router die Startseite rendert. Dann bleibt es nötig.
   - Scrollposition im Leave-Guard (`leftAt`) statt beim Deaktivieren
   - `nextTick` vor `scrollTo` in `HomeView.enter`
   - `scrollToTop` in `Recipe.vue` (W.83)
   - `useToastClearance("nav", showBottomNav)`: stimmt ohne Überblendung von selbst
3. **Beleg per Bildfolge vorher und nachher:**
   - Hinweg Startseite → Rezept: kein Versatz, Bottom Nav weg mit der Startseite
   - Rückweg per Knopf und per Verlauf: in einem Bild an der gemerkten Stelle
   - zusätzlich Startseite ↔ Suche/Favoriten, Rezept → Editor → zurück
   - Szenarien `npm run shots -- hinweg-rezept|rueckweg-knopf|rueckweg-verlauf` und die aus W.79 und W.83
4. **Specs:** Bestehende Specs zu `instantSwap` und Transition anpassen bzw. entfernen. Neu: Route, Bottom Nav und Toast-Lage stimmen unmittelbar nach dem Wechsel. Rückweg landet an der gemerkten Position. Rezept beginnt oben. Keine Assertions abschwächen, die weiter gelten.
5. **Doku:** Rule `frontend.md`: Abschnitte zum Seitenwechsel bzw. Rückweg auf den neuen Stand, keine Überblendung mehr samt Begründung (PO). Veraltete Hinweise auf `out-in` entfernen.

## Nicht in diesem Auftrag
- Neue Animationen (View Transitions)
- Gestaltung der Bottom Nav

## Entscheidungen, die ich treffe
- keine. Option (a) ist entschieden.

## Fallstricke
- **`KeepAlive`:** `onActivated` und `onDeactivated` feuern ohne Transition in anderer zeitlicher Lage. Die Scrollposition der Startseite muss vor dem Verlassen gesichert werden, bevor das Rezept die Dokumenthöhe ändert.
- **Direkter Einstieg** (Deep-Link, Neuladen, Neustart der PWA) unverändert korrekt.
- **iOS-Wischgeste:** Safari zeigt beim Zurückwischen ein Standbild. Nur im Gerätetest 12.10 prüfbar, im Bericht nennen.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- Keine Überblendung zwischen Seiten, keine Zwischenbilder mit falscher Bottom Nav oder Scrollposition (Bildfolgen vorher/nachher)
- Nicht mehr nötige Workarounds zurückgebaut, verbleibende begründet
- Specs, Rule aktualisiert
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
