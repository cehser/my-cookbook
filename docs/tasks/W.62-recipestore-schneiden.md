# Auftrag W.62: `recipeStore.ts` schneiden

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt W.62 · Basis: `main@cc2df2f` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
`store/recipeStore.ts` (~940 Zeilen) wird kleiner und übersichtlicher, ohne dass sich das Verhalten ändert. Danach können 12.3 und 12.5 in eigenen Modulen arbeiten, statt den Store weiter wachsen zu lassen.

## Erst lesen
1. Rule `.claude/rules/frontend.md`: „Vormerkung“, „Übertragung über Tabs“, „Favoriten“, „Aufräumen beim Start“
2. `docs/DEVELOPMENT-GUIDELINES.md` (Named Exports, Pinia)
3. Code:
   - `store/recipeStore.ts`
   - die schon ausgelagerten Module als Muster (`pendingFavorites.ts`, `imageUploads.ts`, `listSync.ts`, `saveRecipe.ts`, `scheduledDeletes.ts`)
   - `store/recipeStore.spec.ts` (Mocks)

## Auftrag
1. **Übertragung auslagern** in ein eigenes Modul, z. B. `store/transferRun.ts`:
   - die Abfolge aus `transferPendingLocked`: fällige Löschungen, Anlagen, Favoriten, Fotos
   - `transferFavorites` und `uploadQueuedImages` mit ihren Wartelisten
   - Den Store an das Modul binden wie bei `deleteHost()`, also über eine kleine Schnittstelle (Callbacks bzw. Host), nicht über Store-Interna.
2. **Duplikate auflösen:**
   - `knownSub` ersetzt das zweite `this.userSub ?? currentUserSub()` in `uploadQueuedImages` und die Stelle um Z. 542.
   - Die Wartelisten von Favoriten und Uploads (vorgemerkte und gelöschte Rezepte) kommen aus einem gemeinsamen Helfer. Der Unterschied bleibt erhalten: Favoriten warten zusätzlich auf `this.pendingIds`.
3. **Detail-Laden auslagern** in ein eigenes Modul, z. B. `store/recipeDetails.ts`: `loadCompleteRecipe`, `loadRecipeDetailFromApi` und `prefetchRecipeDetails`. 12.3 baut darauf auf. Die Logik bleibt unverändert, auch `isComplete`.
4. **Pinia-API bleibt gleich:**
   - Alle bisherigen Store-Aktionen bleiben bestehen, als dünne Aufrufe. Komponenten und Views ändern sich nicht.
   - `transferPending` bleibt unter `withTransferLock`.
   - Der Einhängepunkt für 12.5 bleibt benannt (Plan 12, 3.1: `transferPendingLocked`). Wenn er sich verschiebt, den Plan dort nachziehen.
5. **Tests:**
   - Die bestehenden Specs bleiben grün, ohne geänderte Assertions. Angepasst werden dürfen nur Mock-Pfade und Importe.
   - Neue Module bekommen eigene Specs nur für das, was jetzt erst getrennt testbar wird, z. B. die gemeinsame Warteliste.
6. **Doku:**
   - Die Rule `frontend.md` nennt die neuen Module dort, wo sie heute auf `recipeStore.ts` verweist.
   - `paths:` der Rule prüfen.

## Nicht in diesem Auftrag
- Verhaltensänderungen jeder Art, auch kleine Verbesserungen. Funde als Folgepunkt in den Bericht.
- `recipeStore.spec.ts` (2240 Zeilen) aufteilen
- Revision im Detail-Cache (12.3)

## Entscheidungen, die ich treffe
- keine. Modulnamen und Schnittstelle legt der Umsetzer fest, die Pinia-API bleibt.

## Fallstricke
- **`this` in Pinia-Aktionen:** Ausgelagerte Funktionen bekommen, was sie brauchen, ausdrücklich übergeben (Host bzw. Callbacks). Nicht den ganzen Store durchreichen.
- **Reihenfolge und Fehlerverhalten des Laufs bleiben gleich.** Dazu gehören:
  - Fehler von Favoriten und Uploads bleiben still.
  - `transferReport` und `imageUploadReport` werden nur unter den bisherigen Bedingungen gesetzt.
  - `notePending` läuft nach Ablehnungen.
- **Spec-Mocks** zielen auf Modulpfade (`vi.mock`). Verschiebt sich ein Import, muss der Mock mitwandern, sonst testen die Specs ins Leere. Gegenprobe: eine bewusst eingebaute Abweichung im neuen Modul muss eine Spec rot machen.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- `recipeStore.ts` deutlich kleiner (Richtwert < 750 Zeilen); keine neue Datei über ~300 Zeilen
- Pinia-API unverändert, bestehende Assertions unverändert und grün
- Duplikate `knownSub` und Warteliste aufgelöst
- Rule nachgezogen
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
