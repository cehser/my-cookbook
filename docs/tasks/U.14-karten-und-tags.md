# Auftrag U.14: Karten, Tags und Seitenstruktur

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.14 · Basis: `main@2052ab8` · Aufwand: S–M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Die Rezeptkarten auf Home, in der Suche und bei den Favoriten sind touch- und screenreadertauglich:
- Tags an der Karte per `TagPicker` (aus U.5), sofort gespeichert
- Kartenmenü über `AppMenu` ohne Überlappung
- das FAB verdeckt keine Kartenaktionen
- Teilen mit System-Teilen und Rückfrage beim Widerrufen
- jede Ansicht mit `<main>` und genau einem `h1`

## Erst lesen
1. `docs/plans/ux-audit.md`: H-04, H-05, H-06, X-09, R-12, R-15
2. `docs/plans/konzept-editor.md` 4.3 und 6.4 (Tags an der Karte)
3. `docs/tasks/U.5.bericht.md` (`TagPicker`, `js/tags.ts` mit `collectTags`), `docs/tasks/U.11.bericht.md` (`AppMenu`, `AppSheet`, `useConfirm`)
4. Code:
   - `components/recipe/ui/RecipeCard.vue` (Inline-Tag-Editor, `allTags`), `RecipeGrid.vue`
   - `views/HomeView.vue` (FAB), `SearchView.vue`, `FavoritesView.vue`
   - `components/recipe/ui/ShareManager.vue`, `App.vue`
   - `store/recipeStore.ts` (`setRecipeTags`)

## Auftrag
1. **Tags an der Karte:**
   - Das Kartenmenü öffnet den `TagPicker`; gespeichert wird sofort per `setRecipeTags` (`PUT` nur mit `tags`).
   - Der Inline-Tag-Editor in `RecipeCard.vue` entfällt, `allTags` wird durch `collectTags` ersetzt.
   - Scheitert das Speichern, gelten wieder die alten Tags, mit Meldung aus `saveFailedMessage`.
2. **Kartenmenü (H-05):**
   - `AppMenu`, das über allen Karten liegt (nicht abgeschnitten, keine Überlappung)
   - Einträge nach Recht wie heute (`canEdit`, `canDelete`)
   - unter dem Raster genug Platz, damit das FAB nichts verdeckt
3. **Karten barrierefrei (H-06):**
   - Bild mit `alt=""`
   - Stern und ⋮ als `button` außerhalb des Links, Tag-Chips als `button`
   - Ziele mindestens 44 pt
4. **FAB „Beispiel“ (H-04):** Der Eintrag entfällt. Seit U.15 gibt es keinen Experten-Modus mehr, seit U.9 fehlt „Beispielrezept“ auch in der Verwaltung, und der Eintrag legt ein Demo-Rezept für alle an.
5. **Teilen (R-12):**
   - nach „Erstellen“ `navigator.share({ url, title })`, falls vorhanden, sonst kopieren
   - Widerrufen mit Rückfrage (`useConfirm`)
   - Titel „Teilen“, Ziele 44 pt
   - Das Sheet gibt es seit U.11; hier geht es nur um Ablauf und Texte.
6. **Seitenstruktur (X-09):**
   - `App.vue` umschließt die Router-Ansicht mit `<main>`.
   - Je Ansicht genau ein `h1`, in der Rezeptansicht der Rezeptname; Abschnittsüberschriften daran ausrichten.
   - Ansichten ohne sichtbaren Titel bekommen ein visuell verborgenes `h1`.
7. **R-15:** Das Kopfmenü ist seit U.11 erledigt. Duplizieren als Entwurf gehört zu 7.1. Hier nur prüfen und im Bericht vermerken, nichts bauen.
8. **Tests:**
   - Tags an der Karte (öffnen, ändern, sofort gespeichert, Fehler setzt zurück)
   - Kartenmenü nach Recht
   - Karten-Semantik (Buttons außerhalb des Links)
   - kein Eintrag „Beispiel“ im FAB
   - Teilen mit und ohne `navigator.share`, Widerrufen mit Rückfrage
   - je Ansicht genau ein `h1`, `<main>` vorhanden
9. **Screenshots** per `npm run shots`, iPhone hell und dunkel: Home mit Karten und FAB, offenes Kartenmenü, Tag-Sheet von der Karte, Teilen nach „Erstellen“.
10. **Doku:** Rule `frontend.md` (Tags an der Karte, Seitenstruktur).

## Ablage
- `RecipeCard.vue` soll schrumpfen (Inline-Tag-Editor entfällt)
- das Kartenmenü bei Bedarf als eigene Komponente unter `components/recipe/ui/`

## Nicht in diesem Auftrag
- Duplizieren als Entwurf, Anlegen erst beim Speichern (7.1)
- Groß- und Kleinschreibung der Tags im Bestand vereinheitlichen (Idee 4)
- Farben und Tokens app-weit, Tag-Badge in der Rezeptansicht (U.10)

## Entscheidungen, die ich treffe
- keine. H-04 „Beispiel“ entfernen setze ich als Folge von U.15 und U.9 voraus. Widersprichst du, bleibt der Eintrag.

## Fallstricke
- **Tags von der Karte nur per `setRecipeTags`:** Die Listenzeile hat keine Zutaten und Schritte. Ein `PUT` mit `data` überschriebe sie (Rule `frontend.md`, Speichern).
- **Gleichzeitigkeit:** Ändert jemand an der Karte Tags, während ein Entwurf desselben Rezepts offen ist, überschreibt ein späteres Speichern im Editor sie. Das ist bis 12.1 hingenommen (Konzept 4.3), nicht lösen.
- **Vorgemerkte Rezepte** (`pendingCreates`): Tags ändern geht dort über die Vormerkung (`setRecipe` → `local`). Prüfen, dass `setRecipeTags` das richtig behandelt, und testen.
- **Overlay über Karten:** `AppMenu` liegt im Stacking-Kontext der Karte; ein überlappendes Menü braucht ein Teleport oder ein Sheet auf Touch-Geräten.
- **Screenshot-Szenarien:** Ist W.49 gemergt, gehören sie in die passende Themendatei (`scenarios/rezept.ts` oder eine neue `home.ts`); sonst unten anhängen, den Konflikt löst der Master.
- **Testreihenfolge:** Specs setzen ihren Zustand selbst zurück.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Tags an der Karte per `TagPicker`, sofort gespeichert; Inline-Editor entfernt
- Kartenmenü ohne Überlappung; Karten barrierefrei; „Beispiel“ entfernt
- Teilen mit `navigator.share` bzw. Kopieren, Widerrufen mit Rückfrage
- `<main>` und ein `h1` je Ansicht
- Tests und Screenshots wie oben
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
