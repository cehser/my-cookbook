# Bericht U.4: Rezeptinhalt vollständig, Rezept ohne Bild

> Branch `U.4-rezeptinhalt-vollstaendig` · Basis `8436887` (+ `1ca3aa6` docs(roadmap)) · Stand siehe letzter Commit · 2026-11-23 · Dauer: 16:42 – 17:07, Nacharbeit 17:11 – 17:17 (31 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Die Rezeptansicht zeigt jetzt Schritt- und Zutat-Notizen, `processing` hinter dem Zutatnamen und HACCP als gekennzeichneten Hinweis am Schritt. Das gilt in der Ansicht, im Koch-Modus und im Zutaten-Sheet. Unter dem Titel steht eine Infozeile (Gesamtzeit, Portionen, Schwierigkeit), die Rezept-Notizen sind ein aufklappbarer Block vor „Zubereitung“. Das Info-Sheet zeigt nur noch Autor, Quelle und Einzelzeiten, ohne angehängtes „Min“. Ohne Bild gibt es einen kompakten Titelblock ohne Bildfläche, hell und dunkel; mit Bild ändert sich nur, dass die Infozeile im Titelblock steht. Ein unbekanntes Rezept zeigt nach verbindlich geladener Liste „Rezept nicht gefunden“ (online) bzw. „Rezept nicht verfügbar“ (nur Cache/offline) statt des Spinners.

## Commits
- `3fa7891` feat(frontend): Notizen, Verarbeitung und HACCP in der Rezeptansicht
- `177d46c` feat(frontend): Infozeile, Notizblock und kompakter Kopf ohne Bild
- `c0c8fa6` feat(frontend): Meldung bei unbekanntem Rezept statt Spinner
- `1414a74` test(frontend): Screenshot-Szenarien für Rezeptinhalt
- `839986a` docs(frontend): Anzeige-Regeln für Rezeptinhalt und unbekanntes Rezept
- `e84d66d` docs(roadmap): Bericht U.4
- `655919a` test(frontend): Kaltstart-Übergang zu „nicht gefunden“ reaktiv prüfen (Nacharbeit 1)

## Verifikation
- `npm run lint:check` → 0 Fehler
- `npm run typecheck` → grün (vue-tsc + shots)
- `npm test` → 51 Dateien, 528 Tests grün
- `npm run build` → grün
- `npx vitest run --sequence.shuffle --sequence.seed=3` bzw. `=1234` → je 528 grün (5,5 s bzw. 5,3 s)
- `npm audit --audit-level=high` → Exit 0
- Sichtprüfung: `npm run shots` (iPhone hell/dunkel), Bilder in `docs/plans/u4-rezeptinhalt/`:
  - Rezept mit Notizen und HACCP: `iphone-{hell,dunkel}-rezept-notizen-haccp.png` (ganze Seite)
  - Infozeile und aufgeklappte Notizen: `iphone-{hell,dunkel}-rezept-notizen-auf.png`
  - Zutaten-Sheet „Nur aktuell“ mit Verarbeitung und Notiz: `iphone-{hell,dunkel}-rezept-zutaten-verarbeitung.png`
  - Info-Sheet, Zeiten ohne „Min“: `iphone-{hell,dunkel}-rezept-info-zeiten.png`
  - Rezept ohne Bild: `iphone-{hell,dunkel}-rezept-ohne-bild.png` (dunkel ohne hellgraue Fläche, U.17)
  - Rezept nicht gefunden: `iphone-{hell,dunkel}-rezept-nicht-gefunden.png`
  - Rezept nicht verfügbar (Liste 503, kein Cache): `iphone-{hell,dunkel}-rezept-nicht-verfuegbar.png`
- Prüfzeit: ~1 min für die Schlussverifikation (45 s), dazu Shots ~2 min; größter Posten: Build
- Tests: +30 / −0 nach Nacharbeit 1 (formatRecipeTime 5, recipeLookup 5, RecipeDisplay 11, Recipe 7, useRecentRecipes 2; Store-Spec um Zusicherungen zu `recipeListSource` erweitert). Suite vorher nicht gemessen, nachher ~5,4 s. Langsamste: `useToast.spec.ts > zeigt die Meldung an und blendet sie nach 5 s aus` 0,27 s, `AIRecipeImport.spec.ts > nur für admin` 0,13 s, `recipeStore.spec.ts > Löschen während settle …` 0,13 s (alle unverändert)
- Prüfskripte: wiederholbar als Szenarien in `frontend/scripts/shots/scenarios.ts`

## Struktur und Doku
- Neue Komponenten unter `components/recipe/display/`: `RecipeHeader` (162 Zeilen, Kopf mit und ohne Bild samt Kopf-CSS aus `recipe-layout.css`), `RecipeInfoLine`, `RecipeNotes`, `ItemNotes`, `HaccpHint`. Neue Module `js/formatRecipeTime.ts`, `js/recipeLookup.ts`.
- `RecipeDisplay.vue` ist geschrumpft (Kopf war doppelt für Desktop und Mobil, jetzt einmal in `RecipeHeader`). `Recipe.vue` wächst um die Meldung (+~65 Zeilen inkl. CSS).
- Ungenutzte Slots `title`, `subtitle` und `image-overlays` von `RecipeDisplay` entfallen (kein Aufrufer, geprüft per grep).
- Rules: `.claude/rules/frontend.md` um den Absatz „Rezeptinhalt“ ergänzt (Kopf, Infozeile, Notizen, HACCP, `formatRecipeTime`, `recipeLookup`/`recipeListSource`). CLAUDE.md stimmt noch.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- Runde 1: Testlücke R-09 → `655919a`. Der Übergang `loading` → `not-found` bei offener Ansicht (`watch(lookup)` in `Recipe.vue`, Kaltstart) war ungetestet, weil der Test die Ansicht neu einhängte.
  - Der Store-Mock in `Recipe.spec.ts` ist jetzt reaktiv (Proxy über dasselbe Objekt).
  - Neu ist `enableAutoUnmount(afterEach)`: Ohne Aushängen reagierten die Ansichten früherer Tests mit (10 Aufrufe statt 1).
  - Zwei reaktive Tests ersetzen den Neu-Einhängen-Test:
    - Quelle `api` ohne Treffer: Meldung, `forgetRecipe` genau einmal, auch nach einem weiteren Abruf.
    - Quelle `cache`: „nicht verfügbar“, kein `forgetRecipe`.
  - Gegenprobe: Mit abgeschaltetem Watcher scheitert der `api`-Test.
  - Verifikation wiederholt:
    - `lint:check` 0 Fehler, `typecheck` grün, `build` grün
    - `npm test`: 529 grün (16,8 s; parallel lief ein anderer Worktree)
    - `vitest run --sequence.shuffle --sequence.seed=42`: 529 grün (12,0 s)

## Abweichungen vom Auftrag
- **Store geändert (R-09):** `recipeStore` hat ein neues Feld `recipeListSource` (Quelle der verbindlich geladenen Liste, gesetzt in `loadAllOnce`). Ohne das ist der vorläufige Cache-Stand nicht vom Endstand zu unterscheiden, und „nicht gefunden“ flackerte beim Kaltstart. Kein Schema, keine API.
- **Info-Sheet ohne Menge, Schwierigkeit und Notizen:** Die stehen jetzt in Infozeile bzw. Notizblock. Ohne Autor, Quelle und Zeiten zeigt das Sheet „Keine weiteren Angaben.“ und bleibt erreichbar.
- **„Ohne Bild“:** `useRecipeHelper` bekommt zusätzlich `own_picture_src` (ohne Platzhalter), `picture_src` bleibt unverändert. Grund: `Edit.vue` (U.5 parallel) hängt am Platzhalter, deshalb dort nichts geändert.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Editor-Vorschau ohne Bild:** Die Vorschau in `Edit.vue` übergibt weiter `picture_src` mit Platzhalter, zeigt also bei Rezepten ohne Bild noch die Bildfläche. Umstellen auf `own_picture_src` ist eine Zeile, liegt aber in U.5-Dateien. XS, nach U.5.
- **Hängender Pre-Commit-Typecheck:** Einmal hing `tsc -p scripts/shots` im Hook ohne CPU-Fortschritt (zur gleichen Zeit hing auch der Prozess im U.5-Worktree). Ich habe meinen Prozess beendet, beim zweiten Versuch lief er in 2 s durch. Ursache unbekannt, nur beobachten.
- Randfall: Verwirft `mergeFetched` eine veraltete Listenantwort, meldet `loadRecipes` trotzdem `api`; das kann theoretisch kurz „nicht gefunden“ zeigen, bis der neuere Abruf ankommt. Nicht beobachtet, kein Punkt nötig.

## Status je Roadmap-Punkt
- `U.4` fertig
- `U.17` fertig (Kopf ohne Bild im Dunkelmodus ohne hellgraue Fläche)

## Vorschlag Roadmap-Zeilen
`- [x] U.4 Rezeptinhalt vollständig: Notizen/Verarbeitung/HACCP, Infozeile, Zeiten ohne „Min“, unbekanntes Rezept, R-13 aufgeräumt, ohne Bild · 2026-11-23 · <Stand>`
`- [x] U.17 Rezept ohne Bild im Dunkelmodus (mit U.4) · 2026-11-23 · <Stand>`
