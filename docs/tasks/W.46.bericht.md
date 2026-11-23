# Bericht W.46: Python-Abhängigkeiten in der CI auf Schwachstellen prüfen

> Branch `W.46-python-audit-ci` · Basis `e9d0f11` (HEAD-Basis `12debaf`, nur `docs(roadmap)`) · Stand `582eddb` · 2026-11-23 · Dauer: 14:12 – 14:20 (8 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Der Job `backend` prüft `uv.lock` nach `uv sync --frozen` mit `uv audit --frozen --preview-features audit-command` gegen OSV. Jeder Fund lässt den Schritt mit Exit 1 scheitern, ein Netzfehler mit Exit 2. `publish` hängt unverändert an `backend` (`needs: [frontend, backend, backend-db]`). Ausnahmen je ID mit Kommentar unter `[tool.uv.audit]` in `backend/pyproject.toml`, dokumentiert in der Rule.

## Werkzeugwahl
- **`uv audit`** statt `pip-audit`: in der CI-Version uv 0.13.8 enthalten (lokal per `uv tool run --from uv==0.13.8` geprüft), keine neue Abhängigkeit, liest das Lock direkt (kein Export, kein Sync nötig). Geprüft wird auch die Dev-Gruppe.
- **Version/Status:** uv 0.13.8 (2026-11-12), `uv audit` ist Preview, Feature `audit-command` (Doku „Preview features“, Changelog 0.13.8 führt `uv audit` unter „Preview features“). Ohne Flag nur die Warnung „`uv audit` is experimental …“; das Flag ist gesetzt.
- **Lizenz:** `MIT OR Apache-2.0` (PyPI `uv`).
- **Schwelle:** keine Option nach Schweregrad (CLI-Referenz, Settings-Referenz; die JSON-Ausgabe enthält auch kein Schweregrad-Feld). Laut Auftrag akzeptabel, weil Ausnahmen je ID gehen: `--ignore`, `--ignore-until-fixed` bzw. `[tool.uv.audit] ignore`/`ignore-until-fixed`.
- Quellen: docs.astral.sh/uv/reference/cli/#uv-audit, docs.astral.sh/uv/concepts/preview/, docs.astral.sh/uv/reference/settings/, pypi.org/project/uv/, GitHub `astral-sh/uv` CHANGELOG und Quellcode `crates/uv-audit` @0.13.8.

## Commits
- `63006ff` ci(ci): Python-Abhängigkeiten per uv audit prüfen
- `582eddb` docs(ci): uv audit, Ausnahmen und zurückgezogene Advisories dokumentieren

## Verifikation
- Lokaler Lauf gegen das aktuelle Lock (uv 0.13.8 und lokal 0.13.0): `Found no known vulnerabilities and no adverse project statuses in 50 packages`, Exit 0
- Gegenprobe: `pyyaml` in `uv.lock` von Hand auf 5.3 gesetzt (mit `UV_SKIP_WHEEL_FILENAME_CHECK=1`, sonst Parse-Fehler wegen Wheel-Namen) → 2 Funde (PYSEC-2020-96, PYSEC-2021-142), Exit 1. Danach verworfen (`git checkout -- uv.lock`, Status sauber)
- Ausnahmen: `--ignore PYSEC-2020-96` → 1 Fund, Exit 1; beide IDs → Exit 0; per CVE-Alias (`CVE-2020-14343`, `CVE-2020-1747`) ebenso Exit 0; `[tool.uv.audit] ignore = ["PYSEC-2020-96"]` in `pyproject.toml` → 1 Fund (temporär, verworfen)
- Netzfehler: `--service-url http://127.0.0.1:9/` → `error: Request failed after 3 retries …`, Exit 2 (scheitert, nicht still)
- Backend: `uv sync --frozen --python cpython-3.14-windows-x86_64-none` ok, `ruff check` → All checks passed, `ruff format --check` → 64 files already formatted, `pytest` → 164 passed, 30 skipped (DB) in 5.52 s
- CI-Datei: `actionlint` lokal nicht verfügbar; per Durchsicht und YAML-Parse geprüft (Schritte im Job `backend`: sync, audit, ruff check, ruff format, pytest). Neuer Schritt ist ein `run:`, keine neue Action
- Sichtprüfung: keine
- Prüfzeit: ~1 min; größter Posten: `uv sync` (Erstinstallation im Worktree)
- Tests: +0 / −0; Suite 5.52 s; langsamste: `test_process_image_sizes_and_format[size0-JPEG-RGB-expected_optimised0]` 1.50 s
- Prüfskripte: nur Scratchpad (Einzelbefehle, Ablauf in der Rule unter „Gegenprobe“)

## Struktur und Doku
- Gewachsene Dateien, neue Module, Duplikate: keine
- Nachgetragen in `CLAUDE.md` (Verifikation/CI, ein Satz), `.claude/rules/backend-tooling.md` (Aufruf, Preview, Ausnahmen, zurückgezogene Advisories, Gegenprobe), `docs/DEVELOPMENT-GUIDELINES.md` 10.3 (Backend erwähnt)

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Ausnahmen nicht als CLI-Flags im CI-Schritt, sondern unter `[tool.uv.audit]` in `pyproject.toml`: gelten so auch lokal, TOML erlaubt Kommentar je ID. Ein leerer Abschnitt ist nicht angelegt (Muster in der Rule).

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Zurückgezogene Advisories:** `uv-audit` 0.13.8 wertet das OSV-Feld `withdrawn` nicht aus (Quellcode `crates/uv-audit` ohne Treffer); ob OSV `querybatch` zurückgezogene Einträge liefert, ist unbestätigt, ein PyPI-Beispiel ließ sich nicht finden. Umgang in der Rule festgehalten (prüfen, Re-run, sonst `ignore` mit Kommentar).
- **Adverse statuses** (PyPI deprecated/quarantined): ob sie den Exit-Code ändern, ist unbestätigt (weder Doku noch auffindbarer Code). Klärt sich beim ersten Fall.
- uv 0.13.9 ist seit 2026-11-17 verfügbar; CI und Dockerfile bleiben bei 0.13.8 (nicht im Scope).

## Status je Roadmap-Punkt
- `W.46` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.46 Python-Abhängigkeiten in der CI per uv audit prüfen · 2026-11-23 · 582eddb`
