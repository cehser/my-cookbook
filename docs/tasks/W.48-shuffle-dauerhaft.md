# Auftrag W.48: Vitest dauerhaft in zufälliger Reihenfolge

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt W.48 · Basis: `main@6b7ee60` · Aufwand: XS–S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
`npm test` und die CI führen die Frontend-Tests immer in zufälliger Reihenfolge aus. Bei einem Fehlschlag steht der Seed im Log, und der Lauf lässt sich damit wiederholen. Reihenfolgeabhängige Tests fallen damit sofort auf, statt erst nach Monaten (Befund aus W.47).

## Erst lesen
1. `docs/tasks/W.47.bericht.md`: Ursachen der Reihenfolgefehler, Empfehlung
2. `.claude/rules/frontend.md`: Absatz zur Testreihenfolge (`vi.resetAllMocks`, Shuffle-Befehl)
3. `frontend/vitest.config.ts`, `.github/workflows/ci.yml` (Job `frontend`)

## Auftrag
1. **Config:** `test.sequence.shuffle: true` in `vitest.config.ts`. Prüfen, wie Vitest den Seed ausgibt (Doku der eingesetzten Version). Falls er im Fehlerfall nicht erscheint, den Seed sichtbar machen: z. B. aus der Umgebungsvariable `VITEST_SEED` übernehmen bzw. zufällig erzeugen und vor dem Lauf ausgeben. Nur dort umsetzen, wo es wirklich fehlt.
2. **Übrige Specs prüfen:** Die Specs mit nur `vi.clearAllMocks` (heute rund 18 Dateien) mit mindestens fünf Seeds laufen lassen. Fehlschläge an der Ursache beheben, wie in W.47 (Zustand im Spec zurücksetzen). Keine Tests abschwächen oder überspringen.
3. **Regel:**
   - Rule `frontend.md`: Shuffle ist an, Seed aus dem Log, wiederholen per `npx vitest run --sequence.seed=<seed>`.
   - Den Hinweis auf `vi.resetAllMocks` präzisieren: Er setzt Mock-Fabriken mit Standard-Implementierung voraus, sonst liefern die Mocks danach `undefined` (Hinweis aus der Prüfung von W.47).
4. **Test** für den Weg „Rolle aus dem Cache beim Start“: `roleKnown` über die Hydration (`showCachedData`), Hinweis 1 aus der Prüfung von W.47.

## Ablage
- `frontend/vitest.config.ts`, betroffene Specs, `.claude/rules/frontend.md`
- `ci.yml` nur, falls der Seed dort gesetzt oder ausgegeben werden muss

## Nicht in diesem Auftrag
- Backend-Tests (pytest) in zufälliger Reihenfolge
- weitere Test-Werkzeuge

## Entscheidungen, die ich treffe
- keine (Shuffle dauerhaft entschieden 2026-11-23)

## Fallstricke
- **Start erst nach dem Merge von U.5 und U.4.** Beide bringen neue Specs mit, die mitgeprüft werden müssen. Falls U.9 oder U.7 vorher gemergt sind, deren Specs ebenso.
- **Flaky statt reihenfolgeabhängig:** Scheitert ein Test mit demselben Seed nicht reproduzierbar, ist er wackelig (Timer, echte Zeit). Das getrennt im Bericht melden, nicht per Shuffle-Ausnahme verdecken.
- **`vmThreads`** bei kleinem Laufwerksbuchstaben (W.43): Shuffle muss dort ebenfalls laufen.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Shuffle in der Config aktiv; Seed bei einem Fehlschlag im Log nachweisbar (Probe mit absichtlich reihenfolgeabhängigem Wegwerf-Test, danach entfernt)
- fünf Seeds plus Normallauf grün, Seeds im Bericht
- Test für `roleKnown` über die Hydration
- Rule nachgezogen
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
