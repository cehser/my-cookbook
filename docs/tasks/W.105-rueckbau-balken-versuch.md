# Auftrag W.105: Rückbau des Versuchs gegen den braunen Balken

> Erstellt 2026-11-28 vom Master · Roadmap: `ROADMAP.md` Punkt W.105 · Basis: `main@af1fffb` · Aufwand: XS · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Der Versuch aus W.104 ist am Gerät widerlegt. Sein Code wird vollständig zurückgebaut. Der Diagnosemodus (W.101) bleibt. Der braune Balken nach der Wischgeste wird hingenommen (PO, vereinbart in der Merge-Vorlage W.104).

## Befund (PO am iPhone, iOS 27.2.1, PWA, 2026-11-28)
- Balken trotz Stufe 2. Diagnose: `headerHide.variant` = `stufe2`, Kopfleiste 2 ms nach `popstate` `hidden: true`, nach 18 ms aus dem DOM. Der erste Frame der Seite kommt bei 418 ms, der Balken erscheint trotzdem.
- Folgerung: Der Balken stammt nicht aus DOM oder Compositing-Ebene der App, sondern aus Safaris Darstellung der Geste (Annahme; die Alternativen sind durch Stufe 1 und 2 ausgeschlossen).
- Nebenbefund: `headerHide.t` war `null`, obwohl ausgeblendet wurde (Stufe-2-Pfad). Entfällt mit dem Rückbau.

## Erst lesen
- Bericht `docs/tasks/W.104.bericht.md` (Commits, Umfang)
- Code: `js/leaveHeader.ts`, `router/index.ts` (Einbindung), `App.vue` (Klassen um Z. 479), `js/diagnostics.ts` (`headerHide`), `components/admin/DiagnosticsPanel.vue` (Schalter Stufe 2) und die zugehörigen Specs

## Auftrag
1. **Rückbau:** `js/leaveHeader.ts`, seine Einbindung im Router, die CSS-Klassen in `App.vue`, `headerHide` in der Diagnose und der Schalter „Kopfleiste beim Zurück lösen (Stufe 2)“ im Profil fallen weg, samt Specs. Der Zustand entspricht danach W.101/W.102 für diese Stellen. `git revert` der W.104-Commits ist zulässig, wenn es sauber geht; sonst gezielt.
2. **localStorage:** Den Schlüssel des Stufe-2-Schalters beim Start einmalig entfernen, falls vorhanden (Gerät des PO). Nur wenn es klein bleibt; sonst im Bericht als bedeutungslosen Rest nennen.
3. **Doku:** Rule `frontend.md`: Punkt „Kopfleiste beim Zurück aus“ durch einen kurzen Vermerk ersetzen: Balken nach der Wischgeste stammt aus Safaris Gesten-Darstellung, durch W.104 Stufe 1 und 2 belegt, hingenommen. So versucht es niemand erneut.
4. **Prüfen:** Bildfolgen `rueckweg-knopf`, `rueckweg-verlauf` unverändert; Diagnosemodus funktioniert weiter (Specs).

## Nicht in diesem Auftrag
- Änderungen am Diagnosemodus über das Entfernen von `headerHide` hinaus

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- Der Router enthält seit W.95 die Zurück/Vor-Erkennung (`routerHistory.listen`), die W.104 mitbenutzt. Nur den W.104-Anteil entfernen.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- W.104-Code vollständig entfernt, Diagnosemodus und W.95/W.102 unverändert, Rule-Vermerk
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
