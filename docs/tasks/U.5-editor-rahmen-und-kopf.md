# Auftrag U.5: Editor – Rahmen und Kopf

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.5 · Basis: `main@d8f994a` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Der Editor hat einen verständlichen Rahmen für Gelegenheitsnutzer (Persona P4, iPhone):
- Kopfleiste mit Text-Knöpfen und Speicherstand
- Rückfrage beim Verlassen mit Änderungen, über ein Sheet
- sichtbares Entwurf-Banner
- Tags direkt im Editor
- Seitenreihenfolge nach Konzept, mit „Weitere Angaben“ am Ende

Zutat- und Schrittzeilen (U.6) und Abschnitte (U.19) bleiben, wie sie sind. Speicher- und Entwurfslogik (W.29, W.37, W.38, W.40) ändern sich nicht, außer der benannten Erweiterung von `useDraft`.

## Erst lesen
1. `docs/plans/konzept-editor.md`:
   - Kurzfassung, 4.3 (Tag-Feld), 4.4 (Kopfleiste, Verlassen, Entwurf)
   - Skizzen 5.1, 5.4, 5.5, 5.6
   - 7 (Entscheidungen D7–D12, entschieden 2026-11-23), 8.1, 9 (am Gerät prüfen)
2. `docs/plans/ux-audit.md`: E-01, E-02, E-04 (nur Portionen), E-07, E-08, E-09, E-10, X-03, X-07
3. `.claude/rules/frontend.md`: Entwurf, Speichern, „Overlays und Rückfragen“ (U.11)
4. Code:
   - `views/Edit.vue` (710 Zeilen), `composables/useDraft.ts` samt Spec, `composables/useUnsavedGuard.ts` (ungenutzt)
   - `store/saveRecipe.ts` (`SaveResult`)
   - `components/common/AppSheet.vue`, `AppActionSheet`, `AppMenu`, `composables/useConfirm.ts` (`choose()`)
   - `RecipeCard.vue` (`allTags`, Tag-Editor als Bestand)

## Auftrag
1. **Kopfleiste (D9):**
   - Aufbau `Schließen · Status · ↶ ↷ ⋮ · Speichern` mit Text-Knöpfen. Das ⋮ (`AppMenu`) enthält Vorschau und „Änderungen verwerfen …“ (Rückfrage per `useConfirm`). „Entwurf löschen“ (🗑) entfällt.
   - Status in einer Zeile, `aria-live="polite"`: Gespeichert / Nicht gespeichert / Entwurf gesichert / Speichert … / Nur auf diesem Gerät. Texte und Quellen nach Konzept 4.4.
   - Auf 375 pt Breite wandert ↷ ins ⋮, falls die Zeile nicht passt.
2. **`useDraft` erweitern** (Konzept 4.4):
   - `draftState: "none" | "pending" | "saved"`, `draftSavedAt`, `restoredFrom`
   - Entwurf mit Zeitstempel ablegen (`{ savedAt, recipe }`); alte Entwürfe ohne Zeit lesbar
   - `localStorage.setItem` gefangen: Scheitert es, bleibt der Zustand `pending`, statt dass eine Ausnahme fliegt
   - `useDraftIndex` bleibt lesbar (Home „Entwürfe“). Spec erweitern.
3. **Entwurf-Banner (D11):** Beim Öffnen mit Entwurf erscheint ein Banner „Entwurf vom …, … wiederhergestellt · Verwerfen“. Es ersetzt den Toast.
   - „Verwerfen“ setzt den Editor auf den gespeicherten Stand zurück und zeigt den Toast „Entwurf verworfen · Rückgängig“ (5 s).
   - Rückgängig stellt Editorstand und localStorage-Eintrag wieder her.
4. **Verlassen (D10):** Mit Änderungen erscheint ein Action-Sheet über `choose()`:
   - Speichern: bei `failed` bleibt der Editor offen und zeigt den Grund
   - Als Entwurf behalten
   - Verwerfen (rot)
   - Weiter bearbeiten

   Das gilt für Schließen, Router-Navigation, Tab-Wechsel und die Zurück-Geste (`onBeforeRouteLeave`). `useUnsavedGuard.ts` wird ersetzt und gelöscht, dazu die ESLint-Ausnahme für `window.confirm`. Bei `beforeunload` bleibt es beim stillen Sichern wie heute. Ohne Änderungen schließt der Editor ohne Rückfrage.
5. **Seitenreihenfolge (D12, Skizze 5.6):**
   - Reihenfolge: Titel und Untertitel, Tags, Bild und Vorlage, Ergibt, Zutaten und Schritte (unverändert), dann ▸ „Weitere Angaben“ (Autor, Quelle, Zeiten, Schwierigkeit, Notizen, Exponent), zugeklappt (E-09)
   - Das Tablet-Layout behält seine Spalten.
6. **Ergibt (D7, E-04 nur Portionen, E-07):**
   - Mengenfeld als Text mit Parser: „1,5“, „1.5“, „½“, „1/2“ und „1 1/2“ ergeben eine Zahl; leer ergibt `null`; Unlesbares wird rot markiert, mit Hinweis
   - Den Parser als reine Funktion ablegen (z. B. `js/quantity.ts`). U.6 nutzt ihn für Zutaten.
   - Begriffe ohne Fachjargon nach E-07.
