# Auftrag W.104: Brauner Balken nach der Wischgeste (Versuch)

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkt W.104 · Basis: `main@<Merge von W.102>` · Aufwand: XS · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Nach der iOS-Wischgeste Rezept → Startseite blitzt kein brauner Balken mehr oben auf. Der Auftrag ist ein Versuch: Er prüft eine Annahme. Ob sie stimmt, zeigt nur das Gerät.

## Befund (PO am iPhone, iOS 27.2.1, PWA; Diagnose W.101)
- Nach dem Wischen steht die Startseite schon. Dann blitzt oben kurz ein brauner Balken auf (Farbe der Kopfleiste der Rezeptansicht, `.view-header`, `--color-chrome`) und verschwindet sofort. Beim Pfeil passiert das nicht.
- Diagnose (zwei Rückwege per Geste):
  - `popstate` t=0, im DOM noch das Rezept mit Kopfleiste (0–48 px)
  - t=9–15 ms: Startseite eingehängt, Kopfleiste aus dem DOM, `scrollY` richtig
  - erster `requestAnimationFrame` erst bei t≈400 ms: So lange zeichnet Safari die Seite nicht (Gesten-Animation)
- Der Balken erscheint also, wenn Safari die echte Seite wieder zeichnet. Da ist die Kopfleiste seit ~385 ms nicht mehr im DOM.
- **Annahme (Master, nicht belegt):** WebKit zeigt im ersten Frame nach der Geste noch die eigene Compositing-Ebene der oben haftenden Kopfleiste (`position: sticky`, `z-index: 1030`), bevor der neue Ebenenbaum greift.

## Erst lesen
- Berichte `docs/tasks/W.99.bericht.md`, `docs/tasks/W.100.bericht.md` (Diagnose, Feld `header`)
- Rule `.claude/rules/frontend.md`: Seitenwechsel ohne Überblendung (W.91), Scroll-Wiederherstellung (W.99), Tabs beginnen oben (W.95), Gerätediagnose (W.101)
- Code: `App.vue` (`.view-header`), `views/Recipe.vue`, `router/index.ts` (`routerHistory.listen`, W.95), `js/diagnostics.ts`

## Auftrag
1. **Stufe 1:** Beim Zurück/Vor (`popstate`, Erkennung wie W.95 über `routerHistory.listen`, synchron vor den Guards) die `.view-header` der verlassenen Rezeptansicht sofort unsichtbar schalten (`visibility: hidden` bzw. Klasse), noch bevor der Router wechselt. Nur beim Verlassen per Verlauf; Pfeil, Editor und andere Wege unverändert. Kein Zustand bleibt hängen, falls die Navigation scheitert (Leave-Guard „Bleiben“): dann wieder sichtbar.
2. **Stufe 2, nur als vorbereiteter Schalter, nicht aktiv:** Falls Stufe 1 am Gerät nicht reicht, soll sich ohne neuen Auftrag eine zweite Variante einschalten lassen, z. B. über den Diagnosemodus: Kopfleiste beim Verlassen zusätzlich aus der Compositing-Ebene nehmen (`position: static` statt `sticky`). Umsetzen nur, wenn klein; sonst im Bericht beschreiben.
3. **Diagnose ergänzen:** Im Eintrag eines Rückwegs festhalten, ob Stufe 1 gegriffen hat (Zeitpunkt des Ausblendens relativ zu `popstate`) und welche Variante aktiv ist.
4. **Specs:** `popstate` vom Rezept → Kopfleiste vor dem Router-Wechsel unsichtbar; Pfeil → unverändert; gescheiterte Navigation → wieder sichtbar. Gegenprobe.
5. **Bildfolgen** `rueckweg-knopf`, `rueckweg-verlauf`, `hinweg-rezept` unverändert (Chromium zeigt den Effekt nicht; nur Regressionsschutz).
6. **Doku:** Rule `frontend.md` (Versuch, Annahme, wie der PO prüft), Bericht mit Anleitung für den Gerätetest.

## Nicht in diesem Auftrag
- Gestaltung der Kopfleiste
- Überblendungen

## Entscheidungen, die ich treffe
- keine. PO hat den Versuch freigegeben (2026-11-27).

## Fallstricke
- **W.102** ändert `HomeView`/Router; dieser Auftrag startet nach dessen Merge.
- Die Kopfleiste ist während der Geste in Safaris eigener Darstellung zu sehen; ein Ausblenden darf erst beim `popstate` greifen, nicht beim Beginn der Geste (den sieht die Seite ohnehin nicht).
- **Testreihenfolge** ist zufällig (W.48); Router-History zwischen Tests abbauen (W.95).

## Checkpoints
- keine

## Abnahme
- Stufe 1 umgesetzt, Diagnose zeigt ihr Greifen; Specs mit Gegenprobe; Bildfolgen unverändert
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
- PO prüft am Gerät; bleibt der Balken, Stufe 2 bzw. Ende des Versuchs
