# Auftrag W.73: `recipeStore.ts` und `Edit.vue` schneiden

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt W.73 · Basis: `main@862b7dc` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
`store/recipeStore.ts` (966 Zeilen) und `views/Edit.vue` (603 Zeilen) werden vor 12.5 kleiner, ohne dass sich das Verhalten ändert. 12.5 und 12.6 bringen weitere Logik für Speichern und Übertragung; die soll in eigenen Modulen landen, nicht im Store bzw. in der View.

## Erst lesen
1. Bericht W.62 (`docs/tasks/W.62.bericht.md`): Muster Host-Schnittstelle (`TransferHost`, `FavoriteHost`, `DeleteHost`).
2. Rule `.claude/rules/frontend.md`: „Speichern“, „Bedingtes Speichern und Konflikt“, „Basis im Editor“, „Entwurf und Verlassen im Editor“.
3. Code:
   - `store/recipeStore.ts`
   - `store/recipeDetails.ts`, `store/saveRecipe.ts`, `store/listSync.ts`
   - `views/Edit.vue`
   - `composables/useEditBase.ts`, `useEditImages.ts`, `useEditLeave.ts`
   - Specs `recipeStore.spec.ts`, `Edit.spec.ts`, `EditLeave.spec.ts`, `EditNew.spec.ts`

## Auftrag
1. **Store:**
   - In ein eigenes Modul, z. B. `store/listRevisions.ts` oder als Teil von `listSync.ts`:
     - `listRevisions` samt Pflege
     - `noteServerVersion`
     - die bedingte Logik des Tag-PUT
     - `loadCompleteEntry`
   - Die Anbindung läuft über eine Host-Schnittstelle wie in W.62.
   - Prüfen, ob weitere zusammenhängende Teile mit wenig Aufwand mitgehen, z. B. `applySaved` bzw. Speichern-Nachbereitung. Nicht weiter schneiden, als nötig ist, um den Richtwert zu erreichen.
2. **Editor:** `saveRecipe`, `saveExisting` und `resolveConflict` samt Zustand in ein Composable `composables/useEditSave.ts`, das auf `useEditBase` aufsetzt. `Edit.vue` hält nur noch die Aufrufe, wie bei `useEditImages` und `useEditLeave`.
3. **Pinia-API und Props unverändert:** Alle Store-Aktionen bleiben als dünne Aufrufe erhalten. Komponenten, Views und Specs, die den Store nutzen, ändern sich nicht. Ausnahmen sind Mock-Pfade, falls ein Import wandert.
4. **Tests:** Die bestehenden Specs bleiben grün, ohne geänderte Assertions. Neue Specs nur dort, wo etwas erst durch den Schnitt getrennt testbar wird (z. B. `useEditSave` ohne View).
5. **Doku:** Rule `frontend.md` nennt die neuen Module an den passenden Stellen. Plan 12 nur nachziehen, wenn dort Einhängepunkte für 12.5 benannt sind, die sich verschieben.

## Nicht in diesem Auftrag
- Verhaltensänderungen, auch kleine Verbesserungen. Funde kommen als Folgepunkt in den Bericht.
- `recipeStore.spec.ts` bzw. `Edit.spec.ts` aufteilen
- 12.5-Logik

## Entscheidungen, die ich treffe
- keine. Modulnamen und Schnittstelle legt der Umsetzer fest.

## Fallstricke
- **Reaktivität:** Ausgelagerter Zustand des Editors (Basis, `sent`, Sheet-Zustand) muss reaktiv bleiben, wo die View ihn anzeigt (Status in der Kopfleiste, `isDirty`). Kein Kopieren von Refs in einfache Variablen.
- **Reihenfolge im Speichern-Ablauf:** Unverändert lassen. Das betrifft `dropEmptyRows` vor dem Vergleich, `dropLinkedImage` um das Speichern, `flushDraft` bzw. `draftBase` nach einem Basiswechsel, das Konflikt-Sheet erst nach dem Verlassen-Sheet und `lastUpdated` nur an der gesendeten Kopie.
- **Spec-Mocks** zielen auf Modulpfade. Gegenprobe: Ein bewusster Fehler im neuen Modul muss eine Spec rot machen.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- `recipeStore.ts` deutlich kleiner (Richtwert < 850 Zeilen), `Edit.vue` < 500 Zeilen; keine neue Datei über ~300 Zeilen
- Pinia-API unverändert, bestehende Assertions unverändert und grün, Gegenproben belegt
- Rule nachgezogen
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