7. **Tags (D8, E-08):**
   - Komponente `TagPicker` auf `AppSheet`: Suchfeld, vorhandene Tags aus `store.recipes` mit Häkchen, „‚…‘ neu anlegen“. Der Abgleich ignoriert die Groß-/Kleinschreibung und übernimmt die vorhandene Schreibweise.
   - Im Editor erscheinen die Tags als Chips (✕ je Chip, 44 pt) plus „＋ Tag“. Die Tags ändern `current_recipe.tags` und gehen mit dem PUT.
   - Die Komponente so bauen, dass U.14 sie an der Karte mit sofortigem Speichern nutzen kann. Die Karte hier nicht umbauen.
8. **Bild (E-10):** Kein Löschen auf dem Platzhalter, kein „hierher ziehen“ auf Touch, Alt-Text vorhanden.
9. **Größen (X-03, X-07)** für die Felder dieses Auftrags: Eingaben mit 16 px, Ziele mindestens 44 pt.
10. **Tests:**
    - Status je Zustand
    - `useDraft`: `draftState`, Zeitstempel, Altformat, `setItem` scheitert
    - Banner: Verwerfen und Rückgängig
    - Verlassen-Sheet: alle vier Wege, Speichern mit `failed`; Route-Guard ohne Änderungen still
    - Parser: Tabelle der Eingaben
    - `TagPicker`: Suche, Häkchen, neu anlegen, Schreibweise
11. **Screenshots** per `npm run shots`, iPhone hell und dunkel: Editor oben (Kopfleiste, Tags, Bild), Entwurf-Banner, Verlassen-Sheet, Tag-Sheet, „Weitere Angaben“ zu und offen.
12. **Doku:**
    - Rule `frontend.md`, Absatz Entwurf (`draftState`, Verlassen-Sheet)
    - Konzept 8.1: „U.5 umgesetzt“, mit Abweichungen

## Ablage
- `Edit.vue` (710 Zeilen) soll nicht wachsen. Kopfleiste, Banner und „Weitere Angaben“ als Komponenten unter `components/edit/`.
- `TagPicker` unter `components/common/` oder `components/recipe/ui/`.
- Den Parser als `js/quantity.ts` mit Spec ablegen.
- Specs neben den Modulen.

## Nicht in diesem Auftrag
- Zutat- und Schrittzeilen, ⋯-Menü je Zeile, Mengen der Zutaten (U.6)
- Abschnitte (U.19)
- Tag-Bedienung an der Karte (U.14)
- Anlegen erst beim Speichern, Duplizieren (7.1)
- KI-Import-Dialog (U.7)
- Speicherlogik (`saveRecipe`, Vormerkung)

## Entscheidungen, die ich treffe
- keine (D7–D12 entschieden)

## Fallstricke
- **W.47 läuft parallel** bzw. ist gerade abgeschlossen und ändert `recipeStore.ts` (`roleKnown`) und `ProfileView.vue`. Keine Überschneidung erwartet. Vor dem Bericht `main` hereinholen, falls W.47 gemergt ist.
- **Router-Guard und offene Rückfragen:** Der Host aus U.11 schließt bei jeder Navigation alle offenen Rückfragen (`router.beforeEach`). Das Verlassen-Sheet läuft in `onBeforeRouteLeave`, also vorher. Prüfen und testen, dass es dadurch nicht sofort geschlossen wird und dass „Speichern“ bzw. „Verwerfen“ die Navigation danach fortsetzt, ohne eine zweite Rückfrage.
- **`isDirty` nach Verwerfen und Rückgängig:** Editor, Entwurf und Verlauf (`useEditHistory`, ↶ ↷) müssen zusammenpassen. Verwerfen leert den Verlauf nicht unbemerkt, oder es ist dokumentiert.
- **Speichern ist abgesichert:** Seit W.38/W.40 gelten `IncompleteRecipeError` und 422 beim Leeren. Die Meldungen aus `saveFailedMessage` übernehmen, nicht neu formulieren.
- **iOS:** Die Prüfungen aus Konzept 9, Nr. 5–7 (Zurück-Geste, Sheet mit Tastatur, 375 pt) gehen nur am Gerät. Im Bericht als offen für meine Sichtprüfung aufführen.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Kopfleiste mit Status nach 4.4; 🗑 entfernt; ⋮ mit Vorschau und „Änderungen verwerfen …“
- Verlassen-Sheet bei allen Wegen; `useUnsavedGuard` und die ESLint-Ausnahme entfernt; `window.confirm` nirgends mehr
- Banner mit Zeitpunkt, Verwerfen mit Rückgängig; `useDraft` mit `draftState` und gefangenem `setItem`
- Seitenreihenfolge nach 5.6; Parser für Ergibt; `TagPicker` im Editor
- Tests und Screenshots wie oben; Liste der Geräteprüfungen im Bericht
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
