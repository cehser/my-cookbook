# Bericht W.74: Konflikte beim bedingten Speichern protokollieren

> Branch `W.74-konflikte-loggen` · Basis `ee28c11` (HEAD-Basis `9a1ccc3`, nur `docs(roadmap)`) · Stand `a88c2ae` · 2026-11-24 · Dauer: 22:06 – 22:10 (4 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Jedes 409 des bedingten `PUT /v1/recipes/{id}` schreibt eine Zeile `revision_conflict`, jede idempotente Wiederholung eine Zeile `revision_replay`, beide auf `info` im Logger `app.routes.recipes`. Beispiel:
`revision_conflict recipe=<uuid> base=<uuid> revision=<uuid> server=<uuid> last_writer=anderer_nutzer age_s=42 user=1a2b3c4d`
Keine Inhalte, kein Name, keine E-Mail, kein voller `sub`. Zählen: `docker compose logs backend | grep -c revision_conflict`.

## Commits
- `64a851c` feat(backend): Konflikte und Wiederholungen des bedingten PUT loggen
- `a88c2ae` docs(backend): Logzeilen zur Konfliktmessung in Rule backend-db

## Verifikation
- `uv sync --frozen` → ok (lokal mit `--python cpython-3.14-windows-x86_64-none`, ARM-Falle laut Rule)
- `uv audit --frozen --preview-features audit-command` → keine Funde
- `uv run ruff check` / `ruff format --check` → sauber
- `uv run pytest` → 404 passed, 100 skipped in 5,2 s
- `uv run pytest -m db` (postgres:16-alpine, freier Port, `DB_NAME=test_cookbook`) → 100 passed in 34,6 s
- Container-Build entfällt: keine Änderung an Abhängigkeiten, Dockerfile oder Migrationen
- Sichtprüfung: keine
- Prüfzeit: ~1 min; größter Posten: DB-Tests
- Tests: +3 / −0 (`test_conflict_logged_without_content` ×2 parametrisiert, `test_replay_logged_and_unconditional_put_not`); DB-Suite vorher nicht gemessen, nachher 34,6 s; langsamste: `test_every_writer_renews_revision` 1,56 s
- Prüfskripte: nur Scratchpad (keine)

## Struktur und Doku
- Gewachsene Dateien: `routes/recipes.py` (+27 Zeilen, Hilfsfunktion `_log_revision`), `tests/db/test_revision.py` (+~65); keine neuen Module, keine Duplikate
- Rule `backend-db.md` (Abschnitt Revision): nachgetragen (Logzeilen, Zweck O5, Datenschutz, Zählbefehl)

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **Schreibweise „eigenes Gerät“/„anderer Nutzer“** als `last_writer=eigenes_geraet|anderer_nutzer`, damit die Zeile per Leerzeichen in `key=value` zerlegbar bleibt. Zusätzlich `unbekannt` für Altbestand ohne `updated_by`.
- **Zusätzliches Feld** `revision=` (die vom Client gesendete neue Revision), hilft beim Zuordnen von Wiederholung und Konflikt eines Geräts.
- **Zählbefehl nur in der Rule**, nicht im README: Das README hat keinen Abschnitt „Betrieb“, der Auftrag lässt „bzw. in der Rule“ zu.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- Docker-Logs reichen nur so weit zurück wie der Log-Treiber sie hält (Rotation, Neuanlage des Containers bei Deploy). Für eine Messung über Wochen ggf. Log-Rotation in der Compose-Datei prüfen oder vor jedem Deploy zählen. Kein eigener Punkt vorgeschlagen, erst bei Bedarf.

## Status je Roadmap-Punkt
- `W.74` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.74 Konflikte beim bedingten Speichern protokollieren · 2026-11-24 · a88c2ae`
