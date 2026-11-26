---
paths:
  - backend/pyproject.toml
  - backend/uv.lock
  - backend/Dockerfile
  - backend/tests/**
  - .github/workflows/ci.yml
---

# Backend: uv, Tests, ruff

- **Windows on ARM:** `cryptography` hat kein `win_arm64`-Wheel, `uv sync` mit dem ARM-Python baut aus dem Quellcode und scheitert. Lokal das x86_64-CPython nehmen: `uv sync --python cpython-3.14-windows-x86_64-none`. Der Container (Linux) ist nicht betroffen.
- **Tests ohne lifespan:** `httpx.AsyncClient` mit `ASGITransport` (Fixture `client`), nie `TestClient` als Context-Manager – der `lifespan` würde Alembic-Migrationen starten. Requests mit Präfix `/api` wie hinter nginx.
- **Overrides:** `get_current_user` immer überschreiben (legt sonst User in der DB an), `get_db` durch `FakeSession` (Fixtures `as_role`, `override_db` in `tests/conftest.py`).
- **Routen aufzählen:** Seit FastAPI 0.137 enthält `app.routes` eingebundene Router als Baum. Flach über `fastapi.routing.iter_route_contexts(app.routes)`.
- **ruff/isort:** `alembic` ist als Third-Party konfiguriert, weil der Ordner `backend/alembic/` es sonst als First-Party einsortiert.
- **Updates:** Majors einzeln per `uv lock --upgrade-package <paket>` nach Anheben der Untergrenze in `pyproject.toml`, je ein Commit mit Smoke-Tests und `ruff check`.
- **Audit:** `uv audit --frozen --preview-features audit-command` (CI-Job `backend`, lokal ohne Sync). Prüft `uv.lock` inkl. Dev-Gruppe gegen OSV (`api.osv.dev`). Stand uv 0.13.8 (0.13.9 laut Changelog ohne Änderung am Audit): Preview (Feature `audit-command`; ohne Flag nur eine Warnung), keine Schwelle nach Schweregrad, jeder Fund scheitert mit Exit 1, Netzfehler mit Exit 2. Gemeldet werden auch „adverse statuses“ (PyPI-Projekt deprecated/quarantined); ob sie den Exit-Code ändern, ist unbestätigt.
  - **Ausnahmen** je ID in `pyproject.toml`, jede mit Kommentar (Grund, Datum, Wiedervorlage); Aliase (CVE, GHSA, PYSEC) greifen gleichermaßen. `ignore-until-fixed` bevorzugen, wenn es noch keinen Fix gibt:
    ```toml
    [tool.uv.audit]
    ignore = ["PYSEC-…"]              # Grund, 2026-…
    ignore-until-fixed = ["GHSA-…"]   # Grund, 2026-…
    ```
    Eine Ausnahme ohne Treffer (Fix eingespielt, ID vertippt) warnt nur (`Ignored vulnerability … does not match`, Exit 0; geprüft mit uv 0.13.9), deshalb bei Updates die Ausgabe des Audits auf diese Warnung prüfen und erledigte Ausnahmen entfernen.
  - **Zurückgezogene Advisories:** `uv-audit` 0.13.8 filtert das OSV-Feld `withdrawn` nicht selbst (Quelle geprüft), ob OSV sie in `querybatch` liefert, ist unbestätigt. Bei einem Fund erst den Eintrag unter `https://osv.dev/vulnerability/<ID>` prüfen; ist er zurückgezogen: Re-run, hält er sich, per `ignore` mit Kommentar ausnehmen.
  - **Gegenprobe** ohne `uv lock`: Version eines Pakets in `uv.lock` von Hand senken und mit `UV_SKIP_WHEEL_FILENAME_CHECK=1` auditieren (sonst scheitert das Parsen an den Wheel-Namen), danach `git checkout -- uv.lock`.
- **root_path:** `FastAPI(root_path="/api")` ist deprecated, bleibt aber, die Warnung ist in `main.py` gezielt unterdrückt. `uvicorn --root-path /api` erwartet ein Proxy, das das Präfix entfernt (App läge unter `/health`, geprüft im Container mit uvicorn 0.54); nginx reicht `/api/` mit Präfix durch. Ablösen nur zusammen mit `proxy_pass http://backend:8000/;` in `prod.conf` und Anpassung der Tests (`ASGITransport(root_path=...)`).
- **Logging:** `alembic/env.py` ruft `fileConfig` auf; ohne `disable_existing_loggers=False` würde das den Logger `app` stumm schalten. Der Handler für `app` hängt in `main.py`.
- **openai ≥ 3** nutzt HTTPX2 mit dem OS-Trust-Store statt certifi. Das Image braucht `ca-certificates` (in `python:3.14-slim` enthalten).
- **DB-Tests:** `tests/db/`, Marker `db`. Laufen nur mit `DB_HOST` gesetzt und `DB_NAME` mit Präfix `test` (sie leeren das Schema), sonst übersprungen; mit `CI=true` ist Überspringen ein Fehler. Lokal: Container `postgres:16-alpine` wie CI und Compose (Collation `C`; das Debian-Image `postgres:16` sortiert mit `en_US.utf8` anders, `test_recipe_lifecycle` scheitert dann an der Tag-Reihenfolge), dann `DB_HOST=127.0.0.1 DB_PORT=<port> DB_NAME=test_cookbook DB_USER=… DB_PASSWORD=… uv run pytest -m db`. Windows: Feste Host-Ports scheitern oft an dynamisch reservierten Bereichen („access permissions“); Container mit `-p 127.0.0.1::5432` starten und den Port per `docker port <name> 5432` lesen. Dann `DB_HOST=127.0.0.1`, nicht `localhost`: Das löst auf `::1` auf, und der Lauf hängt ohne Fehler. Die CI trennt: Job `backend` mit `-m "not db"`, Job `backend-db` mit Service-Container.
- **Tests nie ins echte `UPLOAD_DIR`:** Vorgabe `/app/uploads`; Windows legt `C:\app\uploads` stillschweigend an, die CI (Linux, kein Schreibrecht auf `/app`) scheitert (W.78). Das autouse-Fixture `_isolated_upload_dir` in `tests/conftest.py` setzt `images.UPLOAD_DIR` je Test auf ein frisches Temp-Verzeichnis (gilt auch für `tests/db/`). Wer die Dateien prüft, setzt `image_service.UPLOAD_DIR` selbst auf `tmp_path`. Gemeint ist das Modulattribut `images.UPLOAD_DIR` (beim Import aus `settings.upload_dir` gelesen), nicht `settings.upload_dir`; neuer Code darf den Pfad nicht anders zwischenspeichern (`from … import UPLOAD_DIR`), sonst greift das Fixture nicht. Gegenprobe: `UPLOAD_DIR=<vorhandene Datei>/uploads uv run pytest` (nicht anlegbar, jeder Schreibversuch scheitert).
- **Plattform:** lokal Windows, CI und Container Linux. Attrappen für Dateisystemfunktionen nicht auf Pfadformen bauen: `shutil.rmtree` ruft unter Linux `os.unlink(<nur Name>, dir_fd=…)` auf, unter Windows mit vollem Pfad (W.32, CI-Fehler 2026-11-16).
