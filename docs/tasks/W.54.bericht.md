# Bericht W.54: Favoriten offline, Vormerkungen tabsicher

> Branch `W.54-favoriten-offline` · Basis `3535d93` (HEAD beim Start `cf2d15a`, nur `docs(roadmap)` dazwischen) · Stand siehe Commits · 2026-11-24 · Dauer: 12:14 – 12:41 (27 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
- **Favoriten:** Ein offline oder bei Ausfall gesetzter bzw. entfernter Stern wird je Rezept und `sub` vorgemerkt (`store/pendingFavorites.ts`, letzter Zustand gewinnt). Übertragen wird er mit Netz in `transferPending`, nach Löschungen und Anlagen. Bis dahin überlagert `loadFavorites` die Serverliste, im API- wie im Cache-Pfad. Ein Favorit eines noch vorgemerkten Rezepts wartet auf dessen Anlage.
- **Tabsicherheit:** `pendingCreates` und `pendingDeletes` schreiben je Änderung in einer IDB-readwrite-Transaktion (`update()`). `store.transferPending` läuft ganz unter dem Web Lock `my-cookbook-transfer` mit `ifAvailable`; ein zweiter Tab überspringt den Lauf.

## Commits
- `f6c4585` refactor(frontend): Vormerkungen per IDB-Transaktion schreiben
- `9617c32` feat(frontend): Lock-Helfer für die Übertragung über Tabs
- `bee23c6` feat(frontend): Favoriten offline vormerken und übertragen
- `ef6e82a` docs: Favoriten-Vormerkung und tabsichere Vormerkungen in Rule und Plan 12
- (dieser Bericht)

## Verifikation
- `npm run lint:check` → grün (20,8 s)
- `npm run typecheck` → grün (15,7 s)
- `npm test` → 86 Dateien, 1153/1153 grün (Seed 1795520378927, 18,1 s, davon vitest 16,0 s). Die geänderten Store-Specs liefen zusätzlich dreimal mit neuem Seed grün (162/162).
- `npm run build` → grün (31,1 s)
- **Gegenproben:**
  - Die Tab-Tests laufen gegen den alten Stand (`cf2d15a`) von `pendingCreates.ts`, `pendingDeletes.ts` und `offlineCache.ts` rot (4/4).
  - Die Überlagerung und der Lock wurden testweise ausgehebelt: 5 Tests schlagen an.
  - Danach ist alles zurückgesetzt.
- Sichtprüfung: keine (keine Oberflächenänderung; der Stern ruft dieselben Store-Aktionen)
- Prüfzeit: ~1,5 min; größter Posten: Build
- Tests: +17 / −0 (transferLock 4, pendingFavorites 7, offlineCache +3, pendingDeletes +1, idbCleanup +2). Suite vorher nicht gemessen, nachher 16,0 s. Langsamste (nicht geändert): `EditNew.spec.ts` „Speichern scheitert: bleibt neu, Entwurf und Foto bleiben“ 0,29 s.
- Prüfskripte: nur Scratchpad

## Struktur und Doku
- **Neue Module:**
  - `store/pendingFavorites.ts` (Vormerkung, Senden, Übertragung, Überlagerung)
  - `store/transferLock.ts` (`withTransferLock`)
  - `store/transferLock.fake.ts` (Fake-LockManager mit `ifAvailable`, nur Specs)
- **Gewachsen:** `recipeStore.ts` +~90 Zeilen (jetzt ~950). Die Favoriten-Aktionen sind dünne Aufrufer; neu sind `transferPendingLocked`, `transferFavorites`, `knownSub`, `ownPendingFavorites` und `saveFavorite`.
- **Bewusste Duplikate:**
  - **Zweiter Lock-Fake** neben dem in `session.spec.ts`: Der alte kann kein `ifAvailable` und übergibt keinen Lock an den Callback. Ihn umzubauen hätte 15 Session-Tests berührt. Zusammenführen → Folgepunkt.
  - **Kleiner `inOrder`-Helfer in `pendingFavorites.ts`:** Er hält die Reihenfolge der Anfragen (`POST`/`DELETE` desselben Sterns), nicht Lesen-Ändern-Schreiben. Ein Ersatz für `locked` ist er nicht.
  - **`isOrphan` in `idbCleanup.ts`** ist aus der bisherigen Upload-Logik herausgelöst und dient jetzt Uploads und Favoriten gemeinsam (kein Duplikat).
- Rules und Plan: nachgetragen in `.claude/rules/frontend.md`:
  - „Vormerkung“ (update(), keine `locked`-Kette, Spec-Mocks)
  - „Löschen mit Rückgängig“
  - neu „Favoriten“ und „Übertragung über Tabs“
  - „Aufräumen beim Start“

## Was entfällt, was bleibt (Auftrag Punkt 7)
- **Entfallen:** alle `locked`-Ketten in `pendingCreates.ts` und `pendingDeletes.ts`.
  - **Schreibende Zugriffe:** `addPending`, `updatePending`, `markDeleted`, `dropEntry`, `markRejected`, `settle` sowie `scheduleDeletion`, `removeEntry`. Die Ketten schützten dort nur den Lese-Schreib-Zyklus, den jetzt die IDB-Transaktion trägt. Jede Änderungsfunktion ist synchron; Sitzung, `sub` und `deepCopyJSON` laufen vorher.
  - **Lesende Zugriffe:** `ownEntries` in beiden Modulen und `stillOpen`.
- **`stillOpen` ohne Kette, entgegen dem Beispiel im Auftrag:** `stillOpen` ist eine einzelne Lesung. Den Schutz vor dem POST tragen drei andere Dinge:
  - IndexedDB hält die Reihenfolge ein: Eine Lesung sieht jede vorher begonnene Änderung, eine Schreibtransaktion wartet auf früher begonnene Lesungen.
  - `transferring`: Eine Löschung nach der Prüfung überlässt das `DELETE` dem Lauf.
  - Über Tabs der Übertragungs-Lock.

  Eine Kette darum hätte nur noch auf andere Zugriffe dieses Tabs gewartet, die IndexedDB ohnehin ordnet.
- **Bleibt:** die In-Memory-Merker `removing`, `deleting`, `transferring` und `held` sowie Single-Flight (`transferInFlight`), `settle`, `foreign`, Ersteller-Abgleich, Fristen und `onlyNew`. Alle bestehenden Specs sind grün.
- **Spec-Mocks:** `updatePendingCreates` liest, ändert und schreibt in einem Zug. In `recipeStore.spec.ts` wartet der Mock zusätzlich auf noch offene `readPendingCreates`, wie IndexedDB es mit früher begonnenen Lesungen tut. Ohne dieses Warten schlug „Löschen, während ein Abruf die Vormerkung liest“ fehl, weil der Mock die IDB-Reihenfolge nicht abbildete; der Code ist nicht fehlerhaft. Tabsicherheit wird nicht über diese Mocks bewiesen, sondern in `offlineCache.spec.ts`: echtes `offlineCache` und zwei Modulinstanzen über einer gemeinsamen Map.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **`stillOpen` ohne `locked`:** Begründung oben. Der Auftrag nannte es als Beispiel für eine bleibende Kette.
- **Verhalten im selben Tab mit `navigator.locks`:** Ein zweiter `transferPending`-Aufruf, während der erste läuft, überspringt jetzt auch im selben Tab, statt Löschungen und Uploads ein zweites Mal anzustoßen. Das folgt direkt aus `ifAvailable` (Plan 3.1). Der nächste Auslöser holt es nach. Ohne Locks (happy-dom, alte Browser) bleibt alles wie vorher.
- **`writePendingCreates` entfernt:** einziger Schreibweg ist `updatePendingCreates`. Drei Spec-Stellen prüfen jetzt Fehler und Nicht-Schreiben über `updatePendingCreates`.

## Nachgetragen in Specs/Plänen
- `docs/plans/konzept-offline-bearbeitung.md`:
  - 1.1 Favoriten-Zeile
  - 1.2 beide Befunde erledigt (W.54, W.55)
  - 3.1 Lock stammt aus W.55; 12.5 hängt Änderungen in `transferPendingLocked` ein
  - 5: beide Folgepunkte erledigt

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **WebKit:** Ob `update()` und Web Locks über Tabs in Safari/iOS so wirken wie spezifiziert, ist **unbestätigt** und nicht am Gerät geprüft. Gehört in den Gerätetest 12.10.
- **Lock-Fakes zusammenführen:** `session.spec.ts` auf `store/transferLock.fake.ts` umstellen. Der Fake müsste dazu `signal` lernen; einen gemeinsamen Ort finden · XS–S
- **Bekannte Lücke, nicht neu:** `transferring` gilt nur je Tab. Löscht Tab A ein vorgemerktes Rezept, während Tab B es gerade per POST anlegt, sendet A sein `DELETE` nach dem Ersteller-Abgleich selbst. Das endet bestenfalls in einem 404 vor der Anlage, und B legt das Rezept danach doch an; B prüft `stillOpen` nur vor dem POST. Selten (zwei Tabs, gleiche Sekunde). Das war vor W.55 genauso, der Lock deckt nur Übertragungen, nicht `deleteRecipe`. Bei Bedarf ein eigener Punkt · S

## Status je Roadmap-Punkt
- `W.54` fertig
- `W.55` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.54 Favoriten offline vormerken und übertragen · 2026-11-24 · bee23c6`
`- [x] W.55 Vormerkungen tabsicher (update(), Übertragungs-Lock) · 2026-11-24 · f6c4585, 9617c32`
