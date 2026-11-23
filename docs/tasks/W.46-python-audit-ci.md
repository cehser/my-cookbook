# Auftrag W.46: Python-Abhängigkeiten in der CI auf Schwachstellen prüfen

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt W.46 · Basis: `main@e9d0f11` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Die CI prüft die Python-Abhängigkeiten aus `backend/uv.lock` auf bekannte Schwachstellen, so wie `npm audit --audit-level=high` es für das Frontend tut. Ein Fund lässt den Job scheitern. Der Image-Build hängt wie bisher an allen Prüfungen.

## Erst lesen
1. `.github/workflows/ci.yml`: Job `backend` (uv 0.13.8 über `setup-uv`), `npm audit` im Job `frontend`, Bedingungen von `publish`
2. `.claude/rules/backend-tooling.md`, `docs/plans/abhaengigkeiten.md`
3. CLAUDE.md, Abschnitte „Verifikation“ (CI) und Holds

## Auftrag
1. **Werkzeug wählen** und im Bericht begründen. Version und Lizenz dabei per Doku bzw. PyPI belegen. Die Zusage für eine neue Abhängigkeit liegt vor.
   - **Bevorzugt:** `uv audit`. Laut Astral-Blog vom 2026-06 prüft es `uv.lock` gegen OSV, braucht kein zusätzliches Paket und war damals Preview. Prüfen, ob uv 0.13.8 es enthält, ob es noch Preview ist und mit welchem Flag es läuft, sowie den Exit-Code bei Fund.
   - **Fallback:** `pip-audit` (PyPA, Apache-2.0) per `uvx pip-audit==<version>` gegen den Export aus `uv export --frozen`, ohne Eintrag in `pyproject.toml`.
2. **CI:** einen Schritt im Job `backend` nach `uv sync --frozen`. Bei Preview das Flag ausdrücklich setzen, damit eine Warnung den Lauf nicht ändert. Wenn möglich auf eine Schwelle wie `high` begrenzen. Geht das nicht, alle Funde, aber mit einem dokumentierten Weg für begründete Ausnahmen (Ignorieren je ID mit Kommentar).
3. **Lokal prüfen:** Der Aufruf läuft lokal gegen das aktuelle Lock. Ergebnis im Bericht. Gibt es Funde, nicht selbst anheben, sondern melden.
4. **Doku:**
   - CLAUDE.md „Verifikation“: der neue Prüfschritt, ein Satz
   - Rule `backend-tooling.md`: Aufruf, Preview-Status, Umgang mit Ausnahmen
   - `DEVELOPMENT-GUIDELINES.md` 10.3 nur, falls dort Backend erwähnt ist

## Ablage
- `.github/workflows/ci.yml` (ein Schritt), Doku wie oben

## Nicht in diesem Auftrag
- Abhängigkeiten anheben (auch nicht bei Fund)
- Dependabot, Renovate, Zeitpläne für Audits
- `npm audit` ändern
- Malware-Prüfung (`UV_MALWARE_CHECK`)

## Entscheidungen, die ich treffe
- keine. Das Werkzeug wählst du nach den Kriterien oben. Hat `uv audit` in 0.13.8 keine Schwellenwahl und bricht bei jedem Fund, ist das akzeptabel, wenn Ausnahmen je ID möglich sind.

## Fallstricke
- **Withdrawn Advisories:** `npm audit` scheiterte am 2026-11-18 an einem zurückgezogenen Advisory (GHSA-fc5q-39xc-vjpf), ein Re-run half. Prüfen, ob das gewählte Werkzeug zurückgezogene Einträge ignoriert, und den Umgang in der Rule festhalten.
- **Netz:** Das Audit fragt OSV bzw. PyPI ab. Bei Netzfehlern soll der Job mit klarer Meldung scheitern, nicht still bestehen.
- **Windows ARM64 lokal:** `uv sync --frozen` braucht dort `--python cpython-3.14-windows-x86_64-none` (Rule `backend-tooling.md`). Für `uv audit` ist kein Sync nötig, falls es nur das Lock liest.
- **Actions per SHA gepinnt,** keine neue Action einführen. Der Schritt ist ein `run:`.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- CI-Schritt vorhanden; Werkzeug, Version und Lizenz belegt; lokaler Lauf mit Ergebnis im Bericht
- Gegenprobe: Ein Fund lässt den Schritt scheitern, belegt lokal, z. B. gegen ein temporär verändertes Lock mit bekannt verwundbarer Version, das danach verworfen wird
- Doku nachgezogen
- Verifikation gemäß Projekt-CLAUDE.md (Backend); die CI-Datei ist mit `actionlint` geprüft, falls lokal verfügbar, sonst per Durchsicht
