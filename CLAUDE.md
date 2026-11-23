# my-cookbook

## Zweck
Selbst gehostetes Familien-Kochbuch als PWA: Vue-3-SPA (offline-fähig) + FastAPI-Backend + PostgreSQL, OIDC-Login, AI-Import über OpenAI. Betrieb per Docker Compose hinter Reverse-Proxy. Repo auf GitHub. Überblick und Betrieb: [README.md](README.md).

## Befehle
Frontend (`cd frontend`):
- `npm ci` — Abhängigkeiten (richtet auch den husky-Hook ein)
- `npm run dev` — Dev-Server https://localhost:8080 (selbstsigniert)
- `npm run lint` / `npm run lint:check` — ESLint mit/ohne Fix
- `npm run typecheck` — `vue-tsc --noEmit && tsc -p scripts/shots`
- `npm test` — Vitest (`vitest run`, happy-dom), Specs als `*.spec.ts` neben dem Modul
- `npm run build` — Production-Build
- `npm run shots -- <szenario|all> [ordner]` — Screenshots aus `dist/` (Rule `screenshots.md`)

Backend (`cd backend`, uv-Projekt mit `uv.lock`):
- `uv sync` — Umgebung inkl. Dev-Gruppe (pytest, ruff) aus dem Lock
- `uv run uvicorn app.main:app --reload --port 8000` — braucht PostgreSQL (`DB_*`); Migrationen laufen beim Start automatisch
- `uv run pytest` — Smoke-Tests ohne DB und Netz
- `uv run ruff check` / `uv run ruff format` — Linter / Formatierer
- `uv run alembic revision -m "<text>"` — neue Migration
- `uv lock --upgrade-package <paket>` — gezieltes Update, Majors je eigener Commit

Betrieb (Repo-Root, `docker-compose.yml` aus `.example` kopiert):
- `docker compose pull && docker compose up -d` — Deploy: Images `ghcr.io/cehser/my-cookbook-*:main` aus der CI; Rollback mit `IMAGE_TAG=<sha>`
- `COMMIT_HASH=$(git rev-parse --short HEAD) docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build` — lokal aus dem Quellcode bauen
- `./scripts/backup.sh [dir]` — `pg_dump` als `.sql.gz`, behält 30

## Verifikation
- Frontend: `npm run lint:check && npm run typecheck && npm test && npm run build`. Der Pre-Commit-Hook prüft nur lint-staged und `npm run typecheck` (keine Tests).
- Backend: `uv sync --frozen && uv audit --frozen --preview-features audit-command && uv run ruff check && uv run ruff format --check && uv run pytest`. Bei Änderungen an Abhängigkeiten, Dockerfile oder Migrationen zusätzlich Container lokal bauen und starten (`docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`), im Log die erfolgreiche Migration prüfen, `GET /api/health`.
- DB-Tests (Marker `db`, `backend/tests/db/`: Migrationen up/down/up, Rezept-API, `/me`) laufen nur mit `DB_HOST` und `DB_NAME=test…` (sie leeren das Schema!), sonst übersprungen. Lokal: `postgres:16-alpine` starten (nicht das Debian-Image, Collation siehe `.claude/rules/backend-tooling.md`), dann `DB_HOST=localhost DB_NAME=test_cookbook DB_USER=… DB_PASSWORD=… uv run pytest -m db`. Details im Docstring von `tests/db/conftest.py`.
- CI: `.github/workflows/ci.yml` (Push auf `main`, Pull Requests) führt Frontend, Backend und DB-Tests aus; bei PRs baut `images` beide Images ohne Push, bei Push auf `main` baut `publish` nach allen Prüfungen und pusht nach ghcr.io (Tags: kurzer SHA, `main`). Actions per Commit-SHA gepinnt, Login/Build/Push per `docker`-CLI ohne weitere Actions. Schwachstellen: Frontend `npm audit --audit-level=high`, Backend `uv audit --frozen --preview-features audit-command` (jeder Fund scheitert, Ausnahmen siehe `.claude/rules/backend-tooling.md`).

## Konventionen
- Frontend-Regeln: [docs/DEVELOPMENT-GUIDELINES.md](docs/DEVELOPMENT-GUIDELINES.md) (script setup, Pinia, strict TS, Named Exports, per ESLint durchgesetzt).
- API unter `/api/v1/…` (FastAPI `root_path="/api"`, nginx proxied `/api/`). Rollen: `pending` < `readonly` < `editor` < `admin`.
- AI-System-Prompt: `backend/prompts/system_prompt.md`, liegt im Image (kein Volume), Änderung per Deploy.
- Commit-Bereiche: `frontend`, `backend`, `db`, `auth`, `pwa`, `images`, `ai`, `build`, `ci`, `deploy`, `roadmap`.

## Branches
- `main` = Produktionsstand, deployt wird von `main`.
- Arbeit in Worktree-Branches (`claude -w <ID>-<stichwort>`), Merge nach `main` nur auf Anfrage.

## Arbeitsablauf
- Roadmap: [ROADMAP.md](ROADMAP.md)
- Aufträge: `docs/tasks/`
- Pläne und Specs: `docs/plans/`
- Ideen ohne Zuschnitt: [docs/IDEAS.md](docs/IDEAS.md)
- Fließband: max 3 (parallele Umsetzer prüfen den Container per `docker build`/`docker run` in eigenem Netz mit freiem Port statt über den Compose-Stack; DB-Tests und Shots nutzen ebenfalls freie Ports)
