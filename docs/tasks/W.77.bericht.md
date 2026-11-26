# Bericht W.77: Store-Module schneiden

> Branch `W.77-store-schneiden` · Basis `49faf78` (HEAD-Start `1ba16bb`, dazwischen nur `docs(roadmap)`) · Stand `d4cd091` (+ dieser Bericht) · 2026-11-26 · Dauer: 18:14 – 18:47 (33 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Die drei großen Store-Dateien sind nach Aufgaben geschnitten, ohne Verhaltensänderung: `recipeStore.ts` 1157 → 824, `pendingCreates.ts` 806 → 288, `pendingUpdates.ts` 603 → 393 Zeilen. Kein neues Modul liegt über 315 Zeilen. Pinia-API, Komponenten, Views und Composables sind unverändert. Die dreifache Ladekette ist eine Funktion (`withLocalState`). Die Rule nennt für jeden Ablauf das Modul, in das 12.8/12.9 neue Schritte legen.

## Commits
- `cb26dc1` refactor(frontend): Übertragung vorgemerkter Änderungen in updateTransfer lösen
- `3609e87` refactor(frontend): pendingCreates in Anlegen, Löschpfad und Übertragung teilen
- `dd68133` refactor(frontend): Anlegen, Löschen und Ladepfad aus recipeStore lösen
- `d4cd091` docs(frontend): neue Store-Module in Rule und Plan 12 nachziehen
- (dieser Bericht)

## Verifikation
- `npm run lint:check` → grün
- `npm run typecheck` → grün
- `npm test` → erster Lauf (Seed 1795715028256) 1 rot: `Edit.spec.ts` „12.6: offline speichern im Editor > Kopfleiste: „Geändert auf diesem Gerät“ bei offener Änderung, auch bei Konflikt“. Mit demselben Seed nicht reproduzierbar (ganze Suite 1444/1444 grün, `Edit.spec.ts` allein 3 × 94/94 grün), laut Rule also wackelig, nicht reihenfolgeabhängig. `Edit.spec.ts` mockt den Store vollständig, `Edit.vue` und die Composables sind unverändert (siehe Folgepunkte). Weiterer voller Lauf: 96 Dateien, 1444/1444 grün.
- `npm run build` → grün
- Importzyklen: Skript über alle Laufzeit-Importe unter `src/` (ohne `import type`) → keine Zyklen. Gegenprobe: Ein eingebauter Import `pendingCreates → createTransfer` meldet drei Zyklen. Neue Module importieren `recipeStore.ts` nur als Typ (`loadSources.ts`: `DataSource`).
- Gegenproben (Fehler eingebaut, volle Suite, danach zurückgesetzt; Arbeitsbaum danach sauber):
  - `updateTransfer.ts`: `settleSent` entfernt den Eintrag nicht → 11 rot (`pendingUpdates.spec`, `localUpdates.spec`). `prepareSend` persistiert die `changeId` nicht → **grün**, Lücke schon vor W.77 (Folgepunkt).
  - `pendingUpdates.changeEntry`: `remove` schreibt nicht → 11 rot
  - `createWithClientId.ts`: `onlyNew` ohne Bearbeitungsprüfung → 2 rot (`recipeStore.spec`)
  - `pendingCreateDeletes.ts`: fremdes Rezept bekommt `DELETE` → 3 rot (`pendingDeletes.spec`, `recipeStore.spec`). `DELETE` trotz laufender Übertragung → 28 rot.
  - `createTransfer.ts`: halbe Übergabe nicht fortgesetzt → 1 rot (`pendingUpdates.spec`)
  - `appendRecipe.ts`: lokale Anlage ohne `pendingIds` → 4 rot. `insertCreated` ohne Listen-Revision → 1 rot (`localUpdates.spec`).
  - `deleteRecipe.ts`: unlesbare Vormerkung wie nicht vorgemerkt → 1 rot (`recipeStore.spec`). `forgetRecipe` lässt die Markierung stehen → 1 rot (`localUpdates.spec`).
  - `loadSources.ts`: Ladekette ohne `withoutHeld` → 4 rot (`pendingDeletes.spec`). Cache-Pfad ohne Vormerkungen → 3 rot (`recipeStore.spec`). `showCachedData` ohne Schutz vor verbindlichen Daten → **grün**, Lücke schon vor W.77 (Folgepunkt).
- Bestehende Specs: einzige Änderung ist `transferRun.spec.ts` (nur Mock- und Importpfade: `transferPending` aus `@/store/createTransfer`, `transferUpdates` aus `@/store/updateTransfer`); keine Assertion geändert
- Sichtprüfung: keine (Refactor ohne Oberfläche)
- Prüfzeit: ~3 min (Lint 99 s, Typecheck 17 s, Tests 14 s, Build 52 s); größter Posten: Lint
- Tests: +0 / −0 (1444); Suite vorher nicht gemessen, nachher 12,0 s (Vitest `Duration`); langsamste: `useToast zeigt die Meldung an und blendet sie nach 5 s aus` 0,46 s, `useToast Hover hält den Countdown an …` 0,21 s, `Edit: verlinktes Bild entfernen … Foto ersetzt den Link …` 0,19 s
- Prüfskripte: nur Scratchpad (Zyklenprüfung `cycles.mjs`, Gegenproben `probes.ps1`)

## Struktur und Doku
- Zeilen: `recipeStore.ts` 824, `pendingCreates.ts` 288, `pendingUpdates.ts` 393
- Neue Module und Grenzen:
  - `store/updateTransfer.ts` (251): `transferUpdates` samt `prepareSend`, `settleSent`, `rebase`, `mark`, Fehlerbehandlung, `UpdateHandlers`, `UpdateReport`. Die Vormerkung bietet dafür die Schreib-API `changeEntry(sub, uuid, fn)`: eine Transaktion, synchrone Änderungsfunktion, `write: "update" | "remove"`. Dazu kommen `storable`, `rememberSent`, `uuidOf`. Das generische `change` bleibt privat.
  - `store/createWithClientId.ts` (144): `createWithClientId`, `pushUpdate`, `CreateOutcome`. `ExistingRecipeError` bleibt bei den übrigen Fehlerklassen in `pendingCreates.ts`, die Specs importieren es von dort.
  - `store/pendingCreateDeletes.ts` (136): `deleteOnServer`, `creatorBeforeDelete`, `dropAfterDeletion`, `dropEntry`, `finishDeletion`, `deleteAfterTransfer`
  - `store/createTransfer.ts` (315): `transferPending` (Single-Flight), `TransferReport`, `TransferHandlers` und die **Übergabe** an `pendingUpdates` (`handOverConflict`, `finishHandOver`, `resumeHandOver`). Die Übergabe gehört zum Lauf: Sie entsteht nur im Lauf, braucht `settle` und `deleteAfterTransfer` wie `transferOne` und hält die Reihenfolge „erst `conflict`-Eintrag, dann raus aus `pendingCreates`“ an einer Stelle.
  - `store/appendRecipe.ts` (154): `appendRecipe`, `keepCreateConflict`, `insertCreated`, `AppendResult`
  - `store/deleteRecipe.ts` (144): `deleteRecipe` und der gebündelte Vergessen-Block (`forgetRecipe`, `forgetUpdate`, `forgetImages`), `DeleteResult`
  - `store/loadSources.ts` (250): `showCachedData`, `loadSettings`, `loadRecipes`, `loadRecipesFromApi`, `DEFAULT_SETTINGS`, `apiListIds`/`inApiList` sowie die **Ladekette** `withLocalState(host, recipes, { pending?, updates, held })`. Sie arbeitet synchron und behält die Reihenfolge `withPendingIds` → `withUpdates` → `withoutHeld` bei. Die Cache-Vorschau ruft sie ohne `pending` auf, wie bisher ohne `withPendingIds`. Die Lesungen davor bleiben je Pfad unverändert (Vorschau parallel, Cache und API nacheinander, `held` zuletzt). Im API-Pfad folgt die Kette weiter direkt auf das letzte `await`.
- **Schichtung statt Re-Exporten:** `pendingCreates.ts` ist die unterste Schicht. Die drei neuen Module importieren nur sie. Den Tab-Zustand (`removing`, `deleting`, `transferring`) teilen sie über `isRemoving`, `setDeleting`, `setTransferring` und `isTransferring`. Ein Re-Export von `transferPending` aus `pendingCreates.ts` hätte einen Laufzeitzyklus erzeugt. Deshalb ziehen die Aufrufer die Pfade nach: `recipeStore`, `transferRun`, `appendFeedback` (`TransferReport`) und `transferRun.spec`. `AppendResult` und `DeleteResult` bleiben per `export type` aus `recipeStore.ts` erreichbar.
- **Host-Form:** `appendRecipe.ts`, `deleteRecipe.ts` und `loadSources.ts` bekommen den Store selbst als Host (`AppendHost`, `RecipeDeleteHost`, `LoadHost`). Das sind strukturelle Schnittstellen aus Zustandsfeldern und Aktionen. Sie setzen viele Felder, eine Fabrik hätte je 15–30 Zeilen gekostet. Aufrufe zwischen den Schritten (`insertCreated`, `keepCreateConflict`, `refreshUpdates`, `forgetRecipe`/`forgetImages`/`forgetUpdate`, `withPendingIds`, `withUpdates`, `loadRecipesFromApi`, `prefetchRecipeDetails`) laufen über die Store-Aktionen. Spies greifen damit weiter. Typecheck ohne Zirkelfehler.
- **Bestehende Host-Fabriken geprüft** (`localUpdateHost`, `revisionHost`, `transferHost`, `deleteHost`): nicht verändert. Kompakter ginge es nur, wenn sie ebenfalls auf den Store als Host umgestellt würden. Dafür müssten sich die Schnittstellen in `localUpdates.ts`, `listRevisions.ts`, `transferRun.ts` und `scheduledDeletes.ts` ändern. Sie nutzen Getter-Funktionen und Rückrufe ohne 1:1-Gegenstück im Store (`onRejected`, `onTransferReport`, `setRevisions`, `hasOpenUpdate`, `readOpenUpdate`, `loadServer`, `dropRow`). Die Specs mit Host-Fakes (`transferRun.spec`, `favorites.spec`) müssten umgebaut werden. `localUpdates.ts` war ausdrücklich nur bei Bedarf anzufassen. Die Einsparung läge bei ~20 Zeilen.
- Nebenbei: zwei aufeinanderfolgende JSDoc-Blöcke an `transferPending` zu einem zusammengeführt (nur Kommentar)
- Rule `.claude/rules/frontend.md`: neuer Abschnitt „Store-Module“ (wo neue Schritte hingehören, beide Host-Formen, keine Laufzeitimporte des Stores). Verweise nachgezogen in „Rezept anlegen“, „Vormerkung“, „Löschen mit Rückgängig“, „Änderungen vormerken“, „Offline speichern“ und „Löschen“.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **Über den Schnitt-Vorschlag hinaus**, sonst wäre der Richtwert < 850 nicht erreicht worden (nach `appendRecipe.ts` allein ~1070 Zeilen):
  - Ladepfad nach `store/loadSources.ts`. Das war der Folgepunkt aus W.62, und dort sitzt auch die Ladekette.
  - `deleteRecipe` zusammen mit dem Vergessen-Block nach `store/deleteRecipe.ts`. Das ist die Bündelung aus dem Vorschlag, mit dem Ablauf, der sie aufruft.
  - Übertragung der Anlagen in ein eigenes Modul `createTransfer.ts`, statt sie in `pendingCreates.ts` zu lassen. Nur so kommen die Module ohne Importzyklus aus (siehe „Schichtung“).
- **Neue Host-Form** (Store als strukturelle Schnittstelle) neben dem Fabrik-Muster aus W.62/W.73, begründet oben. Lässt sich bei Bedarf in Fabriken zurückbauen (~60 Zeilen mehr im Store, dann knapp unter 850).
- Kein neuer Spec: Die neuen Module decken die bestehenden Store-Specs ab, belegt durch die Gegenproben. `withLocalState` und `changeEntry` wären jetzt einzeln testbar. Ein eigener Spec hätte nur die Fälle der Store-Specs wiederholt.

## Nachgetragen in Specs/Plänen
- `docs/plans/konzept-offline-bearbeitung.md`: veraltete Zeilenangaben zu `appendRecipe` und `transferOne`/`pushUpdate` durch Modulnamen ersetzt (Ist-Stand-Tabelle und 3.1)

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Testlücke** (bestand vor W.77): Dass `prepareSend` die `changeId` vor dem PUT in `sentChangeIds` persistiert, prüft keine Spec. Der 409-Fall nutzt die zurückgegebene Kopie. Vorschlag: In `pendingUpdates.spec` den IDB-Stand während des hängenden PUT prüfen · XS
- **Testlücke** (bestand vor W.77): `showCachedData` übernimmt nach den Lesungen nur bei `dataSource === "none"`. Ohne die Prüfung bleibt alles grün. Vorschlag: Vorschau, deren Lesung erst nach `loadSettings`/`loadRecipes` aus der API endet · XS
- **Wackeliger Test** `Edit.spec.ts` „Kopfleiste: „Geändert auf diesem Gerät“ … auch bei Konflikt“ (Seed 1795715028256, nicht reproduzierbar; zwei `render()` in einem Test). Beobachten, bei Wiederholung untersuchen · XS
- Bestehende Host-Fabriken auf den Store als Host umstellen (siehe oben), nur wenn eine einheitliche Form gewünscht ist · S
- `recipeStore.spec.ts` aufteilen (wie im Auftrag ausgeschlossen, seit W.62 offen) · S

## Status je Roadmap-Punkt
- `W.77` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.77 Store-Module schneiden (recipeStore 1157 → 824, pendingCreates 806 → 288, pendingUpdates 603 → 393; 7 neue Module) · 2026-11-26 · <sha Bericht>`
