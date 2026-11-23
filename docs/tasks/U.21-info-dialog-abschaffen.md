# Auftrag U.21: Info-Dialog abschaffen

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.21 · Basis: `main@d7b4ef2` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Die Rezeptansicht zeigt ihre Zusatzangaben ohne eigenes Fenster:
- **Infozeile** unter dem Titel, kompakt: alle vorhandenen Zeiten, Portionen, Schwierigkeit. Fehlt die Gesamtzeit, stehen die Einzelzeiten dort, etwa „⏱ Backen 45 Min. · 12 Stück · leicht“.
- **Fußzeile** am Ende des Rezepts: Autor und Quelle, z. B. „Quelle: chefkoch.de · Autor: Oma Erna“.
- Das ⓘ und der Dialog (`MetadataOverlay`) entfallen.

Anlass: Beim lokalen Test am 2026-11-23 öffnete ⓘ für eine einzige Backzeit einen Dialog mit abgedunkeltem Hintergrund.

## Erst lesen
1. `docs/tasks/U.4.bericht.md` (Infozeile, `RecipeHeader`, Info-Sheet), `docs/tasks/U.20.bericht.md` (Zeiten als Minuten, `formatRecipeTime`)
2. `docs/plans/ux-audit.md` R-04
3. Code:
   - `components/recipe/display/RecipeInfoLine.vue`, `MetadataOverlay.vue`, `RecipeHeader.vue`, `RecipeDisplay.vue`
   - `js/formatRecipeTime.ts`
   - `views/SharedRecipe.vue`, die Editor-Vorschau in `Edit.vue`
4. `.claude/rules/frontend.md`, Absatz „Rezeptinhalt“

## Auftrag
1. **Infozeile:**
   - Mit Gesamtzeit: diese allein.
   - Ohne Gesamtzeit: alle vorhandenen Einzelzeiten, jeweils mit Kurzbezeichnung („Vorbereitung“, „Kochen“, „Backen“).
   - Portionen und Schwierigkeit wie bisher; nur vorhandene Werte.
   - Auf 375 pt bricht die Zeile sauber um, nichts wird abgeschnitten.
2. **Fußzeile:**
   - Autor, Quelle (Link oder Buch) klein am Ende des Rezepts, unter der Zubereitung.
   - Fehlt beides, gibt es keine Fußzeile.
   - Links öffnen in neuem Tab mit `rel="noopener"`.
3. **Entfernen:** ⓘ-Knopf, `MetadataOverlay.vue` samt Spec und die Aufrufe in `RecipeDisplay` bzw. `RecipeHeader`.
4. **Gilt überall, wo `RecipeDisplay` läuft:** Rezeptansicht, geteiltes Rezept (`SharedRecipe.vue`), Editor-Vorschau.
5. **Tests:**
   - Infozeile mit Gesamtzeit, ohne Gesamtzeit mit Einzelzeiten, ganz ohne Zeiten
   - Fußzeile mit Autor, mit Quelle-Link, mit Buch, ohne beides
   - kein ⓘ mehr
6. **Screenshots** per `npm run shots` in `scenarios/rezept.ts`, iPhone hell und dunkel:
   - Rezept nur mit Backzeit
   - Rezept mit Gesamtzeit und Autor/Quelle in der Fußzeile
   - Szenarien, die auf das Info-Sheet zielen (`rezept-info-zeiten`), umstellen oder entfernen
7. **Doku:** Rule `frontend.md` (Absatz „Rezeptinhalt“: Infozeile und Fußzeile statt Info-Sheet)

## Ablage
- Fußzeile als kleine Komponente unter `components/recipe/display/`
- `RecipeInfoLine.vue` erweitern, `RecipeDisplay.vue` (303 Zeilen) soll nicht wachsen

## Nicht in diesem Auftrag
- Zeiten-Datenformat (U.20, erledigt), Filter nach Zeit
- Farben und Tokens (U.10)
- Editor

## Entscheidungen, die ich treffe
- keine (Abschaffen entschieden 2026-11-23)

## Fallstricke
- **U.19 läuft parallel** im Editor (`SectionCard`, `useSectionEditor`, `Edit.vue`). Die Editor-Vorschau nutzt `RecipeDisplay`; dort nur dieses Bauteil anfassen, nicht `Edit.vue`, außer ein Prop entfällt.
- **Fokus-Rückgabe:** U.11 hat ⓘ zum `button` gemacht, damit der Dialog den Fokus zurückgeben kann. Fällt beides weg, darf nichts auf den Knopf verweisen (Specs von `AppSheet`/`RecipeDisplay`).
- **Testreihenfolge:** Die zufällige Reihenfolge ist dauerhaft an (W.48), Specs setzen ihren Zustand selbst zurück.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Infozeile mit Zeiten nach obiger Regel, Fußzeile mit Autor und Quelle, ⓘ und `MetadataOverlay` entfernt
- gilt in Ansicht, geteiltem Rezept und Editor-Vorschau
- Tests und Screenshots wie oben
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
