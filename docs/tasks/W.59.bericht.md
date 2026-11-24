# Bericht W.59: Foto-Upload nimmt die Rezeptsperre

> Branch `W.59-upload-sperre` · Basis `b61dd53` · Stand siehe Commits · 2026-11-24 · Dauer: 22:28 – 22:36 (8 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
`POST /recipes/{id}/images` verarbeitet das Bild ohne Sperre, sperrt dann die Rezeptzeile (`FOR NO KEY UPDATE`, nur `Recipe.id`), berechnet `sort_order` und committet. Zwei gleichzeitige Uploads bekommen verschiedene `sort_order`. Upload und Bildübernahme laufen nacheinander. Ist das Rezept inzwischen gelöscht, antwortet der Upload mit 404, und es bleiben keine Dateien zurück. Die Revision bleibt unverändert.

Ergebnis je Reihenfolge:
- **Übernahme sperrt zuerst:** Der Upload wartet und legt danach sein Foto an (`sort_order` 1). Das Rezept hat zwei Fotos, das übernommene bleibt Titelbild, `imageurl` ist leer. Es gibt keine zweite Übernahme (danach 422 „kein verlinktes Bild“).
- **Upload sperrt zuerst:** Die Übernahme hat schon geladen, wartet an der Sperre und sieht danach das Foto. Endpunkt: 409 „Rezept hat schon ein Foto.“, `imageurl` bleibt, die geladenen Dateien werden gelöscht. Speichern: `imageurl` wird geleert (bestehende U.25-Logik).
- **Zwei Uploads:** Sie laufen nacheinander, `sort_order` 0 und 1.

## Commits
- `3b12fe4` fix(backend): Foto-Upload sperrt die Rezeptzeile vor dem Insert
- `af23f49` docs(backend): Upload unter Rezeptsperre in Rule backend-db
- (dieser Bericht) docs(roadmap): Bericht W.59

## Verifikation
- `uv sync --frozen` → ok
- `uv audit --frozen --preview-features audit-command` → keine Funde, Exit 0
- `uv run ruff check` → ok; `uv run ruff format --check` → 89 Dateien formatiert
- `uv run pytest --durations=10` mit DB (`postgres:16-alpine`, freier Port, `DB_NAME=test_cookbook`) → 513 passed in 49,97 s
- Gegenprobe: In `_lock_recipe_row` das `.with_for_update(key_share=True)` entfernt → 3 failed: `test_concurrent_uploads_get_distinct_sort_order` (`[0, 0]`), `test_upload_waits_for_adoption` (`sort_order` 0/0), `test_adoption_waits_for_upload_and_sees_photo` (Timeout, die Übernahme wartet nicht). Danach wiederhergestellt.
- Stabilität: 3 der 4 neuen Tests 5× wiederholt, alle grün (1,97 bis 2,40 s je Lauf); der vierte (`test_concurrent_uploads_get_distinct_sort_order`) fiel wegen eines Tippfehlers im `-k`-Filter heraus, er lief grün im Gesamtlauf und in der gezielten Runde davor.
- Kein Container-Build: keine Änderung an Abhängigkeiten, Dockerfile oder Migrationen.
- Sichtprüfung: keine (kein Frontend)
- Prüfzeit: ~1 min (Gesamtlauf 58 s); größter Posten: pytest mit DB
- Tests: +4 / −0; Suite vorher nicht gemessen, nachher 49,97 s; langsamste: `tests/db/test_revision.py::test_every_writer_renews_revision` 1,85 s
- Prüfskripte: nur Scratchpad (keine)

## Struktur und Doku
- Gewachsene Dateien: `backend/tests/db/test_admin_images.py` +167 Zeilen (vier Tests mit Helfern `_images`, `_post_upload`, `_until_waiting`, `_hold_under_lock`). Bewusstes Duplikat: `_lock_recipe_row` in `routes/images.py` neben `image_download._lock_recipe` und `recipes.lock_recipe_or_404`. Andere Sperrart als `_lock_recipe` (`NO KEY UPDATE` statt `UPDATE`) und andere Fehlerart als beide (`HTTPException` statt `ImageDownloadError`); `lock_recipe_or_404` lädt das ganze Rezept per `populate_existing`, das braucht der Upload nicht. `image_download.py` blieb wegen W.56/W.58 unberührt. Zusammenführen wäre ein Folgepunkt (siehe unten).
- `.claude/rules/backend-db.md`: Neuer Abschnitt „Upload unter Sperre“, die veraltete Aussage „Uploads nehmen die Sperre nicht“ ist ersetzt, und `paths:` enthält jetzt auch `backend/app/routes/images.py`.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **Basis:** Der Auftrag nennt `main@9a1ccc3`, der Worktree steht auf `b61dd53`. Dazwischen liegen neben `docs(roadmap)`-Commits auch die Merges von W.56 und W.74 mit Code (`a0438f3`, `714945b`, `64a851c` u. a.). Ich habe nicht angehalten: Der Master hat den Worktree auf diesem Stand angelegt, und die Fallstricke rechnen ausdrücklich mit W.56/W.58. Die von W.59 geänderten Dateien (`routes/images.py`, Tests, Rule) überschneiden sich mit den Merges nur in der Rule (`backend-db.md`, anderer Abschnitt).
- **Aufräumen der Dateien:** Statt `_discard_files_unless_committed` (Session-Events) nutze ich `try`/`except BaseException` um Sperre, Insert und Commit. Die Route committet selbst, das Ergebnis ist also im selben Block bekannt. So bleibt `image_download.py` unverändert.
- **Revisionstest:** Ich habe keinen neuen Test angelegt. Der bestehende `test_photo_upload_keeps_revision` (`tests/db/test_revision.py`) deckt das ab und läuft grün durch die neue Sperre.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Befund:** Schon vorher hat der FK-Check des Inserts (`FOR KEY SHARE`) einen Upload hinter einer laufenden Übernahme (`FOR UPDATE`) warten lassen. `next_sort_order` war da aber schon berechnet, deshalb kam es zur doppelten `sort_order` (belegt durch die Gegenprobe). Ein zweites Foto hätte die Übernahme schon vorher meist erkannt. Die eigentliche Lücke war die Reihenfolge, nicht die fehlende Gegenseitigkeit.
- **Löschen (`delete_image`) ohne Sperre**, begründet: `first_image_id` wird beim Lesen aus der kleinsten `sort_order` berechnet, Löschen nummeriert nicht um, und `max + 1` bleibt eindeutig. Mit Übernahme oder Upload verschränkt, ergibt sich immer das Ergebnis einer seriellen Reihenfolge. Beispiel: Speichern sieht das Foto und leert den Link, ein Löschen committet danach. Das ist dasselbe Ergebnis wie „erst speichern, dann löschen“.
- **Folgepunkt (XS, optional):** Die drei Sperrhelfer (`_lock_recipe`, `lock_recipe_or_404`, `_lock_recipe_row`) könnten in einem Modul `services/recipe_lock.py` zusammengeführt werden, mit Parametern für Sperrart und Fehler. Nach Abschluss von W.56/W.58 ist das konfliktfrei möglich.

## Status je Roadmap-Punkt
- `W.59` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.59 Foto-Upload nimmt die Rezeptsperre · 2026-11-24 · af23f49`
