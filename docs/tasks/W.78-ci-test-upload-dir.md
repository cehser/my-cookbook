# Auftrag W.78: CI rot – Bildtest schreibt nach `/app/uploads`

> Erstellt 2026-11-26 vom Master · Roadmap: `ROADMAP.md` Punkt W.78 · Basis: `main@0a1d940` · Aufwand: XS · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Die Backend-Tests laufen in der CI (Linux, ohne Schreibrecht auf `/app`) grün. Kein Test schreibt außerhalb von `tmp_path`.

## Befund (CI-Lauf nach Push von `main`, 2026-11-26)
- `tests/test_image_processing.py::test_over_pixel_limit_rejected_before_decoding` scheitert mit `PermissionError: [Errno 13] Permission denied: '/app'`.
- Der Test ruft in Z. 92 `images.store_image_stream(uuid.uuid4(), uuid.uuid4(), stream)` auf, ohne `settings.upload_dir` auf `tmp_path` zu setzen. `_recipe_dirs` legt deshalb `/app/uploads/<uuid>/originals` an.
- Unter Windows legt Python `C:\app\uploads` an, der Test ist dort grün. Daher fiel der Fehler lokal nie auf. Eingeführt mit `5375323` (U.22).

## Auftrag
1. Den Test so ändern, dass er `settings.upload_dir` per `monkeypatch` auf `tmp_path` setzt, nach dem Muster von `test_pixel_limit_boundary` im selben Modul. Alternativ setzt ein autouse-Fixture in `tests/conftest.py` für alle Tests ohne DB `upload_dir` auf `tmp_path`. Das ist robuster, prüfen und begründen.
2. **Alle Tests absuchen,** die über `images.*`, `store_image_*`, `upload_path` oder `download_and_store_image` ins echte Upload-Verzeichnis schreiben könnten, mit und ohne DB. Fundstellen ebenso absichern.
3. **Gegenprobe:**
   - Lokal einen Lauf mit `UPLOAD_DIR` auf ein schreibgeschütztes bzw. nicht vorhandenes, nicht anlegbares Verzeichnis, falls unter Windows möglich.
   - Alternativ mit einem Wächter-Fixture, das einen Schreibversuch außerhalb von `tmp_path` sichtbar macht.
   - Ergebnis im Bericht.
4. Rule `.claude/rules/backend-tooling.md`: Fallstrick „Tests nie ins echte `upload_dir`; Windows legt `C:\app` stillschweigend an, die CI scheitert“.

## Nicht in diesem Auftrag
- Produktivcode

## Entscheidungen, die ich treffe
- keine

## Checkpoints
- keine

## Abnahme
- `uv run pytest` grün, und kein Test schreibt außerhalb von `tmp_path`. Belegt per Gegenprobe oder Wächter.
- Verifikation gemäß Projekt-CLAUDE.md (Backend inklusive DB-Tests)
