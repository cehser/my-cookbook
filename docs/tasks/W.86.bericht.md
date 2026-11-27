# Bericht W.86: Neues Foto während eines Uploads geht nicht verloren

> Branch `W.86-foto-upload` · Basis `d517792` (main `e816ba8` mit 12.9 hereingeholt, Fast-Forward) · Stand `9709745` · 2026-11-27 · Dauer: 09:29 – 09:48 (19 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Ein Upload-Lauf entfernt nach jedem Schritt nur noch das Erledigte aus dem **aktuell gespeicherten** Eintrag, in einer IDB-Transaktion. Das Foto entfernt er nur bei gleicher `photoId`, Vorlagenseiten per eigener Kennung. Ein während des Laufs gewähltes oder entferntes Foto und angehängte Seiten bleiben stehen und gehen im Folgelauf hoch. Ein Client-Fehler verwirft nur den Rest dieses Laufs, und ein während des Laufs verworfener Eintrag entsteht nicht neu.

## Commits
- `58ca6a5` feat(frontend): IDB-Schlüssel in einer Transaktion ändern oder löschen
- `a5a8ac3` fix(frontend): Upload-Lauf entfernt nur Erledigtes aus der Vormerkung
- `2b70051` docs(frontend): Upload-Lauf mit Änderungen während des Laufs in der Rule
- `9709745` test(frontend): gemeinsamer Fake für updateOrDelete in Specs mit IDB-Map

## Verifikation
- `npm run lint:check` → 0 Fehler, 0 Warnungen (16,1 s)
- `npm run typecheck` → sauber (11,4 s)
- `npm test` → 102 Dateien, 1526 Tests grün, Seed 1795769260446, Vitest-Dauer 9,15 s (Wand 10,4 s)
- `npm run build` → erfolgreich (4,2 s)
- Gegenprobe: `imageUploads.ts` und `draftImages.ts` auf dem Stand vor dem Fix (`git restore --source=HEAD`), neue Specs dagegen: alle 6 W.86-Fälle in `imageUploads.spec.ts` und der Anzeige-Fall in `queuedPhotos.spec.ts` rot. Mit Fix grün.
- Stabilität: die vier betroffenen Spec-Dateien rund 70-mal mit wechselnden Seeds. Einmal rot war `localUpdates.spec.ts > Tags an der Karte offline (12.9) > Ausfall des Tag-PUT …`, Seed `1795769072441`. Mit diesem Seed ist der Fall auch auf `main` (ohne W.86) reproduzierbar rot, also vorbestehend (siehe Folgepunkte).
- Sichtprüfung: keine. Das Problem ist ein Zeitfenster zwischen IDB und Netz; die Oberfläche bleibt unverändert, der Anzeige-Fall ist als Store-Spec abgedeckt.
- Prüfzeit: ca. 1 min für die Schlussverifikation; größter Posten Lint (16 s)
- Tests: +10 / −0 (`imageUploads.spec.ts` +6, `queuedPhotos.spec.ts` +1, `idbUpdate.spec.ts` +3, neu). Suite vorher nicht gemessen, nachher 9,15 s. Langsamste: `useToast.spec.ts > Stapel (W.80) …` 0,38 s, `useToast.spec.ts > zeigt die Meldung … 5 s` 0,28 s, `useToast.spec.ts > Hover hält den Countdown an …` 0,22 s (alle unverändert)
- Prüfskripte: nur Scratchpad

## Struktur und Doku
- Neues Modul `frontend/src/js/idbUpdate.ts` (`updateOrDelete`). `update()` aus `idb-keyval` schreibt immer, auch `undefined`, und lässt den Schlüssel stehen. `countQueuedUploads` (12.9) zählt über Schlüssel, ein leerer Eintrag ist dort nicht zulässig. Ein `del` nach `update()` verlöre eine dazwischen geschriebene Vormerkung. Der Helfer nutzt die exportierten `createStore`/`promisifyRequest` von idb-keyval auf derselben Ablage (`keyval-store`/`keyval`, eigene Verbindung, keine neue Abhängigkeit).
- Neuer Spec-Fake `frontend/src/test/fakeIdbUpdate.ts` (Muster `fakeLocks.ts`). Er wird von 4 Specs genutzt, die `queueImageUploads` echt aufrufen (Upload, Anzeige, `localUpdates`, `EditNew`).
- `js/draftImages.ts` ist auf 471 Zeilen gewachsen (+67): `QueuedUpload`, `QueuedUploadPart`, `removeQueuedUpload` ersetzen `updateQueuedUpload`.
- Rule `.claude/rules/frontend.md`, Absatz „Fotos nach dem Speichern“: nachgetragen (Abzug statt Überschreiben, Kennungen, Transaktion, Folgelauf, Anzeige, 4xx-Rest).

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- `main` mit 12.9 hereingeholt (Fallstrick im Auftrag), Fast-Forward ohne Konflikt. `countQueuedUploads` bleibt gültig, weil `removeQueuedUpload` den Schlüssel ohne Rest in derselben Transaktion löscht.
- `queueImageUploads` ergänzt jetzt ebenfalls in einer Transaktion. Grund: Die Gegenseite des Laufs las vorher per `get` und schrieb mit `set`. Ein Lauf, der dazwischen Erledigtes entfernte, hätte erledigte Seiten aus der alten Lesung zurückbekommen, die dann doppelt hochgeladen worden wären.

## Nachgetragen in Specs/Plänen
- nichts (Rule siehe oben)

## Entscheidungen im Rahmen des Auftrags (begründet)
- **Erkennung der Vorlagenseite: eigene Kennung je Seite** (`StoredBlob.id`, vergeben von `queueImageUploads`). Eine Position mit Prüfung wäre unsicher: Nach Verwerfen und erneutem Vormerken während eines Laufs stünde an Position 0 eine neue Seite, und eine Prüfung über Typ und Größe unterscheidet gleich große Seiten nicht. Für Seiten ohne Kennung (Vormerkungen vor W.86) gilt die Position: Sie stehen vorn, weil nur angehängt wird, und entfernt wird die erste ohne Kennung.
- **Foto:** Entfernt wird nur bei `photoId` gleich der Lesung. Das gilt auch für Altbestand ohne Kennung (`undefined` gleich `undefined`), denn jede neue Vormerkung setzt eine Kennung.
- **Client-Fehler („nur den abgewiesenen Teil“):** Verworfen wird der noch offene Rest **dieses Laufs**, also Foto bzw. Seiten aus seiner Lesung. Was danach vorgemerkt wurde, bleibt. Nur den einen gescheiterten Schritt zu verwerfen, hätte bei 404 (Rezept gelöscht) Lauf um Lauf je einen weiteren 404 erzeugt.

## Prüfung zu Punkt 3 (Folgelauf und Anzeige)
- **Folgelauf:** Ja, der kommt ohne weiteren Anstoß. `useEditImages.commit` ruft nach `queueImageUploads` `store.uploadQueuedImages()` auf (bei `saved`/`created`). Läuft gerade ein Lauf, reiht `uploadQueuedImages` genau einen wartenden ein, und der liest die Vormerkung neu. Bei `local` wartet das Foto wie bisher auf `transferPending`. Abgedeckt durch die Spec „neues Foto während des Uploads des alten …“, die den Anstoß wie `commit` auslöst.
- **Anzeige:** Sie zeigt durchgehend das neue Foto. `onPhoto` des ersten Laufs setzt zwar `first_image_id` des alten Uploads an der Listenzeile, aber `ownImageSrc` zieht das vorgemerkte Foto vor. Die Lesung nach dem ersten Lauf (`refreshQueuedPhotos` im `finally`) findet es noch in der Vormerkung. Erst nach dem Folgelauf erscheint das Serverfoto. Die Spec „neues Foto während des Uploads (W.86): Anzeige bleibt beim neuen …“ zeichnet jeden Zustand von `queuedPhotos.r1` synchron auf: nie leer bis zum Folgelauf.

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Wackelnder 12.9-Test:** `localUpdates.spec.ts > recipeStore: Tags an der Karte offline (12.9, T-B) > Ausfall des Tag-PUT → vorgemerkt …` ist reihenfolgeabhängig und mit `--sequence.seed=1795769072441` auf `main` reproduzierbar rot (`localStatus` bleibt `changed`). Vermutlich überlebt Zustand aus einem früheren Test. Ungefähr 1 von 25 Läufen der Datei. Vorschlag W-Punkt, XS–S.
- **Upload eines verworfenen Rezepts läuft zu Ende:** Wird die Vormerkung während eines Laufs verworfen („Meine verwerfen“, Löschen), lädt der Lauf die restlichen Seiten seiner Lesung trotzdem hoch. Neu angelegt wird der Eintrag nicht mehr. Das war schon vor W.86 so. Abhilfe wäre, vor jedem Schritt neu zu lesen, wie `prepareSend` bei den Änderungen. Vorschlag W-Punkt, S, niedrige Priorität.
- `updateOrDelete` ist in happy-dom nur gegen eine nachgebildete Ablage geprüft. Echtes IndexedDB über zwei Verbindungen ist am Gerät nicht geprüft; passt zum Gerätetest 12.10.

## Status je Roadmap-Punkt
- `W.86` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.86 Neues Foto während eines Uploads geht nicht verloren · 2026-11-27 · 9709745`
