# Bericht W.73: `recipeStore.ts` und `Edit.vue` schneiden

> Branch `W.73-schneiden` · Basis `862b7dc` (+ `9ec9da6` docs(roadmap)) · Stand `3fa9fab` · 2026-11-24 · Dauer: 21:36 – 21:47 (11 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Speichern und die Pflege der Listen-Revisionen liegen jetzt in `store/listRevisions.ts` (Host-Schnittstelle `RevisionHost` nach dem Muster aus W.62), der Speichern-Ablauf des Editors in `composables/useEditSave.ts`. `recipeStore.ts` hat 966 → 844 Zeilen, `Edit.vue` 603 → 476. Pinia-API, Props und alle Specs sind unverändert, das Verhalten auch.

## Commits
- `43c370a` refactor(frontend): Speichern und Listen-Revisionen aus dem Store lösen
- `5d18bd5` refactor(frontend): Speichern im Editor in useEditSave lösen
- `3fa9fab` docs(frontend): neue Module listRevisions und useEditSave in der Rule

## Verifikation
- `npm run lint:check` → sauber
- `npm run typecheck` → sauber
- `npm test` → 92 Dateien, 1331/1331 grün (Seed 1795553093058), 14,0 s
- `npm run build` → erfolgreich
- Gegenproben (jeweils danach zurückgesetzt):
  - `listRevisions.ts`: In `noteServerVersion` die Zeile `revisions()[…] = detail.revision` entfernt → `recipeStore.spec.ts` 2 rot („409: failed mit ConflictError, Liste und Detail-Cache zeigen den Server“, „Tag-PUT 409: Karte zeigt den Serverstand“)
  - `useEditSave.ts`: Aufruf von `resolveConflict` im `finally` entfernt → `Edit.spec.ts` 8 rot, `EditLeave.spec.ts` 1 rot
  - `useEditSave.ts`: `lastUpdated` an der gesendeten Kopie entfernt → `Edit.spec.ts` 1 rot („lastUpdated nur an der gesendeten Kopie …“)
- Sichtprüfung: keine (reine Umstrukturierung ohne Oberflächenänderung)
- Prüfzeit: ~1 min (Lint + Typecheck 25 s, Tests 15 s, Build 21 s); größter Posten: Lint + Typecheck
- Tests: +0 / −0; Suite vorher nicht gemessen, nachher 14,0 s; langsamste: `useToast zeigt die Meldung an und blendet sie nach 5 s aus` 0,26 s, `Edit: Zeilen (U.6) leere Zeilen fallen vor dem Speichern weg …` 0,21 s
- Prüfskripte: nur Scratchpad

## Struktur und Doku
- Neue Module:
  - `frontend/src/store/listRevisions.ts` (268 Zeilen): `RevisionHost`, `keepListRevisions`, `loadCompleteEntry`, `applySaved`, `noteServerVersion`, `saveRecipe` (Ablauf von `setRecipe`), `saveTags` (Ablauf von `setRecipeTags`), `adoptLinkedImage` samt `AdoptResult`
  - `frontend/src/composables/useEditSave.ts` (195 Zeilen): `saveRecipe`, `saveExisting`, `resolveConflict`, `saving`, `NOT_LOADABLE_TEXT`
- Keine Duplikate.
- `listRevisions` bleibt Pinia-Zustand: Specs setzen ihn direkt (`store.listRevisions = …`). Das Modul ändert ihn über den Host an Ort und Stelle bzw. per `setRevisions`.
- Store-Aktionen bleiben als dünne Aufrufe erhalten, auch `applySaved` und `noteServerVersion`. Die ausführliche Doku zu `noteServerVersion` und `adoptLinkedImage` steht jetzt am Modul, im Store nur ein Verweis.
- Rule `.claude/rules/frontend.md` nachgetragen in „Neues Rezept im Editor“, „Speichern“ und „Basis im Editor“.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Kein eigener Spec für `useEditSave`: `Edit.spec.ts`, `EditLeave.spec.ts` und `EditNew.spec.ts` decken den Ablauf vollständig über die View ab, belegt durch die Gegenproben. Ein Spec ohne View hätte dieselben Fälle mit Fakes für Basis, Fotos, Store und Rückfrage wiederholt, ohne neue Abdeckung.
- Der Store-Schnitt geht etwas über die vier genannten Teile hinaus: `setRecipe`, `applySaved` und `adoptLinkedImage` sind mitgegangen, wie im Auftrag als Prüfpunkt vorgesehen. Ohne sie läge der Store bei ~895 Zeilen, über dem Richtwert 850. Alle drei pflegen ebenfalls `listRevisions`.

## Nachgetragen in Specs/Plänen
- nichts. Plan 12 benennt die Einhängepunkte für 12.5 in `runTransfer`/`TransferHost` und `saveChange`; keiner davon hat sich verschoben.

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- Plan 12 (`konzept-offline-bearbeitung.md`) verweist an mehreren Stellen mit Zeilennummern, die schon vor W.73 nicht mehr stimmten, z. B. Z. 12 `recipeStore.appendRecipe (Z. 553–601)` und Z. 28 `Edit.vue Z. 175–192`. Vorschlag: durch Symbolnamen ersetzen · XS (Doku)

## Status je Roadmap-Punkt
- `W.73` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.73 recipeStore.ts und Edit.vue schneiden · 2026-11-24 · 3fa9fab`
