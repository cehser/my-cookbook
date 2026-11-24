# Bericht W.72: Nährwerte schätzen liefert 500 (MissingGreenlet nach Rollback)

> Branch `W.72-naehrwerte-500` · Basis `36cc77c` · Stand `00ff7f3` · 2026-11-24 · Dauer: 20:48 – 20:54 (6 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
„Nährwerte schätzen“ speichert wieder: `routes/nutrition.py` übernimmt `user.oidc_sub` vor dem `rollback()` in eine lokale Variable. Die DB-Tests laden den angemeldeten Nutzer jetzt für alle Tests in der Request-Session (`as_db_user`), wie `get_current_user` im Betrieb; ohne den Fix sind damit 8 der 13 Nährwert-DB-Tests rot (`MissingGreenlet`), mit Fix alle grün.

## Commits
- `42988e7` fix(ai): Nährwerte nach Rollback ohne MissingGreenlet speichern
- `4b99f86` test(backend): DB-Tests laden Nutzer in der Request-Session
- `00ff7f3` docs(backend): Fallstrick Rollback und verfallene ORM-Objekte

## Verifikation
- Gegenprobe ohne Fix (neue Fixture, alter Route-Code): `pytest -m db tests/db/test_nutrition.py` → 8 failed, 5 passed (`sqlalchemy.exc.MissingGreenlet`)
- `uv sync --frozen` → ok (lokal mit `--python cpython-3.14-windows-x86_64-none`, Rule `backend-tooling.md`)
- `uv audit --frozen --preview-features audit-command` → keine Funde
- `uv run ruff check` → ok; `uv run ruff format --check` → 89 Dateien formatiert
- `uv run pytest` (ohne DB) → 404 passed, 97 skipped, 4,6 s
- `uv run pytest` mit DB (`postgres:16-alpine`, freier Port, `DB_NAME=test_cookbook`) → 501 passed, 31,4 s
- Container nicht gebaut: keine Änderung an Abhängigkeiten, Dockerfile oder Migrationen
- Sichtprüfung: keine
- Prüfzeit: ~1 min; größter Posten: DB-Suite
- Tests: +0 / −0 (Fixture geändert, ein Test angepasst); Suite vorher nicht separat gemessen (DB-Läufe während der Arbeit 31,6–33,5 s), nachher 31,4 s; langsamste: `tests/db/test_revision.py::test_every_writer_renews_revision` 1,34 s
- Prüfskripte: nur Scratchpad (keine)

## Struktur und Doku
- Gewachsene Dateien, neue Module, bewusste Duplikate: keine
- Berührte Aussagen: Rule `backend-db.md` um den Fallstrick ergänzt, `paths` um `routes/nutrition.py` und `tests/db/**` erweitert. `backend-tooling.md` („Overrides: `get_current_user` immer überschreiben“) bezieht sich auf die Smoke-Tests ohne DB und stimmt noch.

## Weitere Fundstellen (Auftrag Punkt 3)
Geprüft wurden alle `rollback()` in `backend/app` (`commit()` ist unkritisch, die Session nutzt `expire_on_commit=False`):
- `routes/nutrition.py` Z. 68: **Fehler**, behoben. Z. 84: Rollback direkt vor `raise`, unkritisch.
- `routes/recipes.py` `create_recipe` (Rollback bei `IntegrityError`): danach nur `raise`, unkritisch.
- `routes/recipes.py` `update_recipe` (Wiederholung/409): Antwort wird vor dem Rollback gebaut, danach `return`/`raise`, unkritisch.
- `routes/recipes.py` `adopt_recipe_image` (`ImageDownloadError`): danach nur Log mit `recipe_id` (UUID-Parameter) und `raise`, unkritisch.
- `services/import_zip.py` (Rollback je Rezept und im Fehlerpfad): danach Zugriffe nur auf `_RecipeDoc` (Pydantic) und `ctx.admin_sub` (UUID, in `admin_export.import_all` vor dem Aufruf als Wert übergeben), unkritisch. Die gesamte Import-Suite läuft mit der neuen Fixture grün.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Regressionstest als Umstellung der gemeinsamen Fixture `as_db_user` statt als einzelner Testfall: So laufen alle 97 DB-Tests mit realistischem Nutzer und fangen das Muster auch in künftigen Routen. Folge: `test_last_admin_cannot_be_demoted_by_other` stützte sich auf den veralteten Override-Stand („Rolle im Override noch admin“) und setzt den losgelösten Admin jetzt ausdrücklich.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- keine

## Status je Roadmap-Punkt
- `W.72` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.72 Nährwerte schätzen liefert 500 (MissingGreenlet nach Rollback) · 2026-11-24 · 00ff7f3`
