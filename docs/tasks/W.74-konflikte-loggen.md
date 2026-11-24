# Auftrag W.74: Konflikte beim bedingten Speichern protokollieren

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt W.74 · Basis: `main@ee28c11` · Aufwand: XS · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Wir wollen nach 12.6 messen, wie oft echte Konflikte vorkommen. 12.7, der Abgleich je Block, ist verworfen (O5 geändert 2026-11-24), solange Konflikte selten sind. Jedes 409 des bedingten PUT landet deshalb als auswertbare Logzeile im Backend-Log.

## Erst lesen
- `backend/app/routes/recipes.py`: `update_recipe`, Zweige Wiederholung und 409
- Rule `.claude/rules/backend-db.md`: Revision
- Plan 12, 6 (O5, geändert)

## Auftrag
1. **Logzeile:** Bei jedem 409 `conflict` eine Zeile auf `info` mit festem Präfix, damit `grep` sie findet, z. B. `revision_conflict`. Inhalt:
   - Rezept-ID
   - `base_revision`, Server-Revision (`current.revision`)
   - ob der letzte Schreiber (`updated_by`) derselbe Nutzer ist wie der anfragende („eigenes Gerät“ bzw. „anderer Nutzer“)
   - Zeitabstand zwischen `updated_at` des Servers und jetzt in Sekunden
   - Keine Rezeptinhalte, keine E-Mail, keinen Namen. Den Nutzer nur verkürzt bzw. gehasht (`sub[:8]`), auch beim Vergleich „derselbe“ nur das Ergebnis.
2. **Wiederholung:** Auch die idempotente Wiederholung (200 bei gleicher `revision`) bekommt eine eigene Zeile auf `info`, z. B. `revision_replay`. So lassen sich verlorene Antworten zählen.
3. **Auswertung:** Im README unter „Betrieb“ bzw. in der Rule einen Einzeiler, wie man zählt, etwa `docker compose logs backend | grep -c revision_conflict`. Nur so viel, kein Dashboard.
4. **Rule** `backend-db.md` ergänzen: Logzeilen, Zweck (O5-Messung) und Datenschutz (kein Inhalt).

## Tests
- `caplog` in einem DB-Test:
  - 409 erzeugt genau eine `revision_conflict`-Zeile mit den Feldern.
  - Bei gleichem Nutzer steht „eigenes Gerät“, bei anderem „anderer Nutzer“.
  - Die Wiederholung erzeugt `revision_replay`.
  - Ein PUT ohne Basis erzeugt keine Zeile.
  - Der volle `sub` steht nicht in der Zeile.

## Nicht in diesem Auftrag
- Metriken-Endpunkt, Dashboard, Persistenz in der DB
- Frontend

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **Nach `rollback()`:** Im 409-Zweig wird zurückgerollt. Die Werte für die Logzeile vorher in Variablen übernehmen (W.72).
- **W.56** läuft parallel im Backend (`schemas/recipe.py`, `admin_images.py`). Hier nur `routes/recipes.py` und Tests ändern; Konflikte sind unwahrscheinlich, sonst meldet sich der Master.
- **DB-Tests** nur mit `DB_NAME=test…` auf freiem Port.

## Checkpoints
- keine

## Abnahme
- 409 und Wiederholung erzeugen je eine auswertbare Zeile ohne Inhalte und ohne vollen `sub`
- Tests oben grün
- Verifikation gemäß Projekt-CLAUDE.md (Backend inklusive DB-Tests)
