# Bericht W.94: Rezeptkopf mit festem Bildformat 4:3

> Branch `W.94-rezeptkopf` · Basis `9d48aac` (HEAD-Basis `afa16e5`, nur `docs(roadmap)`) · Stand `6887e69` (plus Bericht) · 2026-11-27 · Dauer: 12:55 – 13:06 (11 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Der Rezeptkopf steht mit Bild ab dem ersten Bild in voller Höhe. Der Titel liegt sofort halbtransparent über dem unteren Rand, und darunter verschiebt sich nichts. Bis zum `load` zeigt der Rahmen die Platzhalterfläche aus Tokens, danach blendet das Bild ein wie bei den Karten (W.79). Das Seitenverhältnis kommt aus dem Prop `imageAspectRatio` (Vorgabe `4 / 3`), daran schließt W.96 an.

## Commits
- `c8104e8` feat(frontend): Rezeptkopf reserviert Bildfläche in 4:3 vor dem Laden
- `e7ec894` test(frontend): Shots Rezeptkopf mit Quer- und Hochformatfoto
- `6887e69` docs(frontend): Rezeptkopf mit fester Bildfläche in den Rules
- dazu der Commit dieses Berichts

## Umsetzung und Entscheidungen
- **Rahmen** `.recipe-image-frame` in `RecipeHeader.vue`:
  - `aspect-ratio` als Inline-Stil aus dem Prop, volle Spaltenbreite, `overflow: hidden`, Hintergrund `--color-placeholder-bg`
  - Das Bild liegt absolut darin, mit `object-fit: cover` und mittigem Ausschnitt. Es ist bis `load` per `opacity` verborgen, die Klasse `loaded` macht es sichtbar.
  - Bei `prefers-reduced-motion` gibt es keinen Übergang. Eine neue URL beginnt wieder verborgen.
- **Höhe begrenzt auf `60vh`** (wie bisher). Begründung:
  - Am Desktop (Spalte ~737 px) wäre 4:3 553 px hoch und füllte bei 800 px Fensterhöhe fast den ganzen Bildschirm.
  - Mit der Grenze bleibt der Rahmen spaltenbreit (480 px hoch, dann breiter als 4:3, Bild mittig beschnitten). Die Höhe steht trotzdem vor dem Laden fest.
  - Verworfen: eine Höchstbreite mit zentriertem 4:3-Rahmen. Sie ließe seitliche Leerflächen in der Karte, und der Scrim-Titel wäre schmaler als die Spalte.
  - Am iPhone greift die Grenze nicht, dort gilt echtes 4:3 (390 × 292).
- **`error` → Zustand „ohne Bild“** (kompakter Titelblock) bis zur nächsten URL. Begründung:
  - Ein toter `imageurl`-Link oder ein offline nicht gecachtes Bild ließe sonst dauerhaft einen leeren 4:3-Block stehen.
  - Der Sprung tritt nur im Fehlerfall auf.
- **Ohne Bild:** unverändert, kein Rahmen.
- **Nur der Kopf:** Editor (`EditImage`), Karten und PDF teilen kein CSS mit dem Kopf (`#recipe_img` und der Rahmen sind scoped in `RecipeHeader`). Die Editor-Vorschau nutzt `RecipeDisplay` und damit denselben Kopf, das ist gewollt.
- **Kontrast des Scrims über der Platzhalterfläche** (berechnet, WCAG-Formel):
  - hell: Titel 12,0:1, gedämpfter Text 5,0:1
  - dunkel: Titel 13,3:1, gedämpfter Text 6,1:1

## Bildfolgen (Punkt 3)
Kontaktbögen in `docs/plans/W.94-rezeptkopf/bildfolge-{vorher,nachher}-{iphone,desktop}-hinweg-rezept.png`, Chromium, hell.

| | vorher | nachher |
|---|---|---|
| iPhone | 81 ms: Kopf ohne Bild, Titel nach oben aus dem Bild gerutscht, nur „Zubereitung“. 148 ms: Bild da, Kopf ~260 px höher, Inhalt rutscht nach unten | 95 ms: Rahmen 4:3 mit Platzhalter, Titel, Infozeile, Tags und Schritte an ihrer endgültigen Stelle. Bild blendet ab ~145 ms ein, fertig bei ~378 ms. „Zubereitung“ steht in allen Bildern an derselben Stelle |
| Desktop | 82 ms: Kopf ohne Bild, Titel abgeschnitten über der Karte. 98 ms: Bild da, Inhalt springt um die Bildhöhe | 83 ms: Rahmen (480 px, 60vh) mit Platzhalter und Titel. Danach blendet nur das Bild ein, kein Versatz |

- Dokumenthöhe laut `frames.json`: vorher iPhone 844 → 1642 px (71 → 86 ms), nachher ab dem ersten Rezeptbild konstant 1675 px.
- Am Desktop ist die Dokumenthöhe kein Beleg: Die Zutatenspalte bestimmt sie, sie stand vorher und nachher auf 1508 px. Den Versatz dort zeigen die Bilder.
- Im Nachher-Lauf standen die Schritte schon im ersten Bild, im Vorher-Lauf noch nicht. Das ist Zeitzufall des Detail-Ladens (W.87) und nicht Teil dieses Auftrags.

## Verifikation
- `npm run lint:check` → 0 Fehler (16,7 s)
- `npm run typecheck` → 0 Fehler (11,1 s)
- `npm test` (`vitest run`) → 105 Dateien, 1581 Tests grün, Seed `1795781029564`, Suite 14,5 s
- `npm run build` → ok (5,9 s)
- Mutationsprobe: Mit dem alten `RecipeHeader.vue` scheitern 4 der 5 neuen Tests. „Ohne Bild kein Rahmen“ gilt auch im alten Stand, so erwartet.
- Sichtprüfung (Shot-Harness, Chromium):
  - `rezept-kopf-quer` und `rezept-kopf-hoch`, je iPhone und Desktop, hell und dunkel: Ausschnitt mittig, Titel lesbar über dem Scrim
  - `rezept-ohne-bild` (iPhone hell und dunkel): unverändert
  - Bildfolgen siehe oben
- Prüfzeit: ~50 s; größter Posten: `eslint` (16,7 s)
- Tests: +5 / −0 (`RecipeDisplay.spec.ts`, describe „Bildfläche im Kopf (W.94)“):
  - 4:3 und Platzhalter vor `load` bei 1024 und 390 px, sichtbar nach `load`
  - neue URL beginnt verborgen
  - `error` fällt auf „ohne Bild“ zurück, eine neue URL versucht es erneut
  - ohne Bild kein Rahmen
- Suite vorher nicht gemessen, nachher 14,5 s
- Langsamste Tests: `useToast.spec.ts > zeigt die Meldung an und blendet sie nach 5 s aus` 0,48 s, `router/index.spec.ts > Eintrag der Startseite manual …` 0,44 s
- Prüfskripte:
  - Shots wiederholbar per `npm run shots -- rezept-kopf-quer|rezept-kopf-hoch|hinweg-rezept`
  - Kontaktbogen-Skript (`sheet.mjs`) nur im Scratchpad

## Struktur und Doku
- Gewachsene Dateien, neue Module, bewusste Duplikate:
  - `RecipeHeader.vue` von 110 auf ~170 Zeilen
  - Die Einblende-Logik (`loaded` nach `load`, Reset bei neuer URL) gibt es jetzt wie in `RecipeCard.vue` ein zweites Mal. Es sind je drei Zeilen. Ein gemeinsames Composable lohnt erst ab einer dritten Stelle.
- Rules nachgetragen:
  - `.claude/rules/frontend.md`: „Rezeptinhalt“ (Bildfläche, 60vh, `error`, Kontraste, Anschluss W.96) und Hinweis im Abschnitt „Seitenwechsel ohne Überblendung“
  - `.claude/rules/screenshots.md`: Hochformat-Fotos über das Präfix `hoch-`
- CLAUDE.md unberührt.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Bildfolgen nur in Chromium (wie W.87, W.88, W.91), denn WebKit wäre eine neue Abhängigkeit.

## Nachgetragen in Specs/Plänen
- `docs/plans/W.94-rezeptkopf/`: Kontaktbögen vorher/nachher (iPhone, Desktop), `{iphone,desktop}-{hell,dunkel}-rezept-kopf-{quer,hoch}.png`, `iphone-{hell,dunkel}-rezept-ohne-bild.png`

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Beobachtung (unverändert gegenüber vorher):** Der Titelblock liegt absolut am unteren Bildrand. Ist er höher als der Rahmen (langer Titel, Untertitel, umgebrochene Infozeile, viele Tags), ragt er oben über den Rahmen hinaus. Am iPhone SE ist der Rahmen 281 px hoch, die Lasagne braucht ~190 px.
  - Mit 4:3 ist der Rahmen jetzt eher höher als vorher bei Querformatfotos (3:2).
  - Vorschlag, falls gewünscht (XS–S): Rahmen mit `min-height` aus der Höhe des Titelblocks oder Titel ab einer Höhe in den Fluss. Nicht geprüft, ob das im Bestand vorkommt.
- Gerätetest (12.10): Hinweg am iPhone ohne Versatz des Kopfs, Bild aus dem HTTP-Cache.

## Status je Roadmap-Punkt
- `W.94` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.94 Rezeptkopf mit festem Bildformat 4:3 · 2026-11-27 · 6887e69`
