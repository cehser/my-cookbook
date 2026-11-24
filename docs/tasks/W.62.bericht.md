# Bericht W.62: `recipeStore.ts` schneiden

> Branch `W.62-recipestore-schneiden` · Basis `cc2df2f` (HEAD-Start `94f8375`, dazwischen nur `docs(roadmap)`) · Stand siehe Commits · 2026-11-24 · Dauer: 13:50 – 14:07 (17 min, davon Warten an Checkpoints 0 min) · Status: teilweise (Richtwert Zeilenzahl verfehlt, sonst fertig)

## Ergebnis
Übertragung, Detail-Laden und Favoriten-Ablauf liegen in eigenen Modulen; der Store hält dafür nur dünne Aktionen, die Pinia-API ist unverändert. `recipeStore.ts` schrumpft von 942 auf 828 Zeilen (−12 %), der Richtwert < 750 ist **nicht** erreicht. 12.5 hängt seine Änderungen künftig in `runTransfer` (`store/transferRun.ts`) ein, 12.3 arbeitet in `store/recipeDetails.ts`.

## Commits
- `bf595c0` refactor(frontend): Übertragung und Detail-Laden aus recipeStore auslagern
- `c734677` refactor(frontend): Favoriten-Ablauf aus recipeStore auslagern
- `32d92d8` docs(frontend): Rule und Plan 12 auf die neuen Store-Module nachziehen
- (dieser Bericht)

## Verifikation
- `npm run lint:check` → grün
- `npm run typecheck` → grün
- `npm test` → 1162 Tests grün, 12,4 s
- `npm run build` → grün
- Gegenproben (Abweichung im neuen Modul muss rot machen):
  - `transferRun.ts`: `notePending` nach Ablehnung unterdrückt → 2 Specs rot (`recipeStore`/`pendingFavorites`); `pendingIds` aus der Warteliste genommen → nur die neue Spec rot (3); `imageUploadReport`-Bedingung verfälscht → nur die neue Spec rot (1)
  - `recipeDetails.ts`: `listOnly → null` entfernt → 1 Spec rot; `isComplete` entfernt → **keine** Spec rot (Lücke bestand schon vorher, siehe Folgepunkte)
  - `favorites.ts`: Warten auf `isPending` entfernt → 1 Spec rot; 4xx-Zweig von `loadFavorites` entfernt → **keine** Spec rot (Lücke bestand schon vorher)
- Bestehende Specs unverändert (kein Diff an vorhandenen `*.spec.ts`); Mock-Pfade mussten nicht wandern, die Specs mocken die tieferen Module (`offlineCache`, `api/*`, `auth/session`), die auch die neuen Module importieren.
- Sichtprüfung: keine (reiner Refactor ohne Oberfläche)
- Prüfzeit: ~1,5 min (Lint+Typecheck 25 s, Tests 14 s, Build 33 s); größter Posten: Build
- Tests: +6 / −0 (`store/transferRun.spec.ts`); Suite vorher nicht gemessen, nachher 12,4 s; langsamste Tests nicht erhoben (Vitest-Ausgabe ohne Einzelzeiten)
- Prüfskripte: nur Scratchpad (Gegenproben per Textersetzung, danach zurückgesetzt)

## Struktur und Doku
- Neue Module:
  - `store/transferRun.ts` (125 Z.): `runTransfer(host: TransferHost)` mit der Abfolge aus `transferPendingLocked`; `waitingRecipes` (gemeinsame Warteliste: vorgemerkte und gelöschte Rezepte, optional zusätzliche IDs, erst nach dem Lesen abgefragt wie vorher `this.pendingIds`); `transferOwnFavorites`, `uploadOwnImages`
  - `store/recipeDetails.ts` (87 Z.): `loadCompleteRecipe`, `loadRecipeDetailFromApi`, `prefetchRecipeDetails` unverändert samt `isComplete`
  - `store/favorites.ts` (103 Z.): `loadFavorites`, `ownPendingFavorites`, `saveFavorite` über `FavoriteHost`
- Schnittstelle wie `DeleteHost`: `transferHost()` und `favoriteHost()` im Store. Favoriten, Fotos und fällige Löschungen ruft `runTransfer` über die Store-Aktionen auf, nicht direkt: `pendingFavorites.spec.ts` spioniert `store.uploadQueuedImages` und `store.flushDueDeletes`.
- `knownSub` ersetzt das doppelte `this.userSub ?? currentUserSub()` in `uploadQueuedImages` und `forgetImages`.
- `transferPendingLocked` bleibt als Name und Einhängepunkt bestehen, delegiert an `runTransfer`.
- `favorites.ts` importiert `type DataSource` aus `recipeStore.ts` (nur Typ, kein Laufzeitzyklus).
- Rules: `.claude/rules/frontend.md` nachgetragen („Fotos nach dem Speichern“, „Speichern“, „Favoriten“, „Übertragung über Tabs“); `paths: frontend/**` deckt die neuen Module ab, keine Änderung nötig.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **Favoriten zusätzlich ausgelagert** (`store/favorites.ts`, eigener Commit `c734677`): Nach den drei beauftragten Schritten stand der Store bei 867 Zeilen. Der Favoriten-Ablauf liegt fachlich neben Vormerkung und Übertragung und lässt sich nach demselben Host-Muster ohne Verhaltensänderung lösen. Lässt sich bei Bedarf einzeln zurücknehmen.
- **Richtwert < 750 verfehlt** (828): Die Host-Schnittstellen kosten selbst Zeilen. Weiter schneiden hieße, den Ladepfad (`loadSettings`, `loadRecipes` samt Rückfall, ~80 Z.) herauszulösen; das berührt `loadAllOnce` und lag mir zu weit außerhalb der beauftragten Schritte. Vorschlag unten.

## Nachgetragen in Specs/Plänen
- `docs/plans/konzept-offline-bearbeitung.md`: Einhängepunkt 12.5 jetzt `runTransfer` in `store/transferRun.ts` (3.1); veraltete Zeilenangaben zu `uploadQueuedImages`, `prefetchRecipeDetails` und `isComplete` durch Modulnamen ersetzt

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Ladepfad auslagern** (`loadSettings`, Cache-/localStorage-/Beispiel-Rückfall aus `loadRecipes`, evtl. `showCachedData`) in z. B. `store/loadSources.ts`, damit der Store unter 750 Zeilen kommt · S
- **Testlücken schließen** (bestanden schon vor W.62, eine Gegenprobe blieb grün): `prefetchRecipeDetails` überspringt nur mit Zutatmengen (`isComplete`), wird aber mit 12.3 ohnehin ersetzt; `loadFavorites` bei 4xx leert die Favoriten · XS
- `recipeStore.spec.ts` (2240 Z.) aufteilen, wie im Auftrag ausgeschlossen · S

## Status je Roadmap-Punkt
- `W.62` teilweise (Richtwert Zeilenzahl verfehlt; Auslagerung, Duplikate, API, Specs und Doku fertig)

## Vorschlag Roadmap-Zeilen
`- [x] W.62 recipeStore.ts schneiden (transferRun.ts, recipeDetails.ts, favorites.ts; 942 → 828 Z.) · 2026-11-24 · <sha Bericht>`
