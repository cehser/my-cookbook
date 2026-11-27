# Auftrag W.86: Neues Foto während eines Uploads geht nicht verloren

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkt W.86 · Basis: `main@d517792` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Eine Upload-Vormerkung, die während eines laufenden Upload-Laufs geändert wird (neues Foto, Foto entfernt, weitere Vorlagenseiten), bleibt erhalten. Der Lauf entfernt aus der Vormerkung nur, was er tatsächlich hochgeladen hat.

## Befund (Bericht 12.8, Master am Code nachvollzogen)
- `run` in `frontend/src/store/imageUploads.ts` liest die Vormerkungen einmal zu Beginn (`listQueuedUploads`). `uploadImages` meldet nach jedem Schritt den Rest **dieses alten Stands** über `progress` → `updateQueuedUpload` (`js/draftImages.ts`), und das ist ein blindes `set` bzw. `remove`.
- Wählt der Nutzer während des Uploads ein neues Foto (`queueImageUploads` setzt `photo` und eine neue `photoId`), überschreibt der nächste `progress` den Eintrag. Das neue Foto ist weg, auf dem Server bleibt das alte. Gleiches gilt für Vorlagenseiten, die während des Laufs angehängt werden.
- Auch der Abwurf nach einem Client-Fehler (`updateQueuedUpload(sub, uuid, {})`) löscht Neues mit.
- Den Fehler gab es schon vor 12.8.

## Erst lesen
- Rule `.claude/rules/frontend.md`: „Fotos nach dem Speichern“ (`imageUploads:<sub>:<uuid>`, `queueImageUploads`, Upload-Lauf, `afterUploads`), „Änderungen vormerken“ (W.55: Änderungen per `update()` in einer Transaktion)
- Code: `store/imageUploads.ts` (`uploadImages`, `run`, `uploadQueuedImages`), `js/draftImages.ts` (`queueImageUploads`, `updateQueuedUpload`, `toEntry`, `StoredEntry`), `store/queuedPhotos.ts` (Anzeige 12.8)

## Auftrag
1. **Fortschritt als Abzug statt Überschreiben:** Nach jedem Schritt aus dem **aktuell gespeicherten** Eintrag nur das Erledigte entfernen, in einer Transaktion (`update()` aus `idb-keyval`):
   - **Foto:** nur entfernen, wenn die `photoId` noch die des Laufs ist. Bei anderer `photoId` bleibt das neue Foto für den nächsten Lauf stehen.
   - **Vorlagenseiten:** nur die hochgeladene entfernen, nicht die Liste durch den alten Rest ersetzen. Wie die Seite erkannt wird (Kennung je Seite oder Position mit Prüfung), legst du selbst fest und begründest es.
   - Leer → Eintrag löschen, wie bisher.
2. **Abwurf nach Client-Fehler:** nur den abgewiesenen Teil verwerfen. Ein inzwischen neu vorgemerktes Foto bleibt.
3. **Neues Foto während des Laufs:** Es wird im nächsten Lauf hochgeladen. Prüfen, ob `uploadQueuedImages` danach von selbst einen weiteren Lauf anstößt (der Aufrufer von `queueImageUploads`). Wenn nicht, sorgen, dass es spätestens beim nächsten regulären Anstoß läuft, und das im Bericht nennen.
   - Die Anzeige (12.8, `queuedPhotos`) zeigt durchgehend das neue Foto. Das Serverfoto des alten Uploads darf nicht dazwischenrutschen. Prüfen und nennen.
4. **Specs** in `store/imageUploads.spec.ts` (für `js/draftImages.ts` gibt es noch keine Spec; bei Bedarf anlegen), je mit Gegenprobe (ohne Fix rot):
   - neues Foto während des Uploads des alten → bleibt vorgemerkt, wird danach hochgeladen
   - „Foto entfernt“ während des Uploads → bleibt vorgemerkt
   - Vorlagenseite während des Laufs angehängt → bleibt
   - Client-Fehler beim alten Foto, neues währenddessen vorgemerkt → neues bleibt
   - der bisherige Ablauf ohne Zwischenänderung unverändert
5. **Doku:** Rule `frontend.md`, Absatz „Fotos nach dem Speichern“.

## Nicht in diesem Auftrag
- Foto-Konflikte zwischen Geräten (O7, „letzter gewinnt“ bleibt)
- Änderungen an Entwurfsfotos (`writeDraftImages`) außerhalb der Upload-Vormerkung

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **Transaktion:** `update()` mit synchroner Änderungsfunktion. Blobs nicht innerhalb der Funktion erzeugen oder lesen (`toEntry` ist async, also vorher). W.55, W.85.
- **`StoredEntry` vs. `DraftImages`:** Der Lauf arbeitet mit `DraftImages`, gespeichert ist `StoredEntry` mit `photoId`. Die Kennung muss im Lauf ankommen (`listQueuedUploads`).
- **`afterUploads`** (W.53) räumt zwischen den Läufen auf. Das Zusammenspiel nicht brechen.
- **12.9** ändert ebenfalls `js/draftImages.ts` (`countQueuedUploads`, zählt über Schlüssel) und ist noch nicht gemergt. Wird 12.9 vorher gemergt, `main` hereinholen. Der Zählweg „Schlüssel nur bei nicht leerer Vormerkung“ muss gültig bleiben, also nie einen leeren Eintrag stehen lassen.
- **Testreihenfolge** ist zufällig (W.48). Der Modulzustand `tail` bzw. `waiting` in `imageUploads.ts` wird zwischen Tests geteilt.

## Checkpoints
- keine

## Abnahme
- Neue bzw. geänderte Vormerkungen während eines Laufs bleiben erhalten und werden im Folgelauf übertragen
- Specs wie oben mit Gegenprobe
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
