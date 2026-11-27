# Auftrag W.93: Modulweite Single-Flights in Specs entschärfen

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkt W.93 · Basis: `main@ec98def` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Ein Lauf, den ein Test anstößt, kann sich nicht mehr an einen Lauf aus einem früheren Test anhängen. Reihenfolgefehler wie in W.89 sind damit grundsätzlich ausgeschlossen, nicht nur im einen Fall.

## Befund (Bericht W.89, Prüfer)
- `loadAllInFlight`/`loadAllRerun` und `transferInFlight`/`transferRerun` liegen auf Modulebene in `store/recipeStore.ts`. Sie überleben `createPinia()` bzw. `setActivePinia()` in Specs.
- Ein nicht abgewarteter Lauf aus Test A hält den alten Store. Ruft Test B `transferPending()` auf, hängt er sich als Nachlauf daran, und B prüft einen Store, den der Lauf nie anfasst.
- Weitere Tests warten nur per `vi.waitFor` auf den sichtbaren Zustand, nicht auf das Ende des Laufs (`finally` mit `transferInFlight = null`), z. B. `localUpdates.spec.ts` um Z. 433, 547, 1005.
- In Produktion gibt es einen Store je Tab, deshalb ist das dort kein Fehler.

## Erst lesen
- Bericht `docs/tasks/W.89.bericht.md` (Ursache, Instrumentierung)
- Rule `.claude/rules/frontend.md`: „Testreihenfolge“ (W.48, Abschnitt W.89), Übertragung unter Web Lock (`runTransfer`, Nachlauf je Tab)
- Code: `store/recipeStore.ts` (Single-Flights, `transferPending`, `loadAll`), `vitest.config.ts`, `src/test/`

## Auftrag
1. **Bestandsaufnahme:** alle modulweiten Zustände in `src/store/`, `src/js/` und `src/composables/`, die laufende Promises oder Läufe halten: neben den beiden oben z. B. `tail`/`waiting` in `store/imageUploads.ts` und Modulzustand in `toastStack` und `queuedPhotos`. Je Fundstelle: kann sie über Testgrenzen wirken?
2. **Lösung wählen und begründen:**
   - **(a)** Zustand je Store-Instanz statt je Modul. Gleiches Verhalten in Produktion (ein Store je Tab).
   - **(b)** Test-Hilfe: zentral nach jedem Test laufende Läufe abwarten und zurücksetzen (z. B. `setupFiles` mit `afterEach`, Export nur für Tests).
   - **Kombination** möglich. Kriterium: Ein neuer Test bzw. ein neues Single-Flight soll die Falle nicht wieder öffnen können, ohne dass es auffällt.
   - Keine Änderung des Produktionsverhaltens (Nachlauf je Tab, Web Lock, `ran`/`skipped`/`offline`).
3. **Beleg:**
   - Den W.89-Fehler gezielt nachstellen, also den alten Mock-Fehler im 5xx-Test temporär zurücksetzen: Ohne Lösung ist der Tag-Test mit Seed `1795769072441` rot, mit Lösung grün.
   - Danach die ganze Suite mit mindestens 10 wechselnden Seeds grün.
4. **Doku:** Rule `frontend.md`, Abschnitt Testreihenfolge: Regel für neue Single-Flights.

## Nicht in diesem Auftrag
- Fachliche Änderungen an Übertragung, Laden oder Uploads
- Umbau bestehender Specs über das Nötige hinaus

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **`setupFiles` gibt es noch nicht.** Wird es eingeführt, gilt es für alle Specs, auch die ohne Store. Nichts importieren, was Seiteneffekte hat.
- **Fake-Timer:** Ein `afterEach`, das Promises abwartet, darf bei Specs mit `vi.useFakeTimers()` nicht hängen. Reihenfolge der `afterEach` bzw. Zeitlimit beachten.
- **W.91** läuft parallel (`App.vue`, `router/index.ts`, `views/HomeView.vue`, `views/Recipe.vue` und deren Specs). Diese Dateien nicht anfassen.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- Bestandsaufnahme im Bericht, Lösung begründet
- W.89-Fehler nachgestellt: ohne Lösung rot, mit Lösung grün; Suite mit ≥ 10 Seeds grün
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
