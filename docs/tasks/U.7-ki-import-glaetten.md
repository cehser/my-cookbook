# Auftrag U.7: KI-Import glätten

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.7 · Basis: `main@1ca3aa6` · Aufwand: S–M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Der KI-Import-Dialog passt zu den übrigen Overlays (`AppSheet` aus U.11). Er zeigt während der Erkennung, was passiert, lässt sich abbrechen, und die Seiten eines Foto-Imports lassen sich umsortieren. Der Ablauf danach (Rezept anlegen, Editor) bleibt, bis 7.1 ihn ändert.

## Erst lesen
1. `docs/plans/ux-audit.md`: A-02, A-03, A-04
2. `docs/plans/konzept-editor.md`: 6.2 (KI-Import, A-02 hängt an 7.1)
3. `docs/tasks/U.11.bericht.md`: „Offen und Folgepunkte“ (KI-Import auf `AppSheet`, Kommentar in `useImportPages.ts`), Rule `frontend.md` „Overlays und Rückfragen“
4. Code:
   - `views/HomeView.vue` (`BModal`), `components/features/AIRecipeImport.vue` (362 Zeilen), `ImportPageList.vue`
   - `composables/useImportPages.ts`, `api/ai.ts` (Timeouts)
5. `.claude/rules/ai-import.md`

## Auftrag
1. **Dialog auf `AppSheet`** statt `BModal`:
   - Seiten und Ergebnis bleiben beim Schließen und Wiederöffnen erhalten (heute über `BModal` ohne `lazy`). Den Zustand dafür aus der Komponente heben, z. B. in `useImportPages`, statt den Inhalt dauerhaft gemountet zu halten.
   - Den Kommentar in `useImportPages.ts` anpassen.
2. **Eine Hülle, ein Verb (A-02, nur Texte):**
   - Der doppelte Kartenkopf im Dialog entfällt.
   - Der Tab und der Knopf mit gleichem Text werden aufgelöst.
   - Ein Verb für den Vorgang: „Erkennen“. Der Titel heißt „KI-Import“.
   - Der Ablauf „erkennen → importieren → Editor“ bleibt, bis 7.1 kommt.
3. **Fortschritt und Abbrechen (A-03):**
   - Während der Erkennung steht eine Statuszeile im Dialog: „Rezept wird erkannt …“ mit Dauerhinweis. Den Wert aus den Timeouts und, falls vorhanden, aus Logs ableiten, sonst vorsichtig formulieren.
   - Dazu ein Knopf „Abbrechen“ (`AbortController` im Client). Abbrechen setzt den Dialog in den Zustand vor der Erkennung zurück und behält die Seiten.
   - Dass das Backend nach dem Abbruch weiterläuft, ist hinzunehmen; im Bericht kurz nennen.
4. **Seitenreihenfolge (A-04):**
   - Seiten lassen sich umsortieren: ◀▶ je Seite auf Touch, Ziehen mit SortableJS ab Tablet-Breite.
   - Der Hinweis „in Lesereihenfolge“ steht vor der Auswahl.
5. **Rohantwort (JSON)** bleibt nur für `admin` (U.15).
6. **Tests:**
   - Zustand bleibt beim Schließen und Wiederöffnen erhalten
   - Abbrechen bricht den Request ab und behält die Seiten
   - Umsortieren ändert die Reihenfolge im Request
   - Statuszeile während der Erkennung
   - die bestehenden Tests zum Import (Anlegen, Ablehnung) grün
7. **Screenshots** per `npm run shots`, iPhone hell und dunkel: Dialog mit drei Seiten, Erkennung läuft, Ergebnis.
8. **Doku:** Rule `ai-import.md` bzw. `frontend.md` nachziehen.

## Ablage
- `AIRecipeImport.vue` soll nicht wachsen. Statuszeile und Seitenliste als eigene Komponenten bzw. in `ImportPageList.vue`.
- Zustand in `useImportPages.ts`.

## Nicht in diesem Auftrag
- Direkt in den Editor als Entwurf, ohne „Importieren“ (A-02 Ablauf, 7.1)
- Backend-Abbruch der OpenAI-Anfrage
- Prompt, Modelle, Timeouts im Backend

## Entscheidungen, die ich treffe
- keine. Der Wechsel auf `AppSheet` (C4) war meine Empfehlung beim Zuschnitt; ohne Widerspruch des Nutzers aufgenommen.

## Fallstricke
- **`AppSheet` mountet den Inhalt nur bei offenem Sheet.** Ohne ausgelagerten Zustand gingen Seiten und Ergebnis beim Schließen verloren, und das wäre ein Rückschritt.
- **Laufende Erkennung und Schließen:** Was passiert, wenn das Sheet während der Erkennung geschlossen wird? Weiterlaufen lassen und beim Öffnen das Ergebnis zeigen, wie heute. Bewusst festlegen und testen.
- **Rückfragen und Routenwechsel:** Der Host aus U.11 schließt offene Rückfragen bei Navigation. Der Import navigiert nach dem Anlegen in den Editor. Prüfen, dass dabei nichts hängen bleibt.
- **U.5 läuft parallel im Editor.** Der Import öffnet am Ende den Editor, ändert ihn aber nicht. `HomeView.vue` nur am Dialog anfassen.
- **Testreihenfolge:** Specs setzen ihren Zustand selbst zurück (Rule `frontend.md`).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- KI-Import als `AppSheet`; Zustand bleibt beim Schließen erhalten
- Statuszeile und Abbrechen
- Seiten umsortierbar
- Texte nach A-02
- Tests und Screenshots wie oben
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
