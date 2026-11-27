# Auftrag W.94: Rezeptkopf mit festem Bildformat 4:3

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkt W.94 · Basis: `main@9d48aac` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Der Rezeptkopf steht beim Öffnen sofort in seiner endgültigen Höhe. Die Bildfläche ist reserviert, bevor das Bild geladen ist, und nichts darunter verschiebt sich.

## Befund (Bericht W.91)
Ohne Überblendung sieht man, wie sich der Kopf aufbaut: Bei 107 ms steht er ohne Bild und ohne Titel, bei 157 ms erscheint das Bild ohne Schritte, bei 174 ms ist er vollständig. `#recipe_img` in `components/recipe/display/RecipeHeader.vue` hat vor dem Laden keine Höhe (`width: 100%`, `max-height: 60vh`, eigenes Seitenverhältnis).

## PO-Entscheidung (2026-11-27)
- Festes Seitenverhältnis **4:3**, `object-fit: cover`, Ausschnitt mittig.
- Das echte Seitenverhältnis aus der DB folgt später (W.96). Die Lösung soll dafür einen Anschluss lassen, etwa ein Seitenverhältnis über eine CSS-Variable bzw. Prop mit dem Standardwert 4:3.

## Erst lesen
- Bericht `docs/tasks/W.91.bericht.md` (Befund, Bildfolge `hinweg-rezept`)
- Rule `.claude/rules/frontend.md`: „Rezeptinhalt“ (`own_picture_src`, Vorrang der Bildquellen seit 12.8), „Rezeptkarten“ (Platzhalterfläche bis zum Laden, Einblenden nach `load`, W.79), Laden der Detailansicht und Skelett (W.87)
- `docs/DEVELOPMENT-GUIDELINES.md` 6.5 (Tokens)
- Code: `RecipeHeader.vue`, `RecipeDisplay.vue`, `views/Recipe.vue`, `RecipePdfSheet` (nutzt ebenfalls `image-src`)

## Auftrag
1. **Fläche reservieren:** Hat das Rezept ein Bild (vorgemerktes Foto, Serverfoto oder `imageurl`), ist der Bildbereich ab dem ersten Bild 4:3 hoch, Breite wie bisher. Bis zum Laden zeigt er eine ruhige Platzhalterfläche aus Tokens (wie die Karten, W.79). Danach wird das Bild eingeblendet oder einfach gezeigt, ohne Sprung.
   - Der Titel liegt wie bisher halbtransparent über dem unteren Bildrand, auch vor dem Laden.
   - Höhe begrenzen: Auf breiten Bildschirmen darf 4:3 nicht den ganzen Bildschirm füllen. Die bisherige Grenze (60vh) bzw. eine sinnvolle Höchstbreite beibehalten und begründen.
   - Ein Bild, das nicht lädt (`error`): Fläche fällt auf den Zustand „ohne Bild“ zurück oder bleibt als Platzhalter. Entscheiden und begründen.
   - Ohne Bild: unverändert.
2. **Nur der Rezeptkopf:** Editor (`EditImage`), Karten und PDF bleiben unverändert, es sei denn, sie teilen das CSS. Dann nicht verschlechtern.
3. **Beleg:**
   - Bildfolge `hinweg-rezept` vorher und nachher: Kopf ab dem ersten Bild in voller Höhe, kein Versatz der Abschnitte darunter
   - Shots Rezeptkopf mit Quer- und Hochformatfoto (Ausschnitt), iPhone und Desktop, hell und dunkel
4. **Specs:** Bildbereich hat vor dem Laden die Klasse bzw. den Stil mit 4:3 und Platzhalter. Nach `load` wird das Bild sichtbar. `error` verhält sich wie entschieden. Ohne Bild ist kein Bildbereich da.
5. **Doku:** Rule `frontend.md` (Rezeptkopf: 4:3, Platzhalter, Anschluss W.96).

## Nicht in diesem Auftrag
- Bildmaße speichern bzw. echtes Seitenverhältnis (W.96)
- Zutaten und Schritte im ersten Bild (Detail-Cache, W.87)

## Entscheidungen, die ich treffe
- keine. 4:3 ist entschieden.

## Fallstricke
- **Vorgemerkte Fotos** (12.8): Object-URLs laden schnell, aber nicht synchron. Dieselbe Reservierung gilt.
- **`KeepAlive`** gilt nur für die Startseite. Die Rezeptansicht wird je Öffnen neu gebaut, das Bild aus dem HTTP-Cache kann trotzdem einen Frame brauchen.
- **Titel über dem Bild:** Kontrast des Scrims (`--color-image-scrim`) auch über der Platzhalterfläche prüfen, hell und dunkel.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- Rezeptkopf mit Bild steht ab dem ersten Bild in 4:3, ohne Versatz darunter (Bildfolge vorher/nachher)
- Shots Quer- und Hochformat, Specs
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
