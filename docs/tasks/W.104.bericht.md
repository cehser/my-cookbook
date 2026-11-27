# Bericht W.104: Brauner Balken nach der Wischgeste (Versuch)

> Branch `W.104-balken` · Basis `9eef9f1` (main@d14c61a + docs(roadmap)) · Stand siehe Commits · 2026-11-28 · Dauer: 00:29 – 00:49 (20 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Stufe 1 ist umgesetzt: Beim Zurück/Vor aus der Rezeptansicht blendet der Listener der Router-History (`routerHistory.listen`, synchron im `popstate`, vor den Guards) die `.view-header` sofort per `visibility: hidden` aus. Pfeil, Editor und andere Wege bleiben unverändert. Scheitert die Navigation, ist die Kopfleiste wieder sichtbar. Stufe 2 (`position: static` zusätzlich) lässt sich als Schalter im Diagnose-Abschnitt einschalten, Vorgabe aus. Die Diagnose vermerkt je Rückweg, ob und wann ausgeblendet wurde und welche Variante aktiv ist. Ob die Annahme stimmt, zeigt nur das Gerät.

## Gerätetest (PO)
1. Nach dem Deploy: Profil → Diagnose → „Diagnosemodus“ an.
2. Rezept öffnen, zur Startseite zurückwischen. Achten: Blitzt der braune Balken noch?
3. Profil → Aufzeichnung kopieren. Im neuesten Eintrag (`trigger: "popstate"`) steht `"headerHide":{"variant":"stufe1","t":<ms>}`. Ist `t` gesetzt (typisch < 1 ms), hat Stufe 1 gegriffen; im `popstate`-Ereignis steht dann `header.hidden: true`. `t: null` hieße: nicht ausgeblendet (Fehler, bitte melden).
4. Balken weg → Versuch bestätigt, Diagnosemodus wieder aus.
5. Balken bleibt → Schalter „Kopfleiste beim Zurück lösen (Stufe 2)“ an, Schritte 2–3 wiederholen (`variant: "stufe2"`).
6. Bleibt er auch mit Stufe 2: Annahme widerlegt, Versuch beenden (Rückbau von Klassen und Schalter als eigener Punkt).

## Commits
- `014886a` feat(frontend): Kopfleiste beim Zurück vom Rezept sofort ausblenden
- `7fe587b` docs(frontend): Versuch Kopfleiste beim Zurück in den Rules
- (dieser Bericht) docs(frontend): Bericht W.104

## Verifikation
- `npm run lint:check` → 0 Fehler
- `npm run typecheck` → ok
- `npm test` → 108 Dateien, 1622 Tests grün (Seed 1795823150127, 29,9 s); zweiter Vollauf mit JSON-Reporter ebenfalls 1622/1622
- `npm run build` → ok
- Gegenprobe: Ausblenden im Router auskommentiert → 5 von 7 neuen Router-Specs rot (die Pfeil- und Fremdseiten-Specs bleiben grün, erwartet); Wiederherstellen im `afterEach` auskommentiert → „abort“ und „Rezept → Rezept“ rot. Diagnose-Spec prüft `t` gesetzt bzw. `null` in einem Test.
- Bildfolgen `rueckweg-knopf`, `rueckweg-verlauf`, `hinweg-rezept` (iPhone hell) auf Basis und Stand erzeugt und verglichen (`-frames.json`): Endzustand gleich (Startseite bei `scrollY` 595 bzw. Rezept bei 0), `popstate` und neue Ansicht weiter im selben Frame, kein Bild zeigt das Rezept ohne Kopfleiste (Rückweg per Verlauf: f00 Rezept mit Kopfleiste vor dem Zurück, f01 Startseite). Bildanzahl schwankt laufbedingt (Screencast-Start, Hover), nicht durch die Änderung. Nur Scratchpad, nicht eingecheckt.
- Sichtprüfung: Bildfolgen wie oben; der Effekt selbst ist in Chromium nicht sichtbar.
- Prüfzeit: ~6 min; größter Posten: zwei Builds plus Bildfolgen für den Vorher-Nachher-Vergleich
- Tests: +9 / −0; Suite vorher 1613 Tests 35,6 s, nachher 1622 Tests 29,9 s (Schwankung der Maschine); langsamste: `router/index.spec.ts > innerhalb derselben Seite (Query) → keine Scrollsetzung` 1,4 s (erster Test nach Router-Import), `useToast.spec.ts > zeigt die Meldung an und blendet sie nach 5 s aus` 1,1 s
- Ausreißer: Der allererste gezielte Lauf direkt nach `npm ci` (kalter Transform-Cache) ließ `router/index.spec.ts > Scroll-Wiederherstellung (W.99)` nach 5 s abbrechen (Lazy-Import von `FavoritesView` kalt) und danach „gescheiterte Navigation (throw)“ scheitern (Nachläufer der abgebrochenen Navigation). Nicht reproduzierbar: 30 Seeds der Datei einzeln, 12 Seeds zusammen mit `DiagnosticsPanel.spec.ts` und zwei Volläufe grün.
- Prüfskripte: nur Scratchpad

## Struktur und Doku
- Neues Modul `frontend/src/js/leaveHeader.ts` (88 Zeilen, statisch im Router, ohne Abhängigkeiten außer `testReset`). `diagnostics.ts` wächst um ~35 Zeilen. Keine Duplikate.
- Rule `.claude/rules/frontend.md`: neuer Punkt „Kopfleiste beim Zurück aus“ (Versuch, Annahme, Prüfung am Gerät). Übrige Aussagen stimmen noch.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Stufe 2 ist nicht nur beschrieben, sondern als Schalter umgesetzt (klein: eine Zusatzklasse, ein Schalter im vorhandenen Diagnose-Abschnitt). Der Schalter gilt unabhängig vom Diagnosemodus, damit der PO mit Stufe 2 auch ohne Aufzeichnung wischen kann.
- Die Klasse wird nicht nur bei gescheiterter Navigation zurückgenommen, sondern auch bei Rezept → Rezept per Verlauf (gleiche Komponente, die Kopfleiste bleibt im DOM und gehört zum Ziel) und bei Navigationsfehlern (`onError`).

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- Nach dem Gerätetest: bestätigt → Diagnose-Schalter Stufe 2 entfernen (XS); widerlegt → Rückbau von `leaveHeader.ts`, Klassen und Schalter (XS), weitere Diagnose nur mit neuer Annahme.

## Status je Roadmap-Punkt
- `W.104` fertig (Gerätetest durch den PO offen)

## Vorschlag Roadmap-Zeilen
`- [x] W.104 Brauner Balken nach der Wischgeste (Versuch, Stufe 1 + Schalter Stufe 2; Gerätetest offen) · 2026-11-28 · 7fe587b`
