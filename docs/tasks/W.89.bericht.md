# Bericht W.89: Wackelnder Tag-Test, Upload nach Verwerfen

> Branch `W.89-wackeltest-uploads` · Basis `e60c274` (Auftrag `7cf6c05`, `main@b9faf75` hereingeholt) · Stand siehe Commits · 2026-11-27 · Dauer: 10:27 – 10:51 (24 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
- **W.89:** Ursache benannt und behoben. Der Test „5xx bzw. `rejected` ohne Netz“ (Block „offline speichern (12.6)“) setzte `ensureAuth` auf `rejected`, ließ `isAuthenticated` aber auf `true`. Die Bearbeitung des offenen Eintrags r2 stieß deshalb über `onLocalUpdate` per `void this.transferPending()` eine Übertragung an, auf die niemand wartete. Der Single-Flight `transferInFlight` liegt auf Modulebene in `recipeStore.ts` und überlebt `createPinia()`. Lief „Ausfall des Tag-PUT …“ direkt danach, hängte sich sein `transferPending()` als Nachlauf an diesen Lauf, gebunden an den **alten** Store. Die Übertragung lief, aber `updateStates` des neuen Stores blieb auf „changed“ (`expected 'changed' to be null`). Beleg: Eine temporäre Instrumentierung meldete genau diesen Beitritt über Store-Grenzen. Ein zusätzliches `await` im `afterEach` verdeckte den Fehler, weil der alte Lauf dann Zeit zum Abschluss hatte.
- **W.90:** Der Upload-Lauf liest vor jedem Schritt den Eintrag neu. Ein verworfenes Foto oder eine entfernte Seite überspringt er. Ist der Eintrag ganz weg („Meine verwerfen“, Löschen, Umzug), endet das Rezept im Lauf.
- **W.92** (Mitnahme auf Anweisung des Masters): Der Nährwert-Block in `Recipe.spec.ts` räumt auch nach jedem Test auf.

## Commits
- `1c58251` test(frontend): Übertragung im 5xx-Test nicht unabgewartet anstoßen
- `4189e61` fix(images): verworfene Upload-Teile im laufenden Lauf überspringen
- `dea28a3` docs(frontend): Upload-Prüfung je Schritt und Testfalle Single-Flight
- `99c0c33` Merge branch 'main' into W.89-wackeltest-uploads (W.87 auf `main`, konfliktfrei)
- `c273ced` test(frontend): Nährwert-Block in Recipe.spec räumt auch danach auf
- `8942349`, `7298ff9` Bericht
- `d3f782f` perf(images): Upload-Prüfung nutzt den Rest aus removeQueuedUpload (Nacharbeit 1)

## Verifikation
- W.89 vorher: `npx vitest run src/store/localUpdates.spec.ts --sequence.seed=1795769072441` auf `7cf6c05` 8 von 8 Läufen rot. Hier also reproduzierbar, nicht nur 1 von 25.
- W.89 nachher: derselbe Seed grün (36 Tests vor dem Merge, 37 nach dem Merge mit W.87).
- Gegenprobe der neuen Erwartung: ohne `isAuthenticated: false` scheitert der Test mit `sending: true`.
- Läufe mit wechselnden Seeds, alle grün:
  - 40 Läufe der Datei (40 verschiedene Seeds); ein Teil lief während der W.90-Änderungen
  - auf dem Endstand vor dem Merge 35 Läufe der Dateien `localUpdates` und `imageUploads`, parallel dazu 3 Läufe der ganzen Suite mit je 1529 grünen Tests
  - nach dem Merge 30 Läufe der Datei (30 verschiedene Seeds)
- `Recipe.spec.ts` nach W.92: 10 Läufe mit wechselnden Seeds grün.
- Frontend nach dem Merge:
  - `npm run lint:check` → grün (25 s)
  - `npm run typecheck` → grün (17 s)
  - `npm test` → 103 Dateien, 1562 Tests grün (Seed 1795772828160, 13,4 s)
  - `npm run build` → grün (48 s)
- Sichtprüfung: keine (keine Oberflächenänderung)
- Prüfzeit: ~12 min; größter Posten: die Seed-Serien
- Tests: +4 / −1 (`imageUploads.spec.ts`: der W.86-Fall „während des Laufs verworfen“ ist durch die W.90-Fälle ersetzt). Suite vor dem Merge 29,8 s (1529 Tests), nach dem Merge 13,4 s (1562 Tests). Die Zeiten sind wegen unterschiedlicher Last nicht vergleichbar, die Basis ist nicht gemessen. Langsamste Tests:
  - `useToast.spec.ts` › „zeigt die Meldung an und blendet sie nach 5 s aus“ 0,45 s
  - `router/index.spec.ts` › „Eintrag der Startseite manual …“ 0,37 s
- Prüfskripte: nur Scratchpad (Seed-Schleifen per PowerShell; die Instrumentierung ist zurückgenommen)

## Struktur und Doku
- Gewachsene Dateien:
  - `store/imageUploads.ts` +~75 Zeilen: neuer Typ `StepCheck`, Funktion `stillQueued`, gemerkter Rest `known`
  - `js/draftImages.ts` +~40 Zeilen: `readQueuedUploadPart`, `partOf`; `removeQueuedUpload` liefert den Rest
  - keine neuen Module, keine Duplikate
- Rule `frontend.md`, nachgetragen:
  - „Fotos nach dem Speichern“: Prüfung je Schritt, Kosten, verbleibender Rest
  - „Testreihenfolge“: unabgewartete Übertragung und modulweite Single-Flights über Store-Grenzen

## Mitgenommen
- `c273ced` W.92: `Recipe.spec.ts`, Block „Nährwerte schätzen (13.2)“. Gemeinsames `reset` für `listOnly`, `nutrition`, `localStatus` und `onLine` im `beforeEach` und im `afterEach`. Den Kommentar im W.87-Block habe ich angepasst, dessen eigene Absicherung bleibt. · XS, vom Master angewiesen (PO freigegeben)

## Rückfragen
- keine. Nachricht des Masters: W.92 mitnehmen und `main` hereinholen. Beides erledigt.

## Nacharbeit
- **Runde 1** (10:57 – 11:05, 8 min) → `d3f782f`, Verifikation: lint, typecheck, 1564 Tests grün (16,9 s), build grün; `imageUploads.spec.ts` 10 Seeds grün.
  - **Befund 1, W.90-Kosten:** `removeQueuedUpload` liest den Eintrag in seiner Transaktion ohnehin. Jetzt gibt es den Rest als Kennungen zurück (`QueuedUploadPart`; `null`: Eintrag weg; `undefined` nach Schreibfehler, Stand unbekannt).
    - `check` übernimmt diesen Rest. Eine eigene Lesung gibt es nur vor dem ersten Schritt je Rezept und nach einem Schreibfehler. Nach einem übersprungenen Schritt bleibt der Stand gültig, denn dazwischen liegt kein Await mit Netz.
    - Die Aktualität bleibt gleich. Zwischen `progress` (Ende der Transaktion) und dem nächsten `check` laufen nur Mikrotasks, kein Netz- oder Nutzer-Await. Eine Verwerfung, die erst danach geschrieben wird, sähe auch eine eigene Lesung nicht.
    - Ergebnis: Je Lauf und Rezept gibt es eine Lesung für den Lauf und eine für die Prüfung, statt einer Lesung je Schritt.
    - Neue Specs: Zahl der Lesungen (Lesung des Laufs plus eine Prüfung bei Foto und 3 Seiten). Gegenprobe mit der alten Logik (immer lesen): Diese Spec wird rot. Zweite Gegenprobe: Schreibfehler, dann 1 + 4 Lesungen.
    - Der Lesefehler-Fall prüft jetzt die Lesung vor dem ersten Schritt.
  - **Befund 2:** `imageUploads.ts` kommentiert jetzt beim 4xx-Abwurf: `sourceIds.slice(sourcesDone)` enthält nach übersprungenen Seiten auch Kennungen, die nicht mehr im Eintrag stehen. `removeQueuedUpload` übergeht sie.
  - Rule `frontend.md` („Fotos nach dem Speichern“) angepasst.
  - Tests: +2 (Suite jetzt 1564).

## Abweichungen vom Auftrag
- **W.90, Prüfung „ohne Blob-Daten“:** Seit Nacharbeit 1 gibt es nur noch eine zusätzliche Lesung je Rezept, vor dem ersten Schritt. Diese eine Lesung deserialisiert den Eintrag samt Bildern, weil die IndexedDB einen Wert immer ganz liest. Danach kommt der Stand aus der ohnehin laufenden Transaktion von `removeQueuedUpload`.
- **W.90, Zählung:** Ein im Lauf beendetes Rezept (`stopped`) zählt weder als `uploaded` noch als `dropped`. `TransferNotice` meldet es also nicht. Vorher zählte es als `uploaded` bzw. `remaining`.
- **W.90, Lesefehler bei der Prüfung:** Er gilt als Ausfall (`remaining`, Rest bleibt). Als „verworfen“ gilt er nicht, sonst endete der Lauf still.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Rest W.90:** Ein Schritt, der beim Verwerfen schon läuft oder zwischen Prüfung und Start liegt, geht noch hoch. Serverseitig wird nicht aufgeräumt (laut Auftrag ausgeschlossen).
- **Verhalten bei ersetztem Foto:** Ein inzwischen ersetztes Foto lädt der Lauf jetzt nicht mehr hoch, um es danach zu überschreiben, sondern überspringt es. Ein bereits laufender Upload geht wie bisher hoch (W.86-Fall bleibt grün).
- **Andere wacklige Tests:** Ich habe die ganze Suite mit 5 Seeds instrumentiert, um Beitritte zu `transferInFlight`/`loadAllInFlight` eines anderen Store-Objekts zu finden. Außer dem behobenen Fall gab es keinen Fund. Weitere Fundstellen sind mir nicht bekannt.
- **Vorschlag (S, optional):** Die Single-Flights `transferInFlight`/`loadAllInFlight` in `recipeStore.ts` je Store statt je Modul halten (z. B. `WeakMap` am Store) oder für Specs eine Abwarte-Hilfe anbieten. Das macht dieselbe Falle strukturell unmöglich. In Produktion gibt es nur einen Store, deshalb ist das kein Fehler.

## Status je Roadmap-Punkt
- `W.89` fertig
- `W.90` fertig
- `W.92` fertig (Mitnahme)

## Vorschlag Roadmap-Zeilen
`- [x] W.89 Wackelnder Tag-Test in localUpdates.spec (unabgewartete Übertragung über Store-Grenzen) · 2026-11-27 · 1c58251`
`- [x] W.90 Upload-Lauf überspringt verworfene Teile · 2026-11-27 · 4189e61`
`- [x] W.92 Recipe.spec: Nährwert-Block räumt nach jedem Test auf · 2026-11-27 · c273ced`
