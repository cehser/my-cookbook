# Auftrag W.56: Abgeleitete Felder aus `data` verwerfen, Sammelmigration je Rezept

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkte W.56, W.58 · Basis: `main@2ad2d07` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- **W.56:** In `recipes.data` landen keine Felder mehr, die neben dem Rezept geführt werden (`first_image_id`, `lastUpdated`, `created_by`). Heute verwirft `RecipeData.drop_derived_fields` nur `revision`. Alte PWA-Stände oder Importe können die übrigen Felder noch mitschicken.
- **W.58:** Die Sammelmigration `POST /admin/migrate-images` committet je Rezept:
  - Ein Fehler bricht den Lauf nicht ab, und der Fortschritt bleibt erhalten.
  - Es sind nicht alle Rezepte bis zum Ende gesperrt.
  - Heute läuft alles in einer Transaktion mit einem `commit()` am Ende (`app/routes/admin_images.py`, `migrate_image_urls`). `adopt_linked_image` sperrt dabei jede Zeile per `FOR UPDATE`, und die Sperren halten bis zum Schluss.

## Erst lesen
1. `backend/app/schemas/recipe.py`: `RecipeData`, `drop_derived_fields`, `extra: "allow"`, `storable_data` aus 13.2
2. `backend/app/routes/admin_images.py`: `migrate_image_urls`, `strip_image_ids` als Vorbild für das Bereinigen von `first_image_id`
3. `backend/app/services/image_download.py`: `adopt_linked_image`, `_discard_files_unless_committed`, `_lock_recipe`
4. Rule `.claude/rules/backend-db.md`: Revision, Sperren, Verlinkte Bilder, Fallstrick „nach `rollback()` verfallen ORM-Objekte“ (W.72)
5. Frontend nur lesend: `js/recipeMapping.ts`. `recipeToPayload` und `detailToRecipe` schließen die Felder schon aus.

## Auftrag
### W.56
1. **Verwerfen:** `drop_derived_fields` verwirft zusätzlich `first_image_id`, `lastUpdated` und `created_by`. Das gilt für POST, PUT und den Gesamtimport (ZIP), überall dort, wo `RecipeData` validiert.
2. **Bestand:**
   - Eine Datenmigration gibt es nicht; vorhandene Werte verschwinden beim nächsten Speichern des Rezepts.
   - Prüfen, ob gespeicherte Werte in `data` irgendwo gelesen werden. Wenn ja: im Bericht nennen; die Fundstelle liest künftig die Spalte bzw. das Feld neben dem Rezept, das ist im Umfang.
   - Ob `strip-image-ids` danach noch gebraucht wird, im Bericht bewerten, nicht entfernen.
3. **Export:** Prüfen, ob der Gesamtexport (11.1) die Felder aus `data` oder aus den Spalten schreibt. Ein Export mit altem Bestand darf beim Import nicht scheitern, er verwirft die Felder nur.

### W.58
4. **Commit je Rezept:**
   - Jedes Rezept läuft in eigener Transaktion: Übernahme, `commit`; bei Fehler `rollback`, zählen, weiter.
   - Alles, was nach `commit` bzw. `rollback` gebraucht wird, vorher in Variablen übernehmen (W.72): IDs der Kandidaten, `user.oidc_sub`.
   - Kandidaten als ID-Liste laden, nicht als ORM-Objekte über die Commits hinweg.
5. **Dateien:** Die Aufräumlogik aus U.25 (`_discard_files_unless_committed`) muss bei Commit je Rezept stimmen: übernommene Dateien bleiben, Dateien eines gescheiterten Rezepts verschwinden.
6. **Antwort:** Antwort wie bisher (`total_candidates`, `migrated`, `failed`). Das Frontend `AdminImages` bzw. die Wartung bleibt unverändert.

### Gemeinsam
7. **Rule** `backend-db.md` nachziehen: Verwerfen der Felder, Sammelmigration je Rezept.

## Tests
- **W.56:**
  - POST und PUT mit `first_image_id`, `lastUpdated` und `created_by` in `data` → nicht gespeichert, die Spalten bzw. Antwortfelder sind unverändert richtig.
  - ZIP-Import mit diesen Feldern → kein Fehler, nicht gespeichert.
  - Ein Rezept mit Altbestand in `data` → bleibt lesbar, verliert die Felder beim nächsten PUT.
- **W.58** (DB-Tests):
  - Drei Kandidaten, der mittlere scheitert (Download-Mock wirft) → erstes und drittes übernommen und committet, das mittlere unverändert, `failed` = 1.
  - Ein Fehler, der die Session vergiften würde (DB-Fehler im mittleren Rezept) → die übrigen werden trotzdem übernommen.
  - Während des Laufs ist ein schon fertiges Rezept nicht mehr gesperrt; Muster `waiting_on_locks` aus `tests/db/helpers.py`.
  - Dateien eines gescheiterten Rezepts sind weg.

## Nicht in diesem Auftrag
- W.59 (Upload nimmt die Rezeptsperre), W.74 (409-Logging)
- Datenmigration für den Bestand
- Frontend

## Entscheidungen, die ich treffe
- keine. Vorgabe: keine Datenmigration, der Bestand bereinigt sich beim nächsten Speichern.

## Fallstricke
- **Revision:** Jede Übernahme erneuert die Revision über `before_update`. Das bleibt so.
- **Nutzer und ORM-Objekte nach `rollback`:** siehe W.72. Die DB-Fixture `as_db_user` lädt den Nutzer inzwischen aus der Request-Session und fängt das.
- **Langer Lauf:** Bei vielen Rezepten dauert der Lauf. nginx hat für `/api/` 60 s. Prüfen, ob die Route schon unter einem längeren Timeout liegt; sonst nur im Bericht nennen (Folgepunkt), nicht umbauen.
- **DB-Tests** nur mit `DB_NAME=test…` auf freiem Port.

## Checkpoints
- keine

## Abnahme
- Abgeleitete Felder werden nie mehr in `data` gespeichert; Altbestand lesbar
- Sammelmigration committet je Rezept, ein Fehler stoppt sie nicht, keine Sperren bis zum Schluss
- Tests wie oben grün
- Verifikation gemäß Projekt-CLAUDE.md (Backend inklusive DB-Tests)
