# Auftrag W.47: Kleinkram nach U.8 und W.46

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt W.47 · Basis: `main@2c154c0` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Die Restpunkte aus den Prüfungen von U.8 und W.46 sind erledigt:
- Die gespeicherte Rolle greift unabhängig von der Schreibweise des `sub`.
- Die Frontend-Tests laufen auch in zufälliger Reihenfolge grün.
- Wartende Nutzer sehen beim Start nicht kurz „Lesen“.
- uv steht in CI und Dockerfile auf der aktuellen Version.
- Die Doku zu `uv audit` ist vollständig.

## Erst lesen
1. `docs/tasks/U.8.bericht.md` und `docs/tasks/W.46.bericht.md`, Abschnitte „Offen und Folgepunkte“
2. `auth/role.ts` (`readStoredRole`, `readStoredProfile`, `sameUser` aus `auth/userId.ts`)
3. `store/recipeStore.ts` (`default_settings`), `views/ProfileView.vue` (Rollenanzeige)
4. `.claude/rules/backend-tooling.md`, CLAUDE.md „Verifikation“

## Auftrag
1. **Rollen-Cache:** `readStoredRole` vergleicht per `sameUser` statt `===`, wie das Profil aus U.8. Test mit abweichender Schreibweise des `sub`.
2. **Tests in zufälliger Reihenfolge:**
   - `npx vitest run --sequence.shuffle` mit mehreren Seeds zeigt am 2026-11-23 Fehlschläge: 14 in `store/recipeStore.spec.ts`, 1 in `composables/useWakeLock.spec.ts`. Seeds wie 3 und 42 nutzen, den Stand nach W.45/U.11 neu erheben.
   - Ursache je Datei beheben, also geteilten Zustand zurücksetzen (Store, Mocks, IDB, Module-Zustand). Den Ablauf nicht per `sequence.shuffle: false` festschreiben.
   - Danach mindestens drei Seeds grün und der normale Lauf grün. Den Befehl zur Prüfung in die Rule `frontend.md` (ein Satz).
3. **`pending` sieht kurz „Lesen“:** Bis `/me/settings` bzw. der Cache geladen ist, steht im Store der Vorgabewert `readonly`, und das Profil zeigt „Lesen“.
   - Das Profil zeigt die Rolle erst, wenn sie aus Server oder Cache feststeht, bis dahin nichts bzw. einen neutralen Platzhalter.
   - Der sichere Vorgabewert für Rechte (`canEdit` false) bleibt.
   - Test.
4. **uv anheben:** CI (`setup-uv` `version:`) und `backend/Dockerfile` (`COPY --from=ghcr.io/astral-sh/uv:…`) auf die aktuelle Version (am 2026-11-23 laut PyPI 0.13.9; beim Einbau prüfen). Changelog auf Änderungen an `uv audit` und Lock-Format prüfen. Container lokal bauen und starten wie in CLAUDE.md „Verifikation“, Migration im Log, `GET /api/health`.
5. **Doku `uv audit`:**
   - Rule `backend-tooling.md`: `paths:` um `.github/workflows/ci.yml` ergänzen. Dazu ein Satz, dass eine Ausnahme ohne Treffer nur warnt, deshalb bei Updates prüfen.
   - CLAUDE.md „Verifikation“, Zeile Backend: `uv audit --frozen --preview-features audit-command` ergänzen.

## Ablage
- `auth/role.ts`, `views/ProfileView.vue`, betroffene Specs
- `.github/workflows/ci.yml` (nur die uv-Version), `backend/Dockerfile`
- `.claude/rules/frontend.md`, `.claude/rules/backend-tooling.md`, `CLAUDE.md`

## Nicht in diesem Auftrag
- `sequence.shuffle` dauerhaft in Config oder CI einschalten (eigene Entscheidung, im Bericht empfehlen)
- weitere Abhängigkeits-Updates
- Glossar app-weit (U.10), Verwaltung (U.9)

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **Pre-commit-Hook** läuft seit W.45 `npm run typecheck` bei jedem Commit (~11 s), auch bei reinen Doku-Commits.
- **Windows ARM64:** `uv sync --frozen` lokal mit `--python cpython-3.14-windows-x86_64-none` (Rule `backend-tooling.md`); der Container baut nativ.
- **DB-Tests lokal:** `-p 127.0.0.1::5432` und `DB_HOST=127.0.0.1` (Rule `backend-tooling.md`).
- **Reihenfolge-Fehler** können an Modul-Zustand hängen (z. B. `effectScope`, Singletons in Composables, `vi.mock` ohne Reset). Reset gehört in die Spec bzw. eine exportierte Reset-Funktion, nicht in Produktionspfade.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- `readStoredRole` mit `sameUser`, Test grün
- `vitest run --sequence.shuffle` mit drei Seeds (Seeds im Bericht) und normaler Lauf grün
- Profil zeigt vor dem Laden keine falsche Rolle, Test grün
- uv-Version in CI und Dockerfile angehoben, Container gebaut, Health grün, `uv audit` grün
- Doku nachgezogen
- Verifikation gemäß Projekt-CLAUDE.md (Frontend, Backend inkl. Container)
