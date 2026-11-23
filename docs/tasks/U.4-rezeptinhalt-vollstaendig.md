# Auftrag U.4: Rezeptinhalt vollständig, Rezept ohne Bild

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkte U.4, U.17 · Basis: `main@8436887` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Die Rezeptansicht zeigt alles, was im Rezept steht und beim Kochen gebraucht wird:
- Notizen, Verarbeitung und HACCP-Hinweise
- das Wichtigste vor dem Start sichtbar statt hinter ⓘ
- Zeiten ohne doppeltes „Min“
- eine Meldung bei unbekanntem Rezept
- ein kompakter Kopf ohne Bild, auch im Dunkelmodus korrekt

Editor (U.5, U.6, U.19) und Datenformat (U.20) ändern sich nicht.

## Erst lesen
1. `docs/plans/ux-audit.md`: R-03, R-04, R-08, R-09, R-13, R-14 samt Screenshots
2. `docs/plans/konzept-editor.md` 7: R-13 je Abschnitt, R-08 Minuten (U.20) – entschieden 2026-11-23
3. `docs/tasks/U.11.bericht.md`: ⓘ ist seit U.11 ein `button`, das Info-Overlay ist ein `AppSheet`
4. Code: `components/recipe/display/*` (`RecipeDisplay`, `StepSection`, `IngredientsSection`, `MetadataOverlay`, `MobileIngredientsBar`), `views/Recipe.vue`, `composables/useRecipeHelper.ts`, `useRecentRecipes`, `types/recipe.ts` (`notes`, `processing`, `haccp`)
5. `.claude/rules/frontend.md` (Koch-Modus, „Nur aktuell“, Overlays)

## Auftrag
### U.4 Rezeptinhalt
1. **R-03 Notizen, Verarbeitung, HACCP:**
   - Schritt-Notizen und Zutat-Notizen klein unter dem Eintrag
   - `processing` hinter dem Namen („Zwiebel, fein gewürfelt“)
   - HACCP als gekennzeichneter Hinweis am Schritt
   - gilt in Ansicht, Koch-Modus („Nur aktuell“) und Zutaten-Sheet auf dem iPhone gleich
2. **R-04 Infozeile:**
   - Unter dem Titel eine Zeile mit Gesamtzeit, Portionen und Schwierigkeit, nur vorhandene Werte
   - Rezept-Notizen als aufklappbarer Block vor „Zubereitung“
   - Das Info-Sheet hinter ⓘ bleibt für den Rest (Autor, Quelle, Einzelzeiten).
3. **R-08 Zeiten:** Im Info-Sheet kein angehängtes „Min“ mehr; der Freitext wird so gezeigt, wie er gespeichert ist. Die Umstellung auf Minuten macht U.20. Die Anzeige liegt in einer kleinen Funktion, die U.20 später durch die Formatierung „1 Std. 30 Min.“ ersetzt.
4. **R-09 unbekanntes Rezept:**
   - Steht die Liste fest und gibt es keinen Treffer, erscheint „Rezept nicht gefunden“ mit „Zur Übersicht“ statt des Spinners, und der Eintrag verschwindet aus „Zuletzt“.
   - Offline ohne Cache-Treffer gibt es eine eigene, ehrliche Meldung statt „nicht gefunden“.
   - Ein vorgemerktes Rezept (`pendingCreates`) gilt als gefunden.
5. **R-13:** Die Schrittnummern bleiben je Abschnitt (entschieden). Das ungenutzte `getStepNumber` bzw. `data-step-number` in `StepSection.vue` entfernen, sofern nichts mehr darauf zugreift (Koch-Modus, Tests, Shots prüfen).

### U.17 / R-14 Rezept ohne Bild
6. Ohne Bild gibt es einen kompakten Titelblock ohne Bildfläche (R-14). Damit entfällt die hellgraue Fläche im Dunkelmodus (U.17). Mit Bild ändert sich nichts. Beide Themes prüfen.

### Gemeinsam
7. **Tests:**
   - Notizen, `processing` und HACCP werden gerendert
   - Infozeile nur mit vorhandenen Werten
   - Zeiten ohne Suffix
   - unbekanntes Rezept online, offline und vorgemerkt
   - Kopf ohne Bild
8. **Screenshots** per `npm run shots`, iPhone hell und dunkel:
   - Rezept mit Notizen und HACCP
   - Infozeile und aufgeklappte Notizen
   - Rezept ohne Bild
   - Rezept nicht gefunden
9. **Doku:** Rule `frontend.md`, falls die Anzeige-Regeln einen Absatz brauchen (Notizen, HACCP, „nicht gefunden“)

## Ablage
- Neue Anzeigeteile (Infozeile, Notizblock, HACCP-Hinweis) als kleine Komponenten unter `components/recipe/display/`. `RecipeDisplay.vue` (378 Zeilen) soll nicht wachsen.
- Die Zeit-Anzeige als Funktion in `js/`, z. B. `formatRecipeTime`, mit Spec.

## Nicht in diesem Auftrag
- `processing` und Notizen im Editor bearbeitbar machen (U.6)
- Zeiten als Minuten speichern (U.20)
- Koch-Notizen beim Kochen (6.1)
- Wake Lock in geteilten Rezepten (U.16)
- PDF-Export (10.1)

## Entscheidungen, die ich treffe
- keine (R-13, R-08 entschieden)

## Fallstricke
- **U.5 läuft parallel** im Editor (`Edit.vue`, `components/edit/`, `useDraft`, `TagPicker`). Keine Überschneidung erwartet. `recipeStore.ts` und Store-Specs nur anfassen, wenn für R-09 nötig.
- **Geteilte Rezepte** (`SharedRecipe.vue`) nutzen dieselben Anzeigekomponenten. Notizen und Infozeile müssen dort ebenfalls stimmen, aber ohne Store, Favoriten oder „Zuletzt“.
- **R-09 und der Ladezustand:** Erst entscheiden, wenn die Liste verbindlich geladen ist (`dataSource`, Vormerkung, Listenzeilen aus W.38). Sonst flackert „nicht gefunden“ beim Kaltstart.
- **Koch-Modus:** Die Kopplung „aktiver Schritt → Zutaten des Abschnitts“ (U.3) und das Antippen der Schritte nicht brechen. Notizen und HACCP dürfen das Antippen nicht abfangen.
- **Testreihenfolge:** Seit W.47 sind die Specs reihenfolgeunabhängig, W.48 schaltet die zufällige Reihenfolge dauerhaft ein (Rule `frontend.md`). Neue Specs setzen ihren Zustand selbst zurück.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- R-03, R-04, R-08 (Anzeige), R-09, R-13 (Aufräumen) und R-14 umgesetzt, mit Tests
- Kopf ohne Bild hell und dunkel korrekt; Screenshots im Bericht
- geteilte Rezepte unverändert funktionsfähig
- Verifikation gemäß Projekt-CLAUDE.md (Frontend), dazu `vitest run --sequence.shuffle` mit zwei Seeds
