# Bericht W.56: Abgeleitete Felder aus `data` verwerfen, Sammelmigration je Rezept

> Branch `W.56-data-und-migration` · Basis `2ad2d07` (HEAD-Start `ee28c11`, nur `docs(roadmap)`) · Stand siehe Commits · 2026-11-24 · Dauer: 22:02 – 22:11 (9 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
`RecipeData.drop_derived_fields` verwirft jetzt `revision`, `first_image_id`, `created_by` und `lastUpdated` (Menge `DERIVED_FIELDS` in `schemas/recipe.py`), ohne 422, für POST, PUT und den Gesamtimport. Altbestand bleibt lesbar und verliert die Felder beim nächsten PUT. `POST /admin/migrate-images` arbeitet je Rezept in eigener Transaktion: Ein Fehler (auch ein DB-Fehler, der die Transaktion vergiftet) stoppt den Lauf nicht, übernommene Rezepte sind sofort committet und nicht mehr gesperrt, Dateien eines gescheiterten Rezepts verschwinden. Die Antwort ist unverändert.

## Commits
- `a0438f3` fix(backend): abgeleitete Felder nie in recipes.data speichern
- `714945b` fix(backend): Sammelmigration der Bild-Links committet je Rezept
- `cc4a647` docs(db): Rule zu abgeleiteten Feldern und Sammelmigration je Rezept
- (dieser Bericht) docs(roadmap): Bericht W.56

## Verifikation
- `uv sync --frozen` (lokal mit `--python cpython-3.14-windows-x86_64-none`, ARM-Falle laut Rule) → ok
- `uv audit --frozen --preview-features audit-command` → keine Funde, Exit 0
- `uv run ruff check` → ok; `uv run ruff format --check` → 89 Dateien formatiert
- `uv run pytest --durations=10` mit DB (`postgres:16-alpine`, freier Port, `DB_NAME=test_cookbook`) → 506 passed in 40,7 s
- Gegenprobe: beide W.58-Tests gegen die alte Route (`git show HEAD:…`) → rot; danach zurück
- Container nicht gebaut: keine Änderung an Abhängigkeiten, Dockerfile oder Migrationen
- Sichtprüfung: keine (kein Frontend)
- Prüfzeit: ~1 min; größter Posten: pytest mit DB (41 s)
- Tests: +5 / −0 (501 → 506); Suite vorher nicht gemessen, nachher 40,7 s; langsamste: `test_revision.py::test_every_writer_renews_revision` 1,67 s; neu `test_migration_survives_db_error` 0,93 s
- Prüfskripte: nur Scratchpad (Gegenprobe)

## Struktur und Doku
- Gewachsene Dateien: `tests/db/test_admin_images.py` (+122), `tests/db/test_revision.py` (+~90, W.56-Tests neben dem bestehenden `revision`-Test, weil dort schon Import-Helfer und `drop_derived_fields` geprüft werden). Keine neuen Module, keine Duplikate.
- Wächtertest `test_every_writer_renews_revision` angepasst: Die `strip-image-ids`-Altlast entsteht jetzt per SQL (`_store_legacy`, Core-Update mit `revision = gen_random_uuid()`), weil die API `first_image_id` nicht mehr speichert.
- Rule `backend-db.md` nachgetragen (abgeleitete Felder, Sammelmigration je Rezept, nginx-Timeout). CLAUDE.md stimmt.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- Runde 1 (22:24 – 22:26, 2 min): Merge-Konflikt mit `main` (W.74, `39c64ff`) in `backend/tests/db/test_revision.py` → `7e3a9f5` (Merge von `main`). Konflikt nur im Importblock (`json` aus W.56, `logging` aus W.74), beide behalten; die Testgruppen beider Seiten hingen ohne Überschneidung an. `backend-db.md` automatisch zusammengeführt. Verifikation erneut: `uv sync --frozen`, `uv audit` (keine Funde), `ruff check`, `ruff format --check` ok, `pytest` mit DB (`postgres:16-alpine`, freier Port) → 509 passed in 44,9 s.

## Abweichungen vom Auftrag
- **Lesestelle im Frontend nicht geändert** (Auftrag 2: Fundstellen im Umfang; zugleich „Nicht in diesem Auftrag: Frontend“ und „Frontend nur lesend“). Fund: `frontend/src/js/recipeMapping.ts` `detailToRecipe` setzt `lastUpdated: detail.updated_at` und spreizt danach `...data`; ein `lastUpdated` im gespeicherten `data` (Altbestand) **überschreibt** damit `updated_at`. `first_image_id` und `created_by` sind dort korrekt ausgeschlossen bzw. nachgesetzt. Auswirkung: Für Rezepte mit Altbestand trägt die Detailfassung einen alten Zeitstempel (Sortierung „zuletzt geändert“ in `HomeView`, sobald die Detailfassung in der Liste landet), bis das Rezept einmal gespeichert ist. Kein Backend-Leser gefunden: Antwortfelder kommen aus Spalten bzw. `recipe_images`, `RecipeListItem` liest aus `data` nur `author`, `subtitle`, `imageurl`; `SharedRecipe.vue` setzt beide Felder explizit. Siehe Folgepunkte.
- Sperrtest mit `FOR UPDATE NOWAIT` aus dritter Verbindung statt `waiting_on_locks`: prüft direkt „nicht gesperrt“, ohne auf Warten zu pollen. Fehlerfälle werden im Mock gesammelt und erst nach dem Lauf geprüft (eine Assertion im Mock finge der Sammellauf sonst als `failed` ab).

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Bewertungen aus dem Auftrag
- **`strip-image-ids`:** wird für Neuanlagen nicht mehr gebraucht, für Altbestand weiterhin (bereinigt `first_image_id` ohne Speichern durch Nutzer). Nicht entfernt. Entfernen sinnvoll, sobald eine Datenmigration den Bestand bereinigt hat oder der Endpunkt im Betrieb einmal gelaufen ist und `cleaned` 0 meldet; `lastUpdated`/`created_by` deckt er nicht ab.
- **Export (11.1):** `services/export.py` schreibt `data` unverändert aus der Spalte (samt Altfeldern) und `created_by` separat aus der Spalte. Der Import validiert `data` über `RecipeData` und verwirft die Felder; Test `test_derived_fields_from_zip_dropped` (mit allen vier Feldern) grün.
- **Langer Lauf:** `migrate-images` liegt unter nginx `location /api/` ohne eigenen `proxy_read_timeout` (Standard 60 s; nur `/api/v1/ai/` 150 s und `= /api/v1/admin/import` 1800 s, `frontend/.docker/nginx/prod.conf`). Nicht umgebaut. Mit Commit je Rezept bleibt der Fortschritt bis zum Abbruch erhalten; ob das Backend nach dem 504 weiterläuft, ist unbestätigt.

## Offen und Folgepunkte
- **Frontend `detailToRecipe`:** `lastUpdated` (und vorsorglich `first_image_id`/`created_by`) nach `...data` aus der Antwort setzen bzw. `lastUpdated` aus `data` verwerfen, Spec in `recipeMapping.spec.ts`. Alternative ohne Frontend: Backend verwirft `DERIVED_FIELDS` auch in `RecipeResponse.data` (API-Änderung, wirkt auf alte PWA-Stände). Empfehlung: Frontend-Fix, XS.
- **Timeout `migrate-images`:** eigene `location = /api/v1/admin/migrate-images` mit längerem `proxy_read_timeout` (wie Import) plus Hinweis für den äußeren Proxy, oder Lauf in Hintergrund-Task mit Statusabfrage. Empfehlung: nginx-Location, S.
- **Session-Listener** aus `_discard_files_unless_committed` bleiben je übernommenem Rezept bis Ende der Request-Session registriert (wirkungslos, O(n²) Aufrufe bei sehr vielen Rezepten). Entfernen innerhalb des Dispatch ist riskant (Liste wird gerade iteriert); erst bei Bedarf, XS–S.

## Status je Roadmap-Punkt
- `W.56` fertig
- `W.58` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.56 Abgeleitete Felder aus data verwerfen · 2026-11-24 · a0438f3`
`- [x] W.58 Sammelmigration committet je Rezept · 2026-11-24 · 714945b`
