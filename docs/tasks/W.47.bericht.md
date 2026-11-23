# Bericht W.47: Kleinkram nach U.8 und W.46

> Branch `W.47-kleinkram-nach-u8` · Basis `2c154c0` (HEAD-Start `0f16e25`, nur `docs(roadmap)`) · Stand siehe letzter Commit · 2026-11-23 · Dauer: 16:10 – 16:33 (23 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
`readStoredRole` findet die gespeicherte Rolle unabhängig von der Schreibweise des `sub`. Die Frontend-Suite läuft in zufälliger Reihenfolge grün (Seeds 3, 42, 1234, 7). Das Profil zeigt die Rolle erst, wenn sie aus Server oder Cache feststeht, `canEdit` bleibt beim sicheren Vorgabewert. uv steht in CI und Dockerfile auf 0.13.9, die Doku zu `uv audit` ist nachgezogen.

## Commits
- `1b8aa9f` fix(auth): gespeicherte Rolle per sameUser dem sub zuordnen
- `0b1a5ed` test(frontend): useWakeLock-Hosts nach jedem Test aushängen
- `32dfc4d` test(frontend): recipeStore-Spec unabhängig von der Testreihenfolge
- `428d297` fix(frontend): Profil zeigt die Rolle erst, wenn sie feststeht
- `394b5ee` docs(frontend): Prüfung der Testreihenfolge in der Rule festhalten
- `3b2575a` build(backend): uv auf 0.13.9 anheben
- `e1c18d9` docs(build): Doku zu uv audit vervollständigen
- (dieser Bericht)

## Verifikation
- Shuffle-Erhebung vorher (Stand nach W.45/U.11, nach Commit 1): Seed 3 → 15 Fehlschläge (14 `recipeStore.spec.ts`, 1 `useWakeLock.spec.ts`), Seed 42 → 31, Seed 1234 → 26, Seed 7 → grün. Mehrere Tests liefen in den 5-s-Timeout.
- Ursachen:
  - `useWakeLock.spec.ts`: Hosts früherer Tests blieben gemountet und hörten weiter auf `visibilitychange`. Nach „schluckt eine Ablehnung“ (ohne Sperre) forderte so ein Host beim nächsten `visible` mit dem neuen Mock an. Gegenprobe: Der alte Stand scheitert mit Seed 3 und 1234 allein, der neue nicht (7 Seeds).
  - `recipeStore.spec.ts`: `vi.clearAllMocks` setzt nur die Aufrufe zurück, nicht die Implementierungen. Tests erbten Mocks aus anderen Blöcken, vor allem `recipeApi.get` für den Ersteller-Abgleich vor dem `DELETE`, sowie `readPendingCreates`-Fehler. Lösung: ein zentrales `beforeEach` mit `vi.resetAllMocks()` (setzt in Vitest 5 auf die Implementierung der Mock-Fabrik zurück, Quelle `@vitest/spy`), frischer Pinia, leerer Vormerkung und `localStorage.clear()`. Danach scheiterten 4 Tests schon in normaler Reihenfolge. Sie bekommen den Ersteller-Abgleich jetzt selbst gesetzt. Ein Reset des Modul-Zustands (`listSync`, `pendingCreates`) war nicht nötig.
- `npx vitest run --sequence.shuffle --sequence.seed=<3|42|1234|7>` → je 48 Dateien / 499 Tests grün
- `npm run lint:check` → grün; `npm run typecheck` → grün; `npm test` → 48 Dateien, 499 Tests grün, 6,0 s; `npm run build` → grün
- Backend: `uv sync --frozen` (x86_64-Python, Rule) → ok; `uv run ruff check` → grün; `uv run ruff format --check` → 65 Dateien ok; `uv run pytest` → 166 passed, 30 skipped (DB-Tests ohne `DB_HOST`), 2,55 s
- `uv audit --frozen --preview-features audit-command` mit `ghcr.io/astral-sh/uv:0.13.9` auf `backend/` → „Found no known vulnerabilities and no adverse project statuses in 50 packages“, Exit 0
- Container: `docker build backend` (uv im Image: `uv 0.13.9`) und Start mit `postgres:16-alpine` in einem eigenen Docker-Netz, Host-Port frei zugewiesen. Im Log Migrationen `001_initial` bis `007_image_kind` und „Database migrations applied successfully“. `GET /api/health` → 200 `{"status":"ok","database":"connected"}`. Danach Container, Netz und Image entfernt.
- Sichtprüfung: keine (Profiländerung per Spec geprüft)
- Prüfzeit: ~3 min; größter Posten: Frontend-Verifikation 67 s
- Tests: +3 / −0 (`readStoredRole`-Schreibweisen, `roleKnown` im Store, Profil vor dem Laden); Suite vorher 496, nachher 499 Tests; normaler Lauf vorher nicht gemessen, nachher 6,0 s (Shuffle-Läufe vorher bis 75 s wegen Timeouts); langsamste Backend-Tests: `test_process_image_sizes_and_format[size0-JPEG…]` 1,24 s
- Prüfskripte: nur Scratchpad (Schein-Ausnahme für `uv audit` in einer Temp-Kopie)

## Struktur und Doku
- Gewachsene Dateien, neue Module, bewusste Duplikate: keine. `recipeStore.ts` hat ein neues Feld `roleKnown`.
- Berührte Aussagen: nachgetragen in `.claude/rules/frontend.md` (Testreihenfolge), `.claude/rules/backend-tooling.md` (`paths:` mit `ci.yml`, Ausnahme ohne Treffer, Stand 0.13.9) und `CLAUDE.md` (Verifikation Backend mit `uv audit`). Die Aussage in `frontend.md`, vor dem ersten Laden gelte `readonly`, stimmt weiter: Sie betrifft die Rechte.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **`store/recipeStore.ts` geändert** (nicht unter „Ablage“): Das Profil braucht ein Signal, dass die Rolle feststeht. `dataSource` taugt nicht dafür, weil es auch mit gecachten Rezepten ohne Settings auf `cache` steht. Neues Feld `roleKnown`: wahr nach `/me/settings` oder einem Cache-Treffer, falsch bei 4xx (nur Vorgabewert).
- **Container ohne Compose-Stack:** Die Projekt-CLAUDE.md verbietet Umsetzern im Fließband Compose-Stacks. Deshalb `docker build` und `docker run` in einem eigenen Netz mit freien Ports statt `docker compose … up`. Image, Migrationen und Health sind dieselben.
- Platzhalter im Profil: Bis die Rolle feststeht, zeigt es nichts statt eines Textes. Ein „wird geladen“ bliebe offline ohne Cache dauerhaft stehen; diesen Fall meldet schon der `sessionHint` `role-unavailable`.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Empfehlung:** `sequence: { shuffle: true }` dauerhaft in `vitest.config.ts` einschalten (oder in CI einen zweiten Lauf mit Shuffle). Der Seed steht bei Fehlschlägen in der Ausgabe und ist mit `--sequence.seed` reproduzierbar. Aufwand XS, Entscheidung beim Nutzer (laut Auftrag ausgeschlossen).
- Andere Specs nutzen ebenfalls `vi.clearAllMocks` und überstehen die geprüften Seeds nur, weil sie wenig Zustand teilen. Mit dauerhaftem Shuffle würden sie über die Zeit geprüft; kein eigener Punkt nötig.
- `uv.lock`: uv 0.13.9 schreibt Umgebungsmarker kompakter (Changelog #23184). Das nächste `uv lock` ändert die Datei deshalb wohl stärker als nur um das Update. Erwartet, kein Handlungsbedarf.
- Lokales uv ist 0.13.0 (Windows ARM). Ob diese Version den Audit-Befehl aus der CLAUDE.md schon kennt, habe ich nicht geprüft; ich habe mit dem Container-Image 0.13.9 auditiert. Empfehlung an den Nutzer: lokal `uv self update`.

## Status je Roadmap-Punkt
- `W.47` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.47 Kleinkram nach U.8 und W.46 · 2026-11-23 · <sha des Berichts-Commits>`
