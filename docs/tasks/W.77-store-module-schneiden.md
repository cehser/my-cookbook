# Auftrag W.77: Store-Module schneiden

> Erstellt 2026-11-26 vom Master · Roadmap: `ROADMAP.md` Punkt W.77 · Basis: `main@49faf78` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Die zentralen Store-Dateien werden vor 12.8 und 12.9 verkleinert, ohne dass sich das Verhalten ändert. Danach finden neue Schritte einen klaren Ort, statt den Store weiter wachsen zu lassen.

Stand nach 12.6:

| Datei | Zeilen |
|---|---|
| `store/recipeStore.ts` | 1157 |
| `store/pendingCreates.ts` | 806 |
| `store/pendingUpdates.ts` | 603 |
| `store/localUpdates.ts` | 367 |
| `store/saveRecipe.ts` | 297 |

## Erst lesen
- Berichte W.62 und W.73 (Muster Host-Schnittstelle: `TransferHost`, `FavoriteHost`, `DeleteHost`, `RevisionHost`)
- Prüferbefunde 12.5 und 12.6, Schnitt-Vorschlag. Der Master fasst sie hier zusammen:
  - `pendingUpdates.ts`: Übertragungsteil (`prepareSend`, `settleSent`, `rebase`, `mark`, `transferUpdates`, Fehlerbehandlung) → z. B. `store/updateTransfer.ts`. Das Vormerkmodul bietet dafür eine schmale Schreib-API.
  - `pendingCreates.ts`: „Anlegen mit Client-ID“ (`createWithClientId`, `pushUpdate`, `CreateOutcome`) → z. B. `store/createWithClientId.ts`. Löschpfad (`deleteOnServer`, `creatorBeforeDelete`, `dropAfterDeletion`, `finishDeletion`, `deleteAfterTransfer`) → z. B. `store/pendingCreateDeletes.ts`. `handOverConflict` bzw. `resumeHandOver` als Übergabe zwischen beiden Vormerkungen sinnvoll platzieren.
  - `recipeStore.ts`:
    - `appendRecipe` samt `keepCreateConflict`/`insertCreated` per Host in `store/appendRecipe.ts`
    - „Vergessen“-Block (`forgetRecipe`, `forgetUpdate`, `forgetImages`) bündeln
    - die dreifach wiederholte Ladekette `withoutHeld(withUpdates(withPendingIds(…)))` in **eine** Funktion
    - Host-Fabriken (`localUpdateHost`, `revisionHost`, `transferHost`, `deleteHost`) prüfen, ob sie kompakter gehen
- Rule `.claude/rules/frontend.md`: „Vormerkung“, „Änderungen vormerken“, „Offline speichern“, „Übertragung über Tabs“, „Löschen mit Rückgängig“, „Speichern“
- Specs: `recipeStore.spec.ts`, `localUpdates.spec.ts`, `pendingUpdates.spec.ts`, `transferRun.spec.ts`, `pendingDeletes.spec.ts`, `idbCleanup.spec.ts`

## Auftrag
1. **Schneiden** nach dem Vorschlag oben. Modulnamen und genaue Grenzen legt der Umsetzer fest und begründet sie im Bericht. Ziel ist Zusammenhalt nach Aufgabe, nicht Zeilenzählen.
2. **Pinia-API unverändert:** Alle Store-Aktionen, Getter und Zustandsfelder bleiben, Aktionen als dünne Aufrufe. Komponenten, Views und Composables ändern sich nicht, außer Importpfaden.
3. **Exporte:** Exportierte Funktionen, die Specs direkt importieren, bleiben aus ihrem bisherigen Modul erreichbar. Entweder Re-Export, oder die Specs ziehen mit um und ändern dabei nur Pfade, keine Assertions.
4. **Ladekette:** Eine Funktion für Cache-Vorschau, Cache und API-Pfad. Reihenfolge und Zeitpunkt, insbesondere „nach dem letzten `await`“ beim Listenabruf, bleiben unverändert.
5. **Tests:**
   - Bestehende Assertions bleiben unverändert und grün.
   - Neue Specs nur, wo etwas erst durch den Schnitt getrennt testbar wird.
   - Gegenprobe je neuem Modul: Ein bewusst eingebauter Fehler macht eine Spec rot.
6. **Doku:** Rule `frontend.md` nennt die neuen Module an den passenden Stellen. Veraltete Verweise auf Dateien und Funktionen korrigieren.

## Nicht in diesem Auftrag
- Verhaltensänderungen, auch kleine Verbesserungen. Funde kommen als Folgepunkt in den Bericht.
- Specs aufteilen (`recipeStore.spec.ts` u. a.)
- `saveRecipe.ts` und `localUpdates.ts` nur anfassen, wenn der Schnitt es erfordert

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **Invarianten der Vormerkungen** (Rule „Vormerkung“ und „Änderungen vormerken“) müssen unangetastet bleiben:
  - Single-Flight, `stillOpen`, `settle`, `foreign`, Ersteller-Abgleich, `onlyNew`, `held`
  - `update()`-Änderungsfunktionen synchron
  - Reihenfolge im Lauf
  - „erst `conflict`-Eintrag, dann raus aus `pendingCreates`“
- **Spies in Specs** greifen auf Store-Aktionen (`vi.spyOn(store, …)`). Aufrufe, die Specs abfangen, müssen weiter über die Store-Aktion laufen, nicht direkt ins Modul (Muster W.62, `transferRun`).
- **Importzyklen:** Neue Module dürfen nicht `recipeStore.ts` importieren, nur Typen. Prüfen, z. B. mit `madge` oder `grep`.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- `recipeStore.ts` unter 850 Zeilen, `pendingCreates.ts` und `pendingUpdates.ts` je unter 500, keine neue Datei über ~350
- Pinia-API unverändert, bestehende Assertions unverändert und grün, Gegenproben belegt
- Rule nachgezogen
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
