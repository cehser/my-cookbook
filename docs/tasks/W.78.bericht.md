# Bericht W.78: CI rot – Bildtest schreibt nach `/app/uploads`

> Branch `W.78-ci-upload-dir` · Basis `0a1d940` (HEAD-Basis `89cc92b`, nur `docs(roadmap)`) · Stand `aeebadb` · 2026-11-26 · Dauer: 17:03 – 17:08 (5 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Ein autouse-Fixture `_isolated_upload_dir` in `backend/tests/conftest.py` setzt `images.UPLOAD_DIR` für jeden Test (auch `tests/db/`) auf ein frisches Temp-Verzeichnis. `test_over_pixel_limit_rejected_before_decoding` schreibt damit nicht mehr nach `/app/uploads`. Die Gegenprobe mit nicht anlegbarem `UPLOAD_DIR` ist vor dem Fix rot (genau dieser Test), danach grün, auch für alle DB-Tests.

## Commits
- `e1469e0` fix(backend): Tests schreiben nie ins echte Upload-Verzeichnis
- `aeebadb` docs(backend): Fallstrick Upload-Verzeichnis in Tests festhalten

## Verifikation
- Gegenprobe vor dem Fix: `UPLOAD_DIR=<backend>\pyproject.toml\uploads uv run pytest -m "not db"` → 1 failed (`test_over_pixel_limit_rejected_before_decoding`, `FileExistsError` beim `mkdir`), 403 passed. Die Datei als Elternteil macht jeden Schreibversuch unmöglich, unter Windows wie unter Linux.
- Gegenprobe nach dem Fix: dieselbe Variable → `-m "not db"` 404 passed; `-m db` (postgres:16-alpine, freier Port) 109 passed. Kein Test schreibt also ins konfigurierte Upload-Verzeichnis.
- `uv sync --frozen` (x86_64-Python, siehe Rule) → ok; `uv audit --frozen --preview-features audit-command` → keine Funde; `uv run ruff check` → ok; `uv run ruff format --check` → ok; `uv run pytest` mit DB → 513 passed in 35,6 s
- Sichtprüfung: keine
- Prüfzeit: ~1 min; größter Posten: DB-Tests (34 s)
- Tests: +0 / −0 (Fixture, kein neuer Test); Suite ohne DB vorher 6,6 s (mit 1 Fehlschlag), nachher 2,6 s; langsamste: `tests/db/test_revision.py::test_every_writer_renews_revision` 1,59 s
- Prüfskripte: nur Scratchpad (Gegenprobe als Einzeiler, in der Rule beschrieben)

## Struktur und Doku
- Gewachsene Dateien, neue Module, bewusste Duplikate: keine
- Berührte Aussagen: nachgetragen in `.claude/rules/backend-tooling.md` (Fallstrick „Tests nie ins echte `UPLOAD_DIR`“ samt Gegenprobe)

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Auftrag nennt `settings.upload_dir`. Wirklich gelesen wird das Modulattribut `images.UPLOAD_DIR` (beim Import aus `settings.upload_dir` gebildet); alle bestehenden Tests patchen dieses. Das Fixture patcht ebenfalls `images.UPLOAD_DIR`; `settings.upload_dir` zu patchen wäre wirkungslos. In der Rule festgehalten.
- Variante autouse-Fixture statt Einzelkorrektur gewählt: fängt auch künftige Tests ab, die vergessen zu patchen, kostet nur ein Temp-Verzeichnis je Test. Verzeichnis über `tmp_path_factory.mktemp("uploads")` (pytests Temp-Basis, getrennt vom `tmp_path` des Tests), damit Tests, die `tmp_path` per `rglob` prüfen, keine fremden Dateien sehen. Der betroffene Test selbst blieb unverändert.
- Suche (Auftrag Punkt 2): Schreibwege `store_image_files`, `store_image_stream`, `download_and_store_image`, `delete_*_files`, Export/Import. Alle übrigen Fundstellen (`test_image_files`, `test_import`, `test_export`, `test_image_download`, `tests/db/test_api`, `test_admin_images`, `test_export`, `test_import`, `test_revision`) patchen `UPLOAD_DIR` bereits selbst; einzige Lücke war der genannte Test. Belegt durch die Gegenprobe.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- keine

## Status je Roadmap-Punkt
- `W.78` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.78 CI rot – Bildtest schreibt nach /app/uploads · 2026-11-26 · aeebadb`
