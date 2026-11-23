# Auftrag U.18: Löschen mit Rückgängig statt Rückfrage

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.18 · Basis: `main@8df4c08` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Ein Rezept zu löschen geht mit einem Tipp. Das Rezept verschwindet sofort aus der Liste, ein Toast zeigt „Rezept gelöscht · Rückgängig“ (5 s). Erst nach Ablauf geht das `DELETE` an den Server. Wird die App in den 5 s geschlossen, gilt das Löschen trotzdem; das `DELETE` folgt beim nächsten Start. Die Rückfrage vor dem Löschen (U.11) entfällt.

## Erst lesen
1. `docs/plans/ux-audit.md` X-08 (Vorschlag Rückgängig-Toast)
2. `docs/tasks/U.11.bericht.md` (Folgepunkt), `docs/tasks/U.6.bericht.md` und `U.19.bericht.md` (`useUndoToast`)
3. `.claude/rules/frontend.md`: Löschen, Vormerkung, Rezept anlegen, Rückfragen
4. Code:
   - `store/recipeStore.ts` (`deleteRecipe`), `store/pendingCreates.ts` (`deleted`-Markierung, `deleteOnServer`, Ersteller-Abgleich), `store/listSync.ts` (`deletedRecently`)
   - `composables/useRecipeDelete.ts`, `composables/useUndoToast.ts`
   - Aufrufer: `views/Recipe.vue` (⋮ → Löschen), `RecipeCard.vue` (Kartenmenü)

## Auftrag
1. **Sofort ausblenden, verzögert löschen:**
   - Löschen nimmt das Rezept sofort aus Liste und Ansicht und merkt es dauerhaft vor (IDB, je Nutzer, Muster der Vormerkung).
   - Nach 5 s ohne Rückgängig: `DELETE` wie heute (`deleteRecipe`-Logik, Ersteller-Abgleich, 404 als Erfolg).
   - Rückgängig stellt das Rezept an seiner Stelle wieder her und löscht die Vormerkung; es geht kein `DELETE` raus.
2. **Vorgemerkte, nie übertragene Rezepte** (`pendingCreates`): Löschen entfernt sie nach Ablauf wie heute. Rückgängig hebt die `deleted`-Markierung auf.
3. **App geschlossen oder offline:**
   - Steht beim Start eine abgelaufene Löschung aus, wird sie gesendet (im Ablauf der Übertragung nach dem Laden, vor den Anlagen).
   - Offline bleibt die Löschung vorgemerkt und das Rezept ausgeblendet, bis der Server bestätigt. Ein Ausfall lässt die Markierung stehen; 4xx außer 404 gibt sie mit Meldung auf und zeigt das Rezept wieder.
   - Das ändert das heutige Verhalten. Bisher scheiterte Löschen offline mit `OfflineError`. Diese Änderung ist gewollt, weil es keine Rückfrage mehr gibt.
4. **Listenabrufe** blenden vorgemerkte Löschungen aus (Muster `deletedRecently` bzw. `readPending().deleted`), damit ein Abruf das Rezept nicht zurückholt.
5. **Oberfläche:**
   - In der Rezeptansicht navigiert Löschen zur Übersicht; der Toast mit Rückgängig erscheint dort.
   - Im Kartenmenü bleibt die Liste stehen, und der Toast erscheint.
   - Die Rückfrage (`deleteConfirmOptions`) entfällt an beiden Stellen.
   - Rechte unverändert (`canDelete`).
6. **Tests** (Store und Oberfläche):
   - Löschen, dann Rückgängig: kein `DELETE`, das Rezept ist wieder da
   - Löschen, dann Ablauf: genau ein `DELETE`
   - App „neu gestartet“ während der 5 s: `DELETE` beim nächsten Laden
   - offline: ausgeblendet, `DELETE` beim nächsten Laden mit Netz
   - Server 404 (Erfolg), 403 (aufgegeben, Meldung, wieder sichtbar)
   - vorgemerktes Rezept löschen und Rückgängig
   - Listenabruf während der 5 s holt es nicht zurück
   - Ersteller-Abgleich bleibt (fremdes Rezept: kein `DELETE`)
   - Nutzerwechsel: Vormerkungen anderer Nutzer bleiben unberührt
7. **Doku:** Rule `frontend.md` (Absatz Löschen neu fassen); Audit X-08 als umgesetzt vermerken.

## Ablage
- Die Vormerkung für Löschungen als eigenes Modul unter `store/` (z. B. `pendingDeletes.ts`), nicht in `pendingCreates.ts` (596 Zeilen) und nicht in `recipeStore.ts`
- `useRecipeDelete.ts` übernimmt Toast und Rückgängig über `useUndoToast`

## Nicht in diesem Auftrag
- Papierkorb bzw. Wiederherstellen nach Ablauf (serverseitig)
- Löschen in der Verwaltung (Rezeptliste dort entfernt, U.9)
- Rückgängig für andere Aktionen

## Entscheidungen, die ich treffe
- keine. Vorbelegt vom Master: Schließen der App innerhalb der 5 s löscht trotzdem; offline wird vorgemerkt statt abgelehnt. Weichst du ab, im Bericht begründen.

## Fallstricke
- **Vormerkung und Ersteller-Abgleich** sind die heikelste Logik im Store (W.37, W.38, W.41). Bestehende Specs zu `deleteRecipe` und `pendingCreates` müssen grün bleiben; nichts davon still umbauen.
- **Mehrere Tabs:** Eine Löschung in Tab A, Rückgängig in Tab A. Tab B darf in den 5 s nicht schon `DELETE` senden. Nur der auslösende Tab sendet nach Ablauf; beim Start eines Tabs werden nur Löschungen gesendet, deren Frist abgelaufen ist (Zeitstempel in der Vormerkung).
- **`useUndoToast`** schließt bei Ersetzen des Bezugsobjekts (Editor). Hier ist das Bezugsobjekt die Liste bzw. die ID; das Muster passend übertragen.
- **U.21 läuft parallel** und ändert Teile der Rezeptansicht (Infozeile, Fußzeile). Hier nur den Lösch-Handler in `Recipe.vue` anfassen.
- **Testreihenfolge:** zufällig und dauerhaft an (W.48); Store-Specs mit `vi.resetAllMocks` (Rule).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Löschen ohne Rückfrage mit Rückgängig-Toast; `DELETE` erst nach Ablauf, auch nach Neustart und offline
- alle Tests wie oben; bestehende Store-Specs unverändert grün
- Rule nachgezogen
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
