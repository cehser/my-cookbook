# Auftrag W.60: Testhelfer zusammenführen (Lock-Fakes, DB-Testhelfer)

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkte W.60, W.57 · Basis: `main@06d5adf` · Aufwand: S · Modell: Sonnet · Start: auto · Exklusiv: nein

## Ziel
Doppelte Testhelfer gibt es nur noch einmal. Die Tests selbst bleiben unverändert, nur die Helfer werden zusammengelegt.

## Erst lesen
1. Frontend:
   - `frontend/src/store/transferLock.fake.ts`: `ifAvailable`, `holdElsewhere`, `requests`
   - `frontend/src/auth/session.spec.ts` Z. ~90–170: eigener `installLocks` mit `names`, `queued()`, Abbruch per `signal`, Aufruf ohne Optionen
   - Die Specs, die `transferLock.fake.ts` nutzen (`grep -rn transferLock.fake frontend/src`)
2. Backend:
   - `_waiting_on_locks` in `backend/tests/db/test_admin_images.py`, `test_admin_users.py` und `test_revision.py`
   - `_png` in `test_admin_images.py` und `test_revision.py`
   - `backend/tests/db/conftest.py`
3. Rule `.claude/rules/backend-tooling.md` (DB-Tests)

## Auftrag
### W.60 Lock-Fake
1. **Ein gemeinsamer Fake** für beide Nutzer: Er kann alles, was beide Fakes heute können.
   - Aufruf mit oder ohne Optionen
   - `ifAvailable`
   - `signal` (abgebrochene Anfrage verlässt die Warteschlange, Promise wird mit `AbortError` abgelehnt wie im heutigen Session-Fake)
   - `holdElsewhere`
   - Abfragen: Namen bzw. Anfragen, `held`, `queued`
2. **Ablage:** Der Fake liegt an einem neutralen Ort, weil `auth` und `store` ihn nutzen, z. B. `frontend/src/test/fakeLocks.ts`. Er darf nicht in den Produktions-Build gelangen. Ein Weg, das zu prüfen: Der Dateiname taucht im Build nicht auf.
3. **Umstellen:** `session.spec.ts` und alle Nutzer von `transferLock.fake.ts` nutzen den gemeinsamen Fake. Der alte Fake entfällt.

### W.57 DB-Testhelfer
4. **Gemeinsame Helfer:** `_waiting_on_locks` und `_png` liegen einmal in `backend/tests/db/`, z. B. in `helpers.py` oder als Fixture in `conftest.py`. Die drei bzw. zwei Testmodule importieren sie.
5. **Unterschiede vorher prüfen:** Weichen die Kopien voneinander ab (Abfrage, Bildgröße), gewinnt die Fassung, die alle Aufrufer abdeckt. Die Abweichung im Bericht nennen.

### Gemeinsam
6. **Keine Assertion ändern.** Angepasst werden nur Importe und Aufrufe der Helfer.
7. **Gegenprobe je Seite:**
   - Frontend: Einen Abbruch-Test in `session.spec.ts` mit kaputtem `signal`-Zweig im Fake laufen lassen; er muss rot werden. Ebenso einen `ifAvailable`-Test im Store mit kaputtem Zweig.
   - Backend: Ein Gleichzeitigkeitstest muss mit kaputtem `_waiting_on_locks` hängen oder scheitern; Zeitlimit beachten.
   - Danach alles zurücksetzen.

## Nicht in diesem Auftrag
- Weitere Testaufräumarbeiten (`recipeStore.spec.ts` aufteilen u. Ä.)
- Produktivcode

## Entscheidungen, die ich treffe
- keine. Ablageorte legt der Umsetzer fest, im Rahmen der Vorschläge oben.

## Fallstricke
- **W.62 läuft parallel** und verschiebt Store-Module. Den Fake nicht in `store/` belassen und keine Store-Dateien außer Spec-Importen anfassen. Bei einem Konflikt meldet sich der Master.
- **`Object.defineProperty(navigator, "locks")`:** Abbau in `afterEach` wie heute. Sonst sickert der Fake in andere Specs, gerade bei zufälliger Testreihenfolge (W.48).
- **DB-Tests** laufen nur mit `DB_HOST` und `DB_NAME=test…` und leeren das Schema. Lokal `postgres:16-alpine` auf freiem Port, wie in der Projekt-CLAUDE.md.
- **Ruff:** Ein Modul mit gemeinsamen Helfern braucht keine `test_`-Vorsilbe. Ein Import aus `conftest.py` ist unüblich; besser ein eigenes Modul oder eine Fixture.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Je ein Lock-Fake und je ein `_waiting_on_locks`/`_png`; die alten Kopien sind weg
- Alle Assertions unverändert, alle Specs und DB-Tests grün, Gegenproben belegt
- Verifikation gemäß Projekt-CLAUDE.md: Frontend und Backend inklusive DB-Tests
