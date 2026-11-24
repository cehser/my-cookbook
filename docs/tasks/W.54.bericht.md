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
- `cd48923` docs: Bericht W.54
- Nacharbeit 1:
  - `850a87c` docs: stillOpen und parallele Übertragung richtigstellen
  - `270ca64` fix(frontend): Stern sendet den aktuell vorgemerkten Zustand
  - `9281e7a` test(frontend): Wettläufe beim Stern und Lock auf Store-Ebene
  - `af7d348` docs: Stern sendet den aktuellen Zustand (Rule Favoriten)
  - (Berichtsergänzung)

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
- **Spec-Mocks:** `updatePendingCreates` liest, ändert und schreibt in einem Zug. Tabsicherheit wird nicht über diese Mocks bewiesen, sondern in `offlineCache.spec.ts`: echtes `offlineCache` und zwei Modulinstanzen über einer gemeinsamen Map.
- **Warum der Mock in `recipeStore.spec.ts` auf früher begonnene Lesungen wartet** (Nacharbeit 1, Befund 4):
  - **Welcher Test:** Ohne das Warten scheiterte `recipeStore.spec.ts` „Löschen, während ein Abruf die Vormerkung liest: kommt nicht zurück“. Das gelöschte `lokal-1` stand wieder in der Liste.
  - **Ablauf im Test:**
    1. Ein Listenabruf beginnt eine Lesung der Vormerkung; sie ist verzögert und liefert den Stand von vor dem Löschen.
    2. Danach ruft der Test `deleteRecipe("lokal-1")` → `markDeleted`.
    3. `readPending` wertet nach der Lesung `removing ∪ deleting` aus. Nur über diese Merker blendet es das Rezept aus, denn der gelesene Schnappschuss kennt die Löschung nicht.
  - **Wie die echte IndexedDB das ordnet:**
    - Die Lesung (`get`) ist eine readonly-Transaktion, die vor der readwrite-Transaktion von `markDeleted` (`update`) entsteht.
    - Nach der IDB-Spezifikation (W3C Indexed Database API, „Transaction scheduling“) beginnt eine readwrite-Transaktion erst, wenn alle vorher erzeugten Transaktionen mit überlappendem Bereich beendet sind. Sie wartet also auf die Lesung.
    - `removing.delete(uuid)` läuft erst im `finally` nach dem Abschluss der Schreibtransaktion. Die Auswertung in `readPending` hängt dagegen in Microtasks direkt am Erfolg der Lesung, also vor dem frühesten Schreibzeitpunkt. Die Lesung sieht deshalb `removing` noch gesetzt.
    - Vorher erzwang die `locked`-Kette dieselbe Reihenfolge je Tab: `markDeleted` stand hinter der begonnenen Lesung.
  - **Fehler des Mocks, nicht des Codes:** Der erste Mock schrieb sofort beim Aufruf, also vor dem Ende der früher begonnenen Lesung. Das tut IndexedDB nie. Dadurch war `removing` schon wieder leer, als die alte Lesung ausgewertet wurde.
    - Der Code verlässt sich auf genau die IDB-Garantie, die vorher die Kette lieferte.
    - Der Mock bildet nur diese Garantie nach (`Promise.allSettled` über die offenen `readPendingCreates`-Ergebnisse) und kaschiert keinen Fehler.
    - In WebKit am Gerät nicht geprüft (12.10).

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
Runde 1, 12:48 – 12:56 (8 min):

**1. Veraltete Doku** → `850a87c`
- Rule „Vormerkung“: `stillOpen` ist eine einzelne Lesung. Eine Löschung danach überlässt das `DELETE` dem Lauf (`transferring`).
- Kommentar in `transferPendingLocked`: Mit `navigator.locks` kehrt ein paralleler Aufruf ohne Lauf zurück. Nur ohne Locks teilen parallele Aufrufer den Single-Flight der Anlagen.

**2. „Letzter Zustand gewinnt“ beim sofortigen Senden** → `270ca64`, Rule `af7d348`
- `sendFavorite` liest jetzt in `inOrder` den aktuellen Eintrag und sendet dessen Aktion. Ohne Eintrag sendet es nichts, wie der Übertragungslauf (gemeinsamer Helfer `currentAction`).
- Nur ohne `sub` oder bei nicht lesbarer Vormerkung geht die angetippte Aktion raus. Das ist der Rückfall wie vor W.54; ein Eintrag zum Lesen existiert dann ohnehin nicht.

