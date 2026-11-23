# Bericht U.9: Verwaltung nach Konzept

> Branch `U.9-verwaltung` · Basis `1ca3aa6` (HEAD-Start `e851670`, dazwischen nur Doku-Commits des Masters) · Stand siehe letzter Commit · 2026-11-23 · Dauer: 17:06 – 17:33 (27 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Die Verwaltung ist eine Seite mit Kopfzeile (Zurück zum Profil), Sprungleiste und fünf Abschnitten mit Anker: Nutzer, Freigaben, Export und Import, KI-Import, Wartung. Profilzeile und Zähler führen zu `#nutzer`. Wartende stehen oben mit „Freischalten als …“, die Mitglieder als Liste mit deutschen Rollen. Die Rolle wird sofort gespeichert; bei Herabstufung und beim eigenen Konto kommt vorher eine Rückfrage. Freigaben erscheinen als Karten mit „Link kopieren“/„Widerrufen“, inaktive eingeklappt, dazu die Max. Laufzeit (sofort, 1–365). Der KI-Import hat „Speichern und prüfen“ mit Ergebnis je Modell. Die Wartung fragt vor jeder Aktion nach, zeigt das Ergebnis und die Anzahl verlinkter Bilder (neuer lesender Endpunkt); bei 0 fehlt der Knopf. Rezeptliste, „Neues Rezept“, „Beispielrezept“, IndexedDB-„Speichern“/Strg+S und der YAML-Export je Rezept sind entfernt.

## Commits
- `9ad8dd6` feat(backend): Anzahl verlinkter Bilder für die Wartung
- `eb8039d` feat(frontend): Verwaltung als gegliederte Seite nach Konzept
- `290fc12` feat(frontend): Profilzeile springt zu Verwaltung › Nutzer
- `ff59875` fix(frontend): Sprungziel der Verwaltung hält beim Nachladen
- `bb860d1` test(frontend): Screenshot-Szenarien für die Verwaltung
- `bc4647d` docs(frontend): Screenshots Verwaltung nach U.9
- `33ec35b` docs(frontend): Konzept 6.3 umgesetzt, Rule und Export-Plan zur Verwaltung
- (dieser Bericht)

## Verifikation
- `npm run lint:check` → grün (13,0 s)
- `npm run typecheck` → grün (12,8 s)
- `npm test` → 50 Dateien, 517 Tests grün (Vitest 10,5 s)
- `npm run build` → grün (6,2 s)
- `npm audit --audit-level=high` → Exit 0 (nur bekannte moderate Funde: `glob` über `js-beautify`/`@vue/test-utils`, nicht neu)
- Shuffle der berührten Specs (`src/components/admin`, `Administration.spec.ts`, `src/router`) mit Seeds 3, 42, 1234 → je 44/44 grün
- `uv sync --frozen` (x86_64-CPython) → ok; `uv audit --frozen --preview-features audit-command` → keine Funde; `uv run ruff check` → grün; `uv run ruff format --check` → 66 Dateien formatiert
- `uv run pytest` → 171 passed, 31 skipped (DB) in 3,03 s
- `uv run pytest -m db` gegen `postgres:16-alpine` (Port frei vergeben, danach entfernt) → 31 passed in 10,27 s
- Container-Build: nicht nötig (keine Abhängigkeit, kein Dockerfile, keine Migration)
- Sichtprüfung: `npm run shots`, iPhone hell und dunkel, Bilder in `docs/plans/u9-verwaltung/`:
  - `iphone-{hell,dunkel}-verwaltung-nutzer.png`: Kopfzeile, ein Wartender (Warnfarbe aus Tokens, dunkel lesbar) mit „Freischalten als …“, Mitglieder mit „Verwalten/Bearbeiten/Lesen“, eigenes Konto mit „(du)“
  - `iphone-{hell,dunkel}-verwaltung-freigaben.png`: Max. Laufzeit 30 Tage, Karte Apfelkuchen mit zwei Knöpfen (44 px), „Abgelaufen oder widerrufen (2)“ eingeklappt
  - `iphone-{hell,dunkel}-verwaltung-ki.png`: nach „Speichern und prüfen“ beide Modelle „verfügbar“, darunter Wartung „3 Rezepte zeigen ein Bild nur per Link“ mit Knopf
  - Erster Durchlauf zeigte zwei Fehler, beide behoben (`ff59875`): Der Sprung zu `#freigaben` landete zu hoch, weil „Nutzer“ erst danach lud; der Primärknopf hatte dunkel weiße Schrift auf hellem Grün
- Prüfzeit: ~3 min; größter Posten: Lint und Typecheck
- Tests: Frontend +39 / −21 (499 → 517). Ersetzt: `AdminSettings.spec` (6) → `AdminAi.spec` (5), `AdminRecipes.spec` (9) → `AdminExportImport.spec` (5); `AdminUsers.spec` 4 → 10, `Administration.spec` 2 → 7; neu `AdminShares.spec` (6), `AdminMaintenance.spec` (5), `router/index.spec` +1 (Guard der Verwaltung nur `admin`). Backend +5 ohne DB (Routen-Inventar, 401 und 403 je Stufe für `/admin/external-images`), DB +1 (`test_admin_images.py`). Suite vorher nicht gemessen, nachher 10,5 s (Frontend) / 3,0 s und 10,3 s (Backend, DB); langsamste: `test_process_image_sizes_and_format[size0…]` 0,61 s, DB `test_count_external_images` 0,86 s
- Prüfskripte: wiederholbar als Shots-Szenarien `verwaltung-nutzer`, `verwaltung-freigaben`, `verwaltung-ki` in `frontend/scripts/shots/scenarios.ts`

## Struktur und Doku
- `Administration.vue` 357 Zeilen, davon ~210 CSS: die gemeinsamen Bausteine der Abschnitte (`admin-card`, `admin-row`, `admin-btn` …) als ungescopte Styles unter `#administration`, damit die fünf Komponenten sie nicht je kopieren. `AdminShares.vue` 277 Zeilen (davon ~60 CSS), `AdminUsers.vue` 190, `AdminAi.vue` ~190, `AdminMaintenance.vue` ~180.
- Neues Modul `components/admin/apiDetail.ts` (aus `AdminSettings.vue` herausgelöst, jetzt von `AdminAi` und `AdminShares` genutzt). Keine Duplikate.
- Umbenannt per `git mv`: `AdminSettings.vue` → `AdminAi.vue`, `AdminRecipes.vue` → `AdminExportImport.vue` (Ablage verlangt Umbau statt neuer Komponenten; die Namen passen zum neuen Inhalt).
- Rule `frontend.md`: neuer Punkt „Verwaltung“ (Anker, Sprung und Nachführen, Styles, Speichermodell, eigene Herabstufung); Rechte-Absatz um entfallene Elemente bereinigt. README: neuer Endpunkt in der API-Tabelle. `docs/plans/export-import.md`: Ort und Dateiname nachgeführt.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **„Freischalten als …“ und Rolle als natives Select** statt Menü oder Rollen-Detail (Skizze 3.2): Auf dem iPhone öffnet das die Systemauswahl. `AppMenu` hat nur einen Symbolknopf, ein Textknopf hätte die gemeinsame Komponente geändert. Rollen-Select mit `aria-label` je Nutzer (axe `select-name`).
- **Sprungleiste** über den Abschnitten (Chips zu den Ankern): nicht ausdrücklich beauftragt, ersetzt die Übersicht aus 3.2 auf der einen Seite. Dazu hält die Seite das Sprungziel bis zur ersten Eingabe (höchstens 3 s), weil die Abschnitte nach dem Sprung laden.
- **„Speichern und prüfen“** speichert nur, wenn sich ein Modell geändert hat (`PUT` prüft ohnehin bei OpenAI); sonst nur `POST /admin/ai/test`. Ohne Schlüssel ist der Knopf gesperrt, mit Hinweis auf `OPENAI_API_KEY`.
- **Endpunkt** `GET /v1/admin/external-images` → `{"count": n}`. Filter gemeinsam mit `migrate-images` und dort verschärft: nur `imageurl` mit `http…` (vorher zählten auch Nicht-http-Werte als Kandidat und wurden in der Schleife still übersprungen). `total_candidates` der Migration kann dadurch kleiner ausfallen; was migriert wird, ändert sich nicht.
- **„Bild-URLs migrieren“** heißt „Bilder übernehmen“ (E6, Wortlaut aus dem Zuschnitt).
- **YAML-Import** setzt das Dateifeld jetzt auch nach einem Fehler zurück, so lässt sich dieselbe Datei erneut wählen.
- **Eigenes Konto herabstufen:** Nach dem Speichern lädt `AdminUsers` `store.loadSettings(true)` und `fetchRole()` (Store für die Oberfläche, localStorage für die Guards); `Administration.vue` wechselt auf `/settings`, sobald `store.settings.role` nicht mehr `admin` ist, und blendet bis dahin alle Abschnitte aus.

## Nachgetragen in Specs/Plänen
- `docs/plans/konzept-profil-verwaltung.md` 6.3: „Umgesetzt mit U.9“ mit Abweichungen; 6.4 neuer Dateiname
- `docs/plans/export-import.md`: Ort in der Verwaltung, Dateiname, „Speichern“ entfallen

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Merge-Hinweis:** `frontend/scripts/shots/scenarios.ts` kollidiert mit `main` (U.4 hat ebenfalls Szenarien ans Ende des Arrays gehängt; geprüft per `git merge-tree`). Auflösung: beide Blöcke behalten. `.claude/rules/frontend.md` mergt automatisch. U.5 und U.7 ändern dieselben zwei Dateien, also gleiche Lage.
- **E6, zweiter Teil (aus „Nicht in diesem Auftrag“):** Hinweis „Bild nur verlinkt“ mit „Bild übernehmen“ für Bearbeiter im Editor oder ⋮-Menü. Braucht einen Endpunkt je Rezept (`POST /v1/recipes/{id}/images/from-url` o. ä., `require_editor`, gleicher Download wie `_auto_download_imageurl`) und eine Kennzeichnung im Frontend. Aufwand S, nach U.4/U.5.
- **Primärgrün dunkel:** `--color-text-on-primary` (Weiß) auf `--color-primary` dunkel (#8fa85c) liegt unter 4,5:1. In der Verwaltung lokal übersteuert; app-weit gehört das zu X-01 (Token für Schrift auf Primär je Modus). XS.
- **„Bild-URLs migrieren“ ganz entfernen** (E6, Betriebsfrage): Die Anzahl zeigt jetzt, ob noch etwas zu tun ist. Steht sie im Produktivbestand auf 0 und bleibt dort (neue Importe laden selbst herunter, scheitern aber gelegentlich), können Knopf und Endpunkt bleiben, wie sie sind. Keine Aktion nötig, nur Beobachtung.

## Status je Roadmap-Punkt
- `U.9` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.9 Verwaltung nach Konzept · 2026-11-23 · <sha Bericht>`
