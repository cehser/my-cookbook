# Auftrag W.59: Foto-Upload nimmt die Rezeptsperre

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt W.59 · Basis: `main@9a1ccc3` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Gleichzeitige Schreibvorgänge auf die Bilder eines Rezepts laufen nacheinander und nicht durcheinander. Heute kann folgendes passieren:
- **Upload und Bildübernahme gleichzeitig:** Ein Upload `POST /recipes/{id}/images` (`kind=photo`) läuft gleichzeitig mit „Bild übernehmen“ bzw. der Übernahme beim Speichern (`adopt_linked_image*`). Am Ende hat das Rezept zwei Fotos, obwohl die Übernahme nur ohne Foto erlaubt ist (U.25).
- **Zwei Uploads gleichzeitig:** Sie bekommen dieselbe `sort_order` (`next_sort_order` ohne Sperre).

## Erst lesen
1. `backend/app/routes/images.py`: `upload_image`, `delete_image`
2. `backend/app/services/image_download.py`: `_lock_recipe`, `_has_photo`, `adopt_linked_image`, `adopt_linked_image_on_save`, `_discard_files_unless_committed`
3. `backend/app/services/images.py`: `next_sort_order`, `store_image_files`
4. Rule `.claude/rules/backend-db.md`: Sperren, Verlinkte Bilder, Revision (Foto-Endpunkte ohne Revision, O7), Fallstrick W.72
5. Bericht U.25 (`docs/tasks/U.25.bericht.md`), Folgepunkt Upload

## Auftrag
1. **Upload unter Sperre:**
   - Die Bildverarbeitung (`store_image_files`, CPU, Dateien) läuft **vor** der Sperre, damit die Zeile nur kurz gesperrt ist.
   - Danach Rezeptzeile sperren, nach dem Muster `_lock_recipe` bzw. `lock_recipe_or_404`, Sperrart passend zur Übernahme, sodass sich beide gegenseitig ausschließen. Dann `next_sort_order`, Insert, Commit.
   - Scheitert etwas nach dem Schreiben der Dateien (404, weil das Rezept inzwischen gelöscht ist; DB-Fehler), werden die Dateien aufgeräumt; Muster `_discard_files_unless_committed`.
2. **Übernahme ↔ Upload:**
   - Die Übernahme prüft `_has_photo` unter Sperre, ein gleichzeitiger Upload wartet deshalb bzw. wird von ihr gesehen.
   - Lädt ein Upload ein Foto hoch, während die Übernahme schon unter Sperre läuft, wartet er und legt danach sein Foto an. Das ist richtig: Ein vom Nutzer hochgeladenes Foto ersetzt bzw. ergänzt.
   - Im Bericht festhalten, welches Ergebnis in welcher Reihenfolge entsteht.
3. **Revision:** Die Foto-Endpunkte ändern die Revision weiterhin nicht (O7). Die Sperre darf keinen `before_update` auslösen; die Zeile wird nur gesperrt, nicht geändert.
4. **Löschen eines Bilds** (`delete_image`): Prüfen, ob es dieselbe Sperre braucht, etwa wegen `first_image_id` oder Neuordnung von `sort_order`. Wenn ja, mitnehmen (klein); sonst begründen.
5. **Rule** `backend-db.md`: Upload unter Sperre, Reihenfolge Verarbeitung → Sperre → Insert.

## Tests (DB)
- Zwei gleichzeitige Uploads → verschiedene `sort_order`; Muster `waiting_on_locks` aus `tests/db/helpers.py`.
- Übernahme hält die Sperre, ein Upload wartet und legt danach sein Foto an; danach genau die erwarteten Fotos, keine doppelte Übernahme.
- Upload für ein inzwischen gelöschtes Rezept → 404, keine Dateien übrig.
- Revision bleibt nach dem Upload unverändert.
- Gegenprobe: Ohne Sperre muss der Test mit den zwei Uploads rot sein.

## Nicht in diesem Auftrag
- Frontend
- Änderung der Bildverarbeitung

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **Sperre nicht während der Bildverarbeitung halten:** Das dauert bei großen Fotos Sekunden und blockiert sonst andere Schreiber auf das Rezept. FK-Einfügungen (Favoriten usw.) dürfen weiter durch, `FOR NO KEY UPDATE` reicht, wenn es die Übernahme ausschließt. Das prüfen: Schließt `FOR UPDATE` der Übernahme `FOR NO KEY UPDATE` aus?
- **Nach `commit` bzw. `rollback`:** `user.oidc_sub` vorher übernehmen (W.72).
- **W.56 + W.58** ändern parallel `admin_images.py` bzw. die Sammelmigration über `adopt_linked_image`. Hier `image_download.py` nur ändern, wenn nötig; sonst nur `images.py`. Bei einem Konflikt meldet sich der Master.
- **DB-Tests** nur mit `DB_NAME=test…` auf freiem Port.

## Checkpoints
- keine

## Abnahme
- Upload, Übernahme und zweiter Upload laufen nacheinander; keine doppelte `sort_order`, keine doppelte Übernahme; Revision unverändert
- Tests oben grün, Gegenprobe belegt
- Verifikation gemäß Projekt-CLAUDE.md (Backend inklusive DB-Tests)