**3. Abnahme-Tests** → `9281e7a`, alle in `pendingFavorites.spec.ts`:
- **a) „Stern setzen, POST hängt, Stern entfernen“:** Endzustand ist entfernt (`DELETE` gesendet, Vormerkung leer, Store ohne `r2`).
  - Gegenprobe mit unbedingtem Entfernen in `settleFavorite`: genau dieser Test wird rot.
  - Zusätzlich für Befund 2: „späterer Stern überholt den früheren vor dem Senden“ (erste Sitzungsprüfung hängt). Es geht nur das `DELETE` raus, kein `POST`. Gegenprobe mit gesendeter Übergabe-Aktion: genau dieser Test wird rot.
- **b) Lock auf Store-Ebene:** Offline vorgemerkt sind eine fällige Löschung, eine Anlage und ein Favorit; Foto-Uploads laufen als Spy.
  - Bei belegtem Lock gehen kein `DELETE`, kein `POST` und kein Favorit raus, und `uploadQueuedImages` wird nicht aufgerufen. Nach der Freigabe läuft alles.
  - Zweiter Aufruf im selben Tab während des Laufs: Er kehrt zurück, ohne zu warten (kein `flushDueDeletes`, kein Upload), und alles läuft genau einmal.
  - Gegenprobe mit ignoriertem Lock: genau diese beiden Tests werden rot.
  - Der Test gibt die hängende Anlage im `finally` frei. Sonst blieb `transferInFlight` als Modulzustand hängen und riss bei der Gegenprobe alle folgenden Tests per Timeout mit.

**4. Begründung zum Mock** (`recipeStore.spec.ts`, `updatePendingCreates` wartet auf früher begonnene `readPendingCreates`): siehe „Was entfällt, was bleibt“, letzter Punkt (nachgetragen).

**5. Restrisiko** sofortiges Senden über Tabs: unter „Offen und Folgepunkte“ nachgetragen.

**Verifikation nach Runde 1:**
- `lint:check` grün (20,3 s), `typecheck` grün (15,9 s), `build` grün (17,5 s)
- `npm test`: 86 Dateien, 1156/1156 grün (Seed 1795521342466, 13,0 s, vitest 11,2 s)
- Tests: +4 neue, 1 ersetzt (Lock-Test erweitert); gegenüber dem ersten Bericht +3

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
- **Restrisiko sofortiges Senden über Tabs** (Nacharbeit 1, Befund 5; nur benannt, nicht behoben):
  - **Lücke:** Das sofortige Senden des Sterns läuft weder unter dem Übertragungs-Lock noch in der `inOrder`-Reihe eines anderen Tabs.
  - **Szenario:** Tab A setzt den Stern (`add`), Tab B entfernt ihn fast gleichzeitig (`remove`). Kommt das `DELETE` aus B vor dem `POST` aus A an, behält der Server den Favoriten, B zeigt keinen. Die Vormerkung ist dann leer: B hat `remove` erledigt, A findet beim Senden den neueren `remove`-Eintrag oder keinen mehr. Bis zur nächsten Serverliste stimmen B und Server nicht überein.
  - **Einordnung:** Selten (zwei Tabs, derselbe Stern, dieselbe Sekunde).
- **WebKit:** Ob `update()` und Web Locks über Tabs in Safari/iOS so wirken wie spezifiziert, ist **unbestätigt** und nicht am Gerät geprüft. Gehört in den Gerätetest 12.10.
- **Lock-Fakes zusammenführen:** `session.spec.ts` auf `store/transferLock.fake.ts` umstellen. Der Fake müsste dazu `signal` lernen; einen gemeinsamen Ort finden · XS–S
- **Bekannte Lücke, nicht neu:** `transferring` gilt nur je Tab. Löscht Tab A ein vorgemerktes Rezept, während Tab B es gerade per POST anlegt, sendet A sein `DELETE` nach dem Ersteller-Abgleich selbst. Das endet bestenfalls in einem 404 vor der Anlage, und B legt das Rezept danach doch an; B prüft `stillOpen` nur vor dem POST. Selten (zwei Tabs, gleiche Sekunde). Das war vor W.55 genauso, der Lock deckt nur Übertragungen, nicht `deleteRecipe`. Bei Bedarf ein eigener Punkt · S

## Status je Roadmap-Punkt
- `W.54` fertig
- `W.55` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.54 Favoriten offline vormerken und übertragen · 2026-11-24 · bee23c6`
`- [x] W.55 Vormerkungen tabsicher (update(), Übertragungs-Lock) · 2026-11-24 · f6c4585, 9617c32`
