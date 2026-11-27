# Auftrag W.91: Bottom Nav verschwindet erst mit der Startseite

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkt W.91 · Basis: `main@b9faf75` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Beim Hinweg Startseite → Rezept bleiben Bottom Nav und ihr Abstand stehen, bis die Startseite ausgeblendet ist. Die ausblendende Startseite rückt nicht mehr hoch.

## Befund (Bericht W.87, Bildfolge `docs/plans/W.87-laden/bildfolge-nachher-hinweg.png`)
`showBottomNav` in `App.vue` hängt an der Zielroute (`route.meta.mode === "browsing"`). Beim Routenwechsel verschwinden die Bottom Nav und die Klasse `has-bottom-nav` sofort, während durch `out-in` noch die Startseite ausblendet. Dabei rückt die Startseite um 36 px hoch.

## Erst lesen
- Bericht `docs/tasks/W.87.bericht.md` (W.88: Befund, Bildfolgen, `instantSwap`)
- Rule `.claude/rules/frontend.md`: „Startseite bleibt erhalten“, Rückweg zur Startseite (W.88), Toast-Lage (`useToastClearance`, W.80)
- Rule `.claude/rules/screenshots.md`: Bildfolgen (`frames`, `historyBack`)
- Code: `App.vue` (`showBottomNav`, `instantSwap`, Transition `page`), `components/…/BottomNav.vue`, `composables/useToastClearance` bzw. `toastStack`

## Auftrag
1. **Anzeige an die angezeigte Seite binden:** Bottom Nav und `has-bottom-nav` folgen der Seite, die gerade sichtbar ist, nicht der Zielroute. Beim Hinweg verschwinden sie, wenn die alte Seite ausgeblendet ist (z. B. Transition-Hooks `after-leave` bzw. `before-enter`). Beim Rückweg (`instantSwap`, ohne Überblendung) erscheinen sie zusammen mit der Startseite, ohne Zwischenbild.
   - Gilt für alle Wechsel zwischen Seiten mit und ohne Bottom Nav (Startseite, Suche, Favoriten ↔ Rezept, Editor, Profil …). Nicht nur den einen Fall.
   - Die Toast-Lage (`useToastClearance("nav", …)`) folgt demselben Zustand.
2. **Beleg:** Bildfolgen Hinweg und Rückweg vorher und nachher (`npm run shots -- hinweg-rezept|rueckweg-knopf|rueckweg-verlauf`). Nachher kein Versatz der ausblendenden Seite, Rückweg weiterhin in einem Bild.
3. **Specs:** Bottom Nav bleibt während des Ausblendens sichtbar und verschwindet danach. Rückweg ohne Überblendung zeigt sie sofort. Eine abgebrochene Navigation ändert nichts. Gegenprobe.
4. **Doku:** Rule `frontend.md` (Bottom Nav beim Seitenwechsel).

## Nicht in diesem Auftrag
- Überblendung selbst, Dauer, `scrollRestoration` (W.88)
- Gestaltung der Bottom Nav

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **`KeepAlive` und `instantSwap`** (W.79, W.88): Bei `:css="false"` feuern Transition-Hooks trotzdem, aber sofort. Prüfen, dass der Rückweg kein Bild ohne Bottom Nav zeigt.
- **Direkter Einstieg** (Deep-Link, Neuladen) hat keinen Übergang. Der Zustand muss dann ohne Hook stimmen.
- **Safe Area bzw. FAB-Lage** hängen am Abstand der Bottom Nav (W.71). Am iPhone-Profil der Shots prüfen.
- **W.89** läuft parallel (Specs in `store/`, `views/Recipe.spec.ts`, `store/imageUploads.ts`). Diese Dateien nicht anfassen.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- Hinweg ohne Versatz, Bottom Nav verschwindet mit der alten Seite; Rückweg unverändert in einem Bild (Bildfolgen vorher/nachher)
- Specs mit Gegenprobe
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
