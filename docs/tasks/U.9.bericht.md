# Bericht U.9: Verwaltung nach Konzept

> Branch `U.9-verwaltung` · Basis `1ca3aa6` (HEAD-Start `e851670`, dazwischen nur Doku-Commits des Masters) · Stand siehe letzter Commit · 2026-11-23 · Dauer: 17:06 – 17:32 (26 min, davon Warten an Checkpoints 0 min) · Status: fertig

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
- `1f5e40c` Merge branch 'main' into U.9-verwaltung (Nacharbeit 1)
- `50ea425` fix(frontend): Eigene Herabstufung verbindlich übernehmen (Nacharbeit 1)
- `a229a8a` fix(frontend): KI-Import speichert nur geänderte Modelle (Nacharbeit 1)
- `3ca17f7` docs(frontend): Konzept 6.3 zu toten Bildlinks und Teil-Update der Modelle (Nacharbeit 1)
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
- `Administration.vue` 357 Zeilen, davon ~210 CSS: die gemeinsamen Bausteine der Abschnitte (`admin-card`, `admin-row`, `admin-btn` …) als ungescopte Styles unter `#administration`, damit die fünf Komponenten sie nicht je kopieren. `AdminShares.vue` 277 Zeilen (davon ~60 CSS), `AdminUsers.vue` 190, `AdminAi.vue` 192, `AdminMaintenance.vue` 171.
- Neues Modul `components/admin/apiDetail.ts` (aus `AdminSettings.vue` herausgelöst, jetzt von `AdminAi` und `AdminShares` genutzt). Keine Duplikate.
- Umbenannt per `git mv`: `AdminSettings.vue` → `AdminAi.vue`, `AdminRecipes.vue` → `AdminExportImport.vue` (Ablage verlangt Umbau statt neuer Komponenten; die Namen passen zum neuen Inhalt).
- Rule `frontend.md`: neuer Punkt „Verwaltung“ (Anker, Sprung und Nachführen, Styles, Speichermodell, eigene Herabstufung); Rechte-Absatz um entfallene Elemente bereinigt. README: neuer Endpunkt in der API-Tabelle. `docs/plans/export-import.md`: Ort und Dateiname nachgeführt.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- Runde 1 (Start 17:36, Ende 20:26 laut `date`; die reine Arbeitszeit ist deutlich kürzer, ein erstes `npm audit` hing ohne Netzantwort im Hintergrund bis zur Zeitgrenze, der Rest der Lücke ist aus den Ausgaben nicht erklärbar):
  0. `main` hereingeholt (U.4) → `1f5e40c`. Konflikt in `frontend/scripts/shots/scenarios.ts` gelöst, alle Szenarien beider Seiten behalten; `npm run shots -- --list` zeigt 21 Szenarien (3 × U.9, 7 × U.4, übrige unverändert), `tsc -p scripts/shots` und Prettier grün.
  1. Eigene Herabstufung → `50ea425`. Nach bestätigtem `PUT` übernimmt `AdminUsers` die neue Rolle direkt in `store.settings`, IDB-Cache (`writeSettings`) und localStorage für die Guards (neues `storeRole` in `auth/role.ts`). `/me/settings` wird nicht mehr neu geladen, weil es bei Ausfall aus dem Cache wieder `admin` lieferte. Die Verwaltung verlässt die Seite über den bestehenden Watcher auf `store.settings.role`. Dabei behoben: Ein Fehler nach dem PUT setzte die Rolle in der Liste fälschlich zurück und meldete „nicht geändert“. Tests: Übernahme bei scheiterndem `/me/settings` (`loadSettings` wirft, wird nicht aufgerufen), PUT scheitert (Rolle bleibt admin, nichts geschrieben), Cache nicht schreibbar (Rolle trotzdem übernommen), `storeRole` in `role.spec.ts`.
  2. KI-Modelle → `a229a8a`. Geprüft: `PUT /admin/settings` nimmt Teil-Updates (`model_dump(exclude_unset=True)`) und prüft nur gesendete Modelle (`backend/app/routes/admin.py`, `update_site_settings`). Das Frontend sendet jetzt nur geänderte Felder. Test: nur „Foto“ geändert → Payload nur `ai_model_image`.
  3. Konzept 6.3: Bilder mit totem Link bleiben gezählt, der Knopf bleibt dann sichtbar; dazu das Teil-Update der Modelle → `3ca17f7`. Rule `frontend.md` in 1 und 2 nachgeführt.
  - Verifikation wiederholt:
    - Frontend: `lint:check` grün (9,1 s), `typecheck` grün (8,3 s), `npm test` 53 Dateien, 551 Tests grün (4,9 s; enthält die Tests aus U.4), `build` grün (8,5 s), `npm audit --audit-level=high` Exit 0 (zweiter Lauf).
    - Shuffle (Admin-Specs, `Administration`, `role`, `router`) mit Seeds 3, 42 und 1234: je 82/82 grün.
    - Backend: `uv sync --frozen` ok, `uv audit` ohne Funde, `ruff check` und `ruff format --check` grün. `pytest` 171 bestanden, 31 übersprungen (1,28 s). `pytest -m db` gegen `postgres:16-alpine` (`-p 127.0.0.1::5432`, `DB_HOST=127.0.0.1`, danach entfernt) 31 bestanden (7,80 s).
  - Tests Runde 1: +4 (`AdminUsers.spec` 10 → 12, `AdminAi.spec` 5 → 6, `role.spec` +1)

## Abweichungen vom Auftrag
- **„Freischalten als …“ und Rolle als natives Select** statt Menü oder Rollen-Detail (Skizze 3.2): Auf dem iPhone öffnet das die Systemauswahl. `AppMenu` hat nur einen Symbolknopf, ein Textknopf hätte die gemeinsame Komponente geändert. Rollen-Select mit `aria-label` je Nutzer (axe `select-name`).
- **Sprungleiste** über den Abschnitten (Chips zu den Ankern): nicht ausdrücklich beauftragt, ersetzt die Übersicht aus 3.2 auf der einen Seite. Dazu hält die Seite das Sprungziel bis zur ersten Eingabe (höchstens 3 s), weil die Abschnitte nach dem Sprung laden.
- **„Speichern und prüfen“** sendet nur die geänderten Modelle (seit Nacharbeit 1; `PUT` prüft nur gesendete bei OpenAI). Ohne Änderung läuft nur `POST /admin/ai/test`. Ohne Schlüssel ist der Knopf gesperrt, mit Hinweis auf `OPENAI_API_KEY`.
- **Endpunkt** `GET /v1/admin/external-images` → `{"count": n}`. Filter gemeinsam mit `migrate-images` und dort verschärft: nur `imageurl` mit `http…` (vorher zählten auch Nicht-http-Werte als Kandidat und wurden in der Schleife still übersprungen). `total_candidates` der Migration kann dadurch kleiner ausfallen; was migriert wird, ändert sich nicht.
- **„Bild-URLs migrieren“** heißt „Bilder übernehmen“ (E6, Wortlaut aus dem Zuschnitt).
- **YAML-Import** setzt das Dateifeld jetzt auch nach einem Fehler zurück, so lässt sich dieselbe Datei erneut wählen.
- **Eigenes Konto herabstufen:** Nach dem Speichern übernimmt `AdminUsers` die neue Rolle verbindlich (seit Nacharbeit 1, siehe dort). `Administration.vue` wechselt auf `/settings`, sobald `store.settings.role` nicht mehr `admin` ist, und blendet bis dahin alle Abschnitte aus.

## Nachgetragen in Specs/Plänen
- `docs/plans/konzept-profil-verwaltung.md` 6.3: „Umgesetzt mit U.9“ mit Abweichungen; 6.4 neuer Dateiname
- `docs/plans/export-import.md`: Ort in der Verwaltung, Dateiname, „Speichern“ entfallen

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Merge-Hinweis:** `main` mit U.4 ist hereingeholt (`1f5e40c`). U.5 und U.7 hängen ebenfalls Szenarien an `scenarios.ts` an; beim Merge beide Blöcke behalten.
- **E6, zweiter Teil (aus „Nicht in diesem Auftrag“):** Hinweis „Bild nur verlinkt“ mit „Bild übernehmen“ für Bearbeiter im Editor oder ⋮-Menü. Braucht einen Endpunkt je Rezept (`POST /v1/recipes/{id}/images/from-url` o. ä., `require_editor`, gleicher Download wie `_auto_download_imageurl`) und eine Kennzeichnung im Frontend. Aufwand S, nach U.4/U.5.
- **Primärgrün dunkel:** `--color-text-on-primary` (Weiß) auf `--color-primary` dunkel (#8fa85c) liegt unter 4,5:1. In der Verwaltung lokal übersteuert; app-weit gehört das zu X-01 (Token für Schrift auf Primär je Modus). XS.
- **„Bild-URLs migrieren“ ganz entfernen** (E6, Betriebsfrage): Die Anzahl zeigt jetzt, ob noch etwas zu tun ist. Steht sie im Produktivbestand auf 0 und bleibt dort (neue Importe laden selbst herunter, scheitern aber gelegentlich), können Knopf und Endpunkt bleiben, wie sie sind. Keine Aktion nötig, nur Beobachtung.

## Status je Roadmap-Punkt
- `U.9` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.9 Verwaltung nach Konzept · 2026-11-23 · a154b0a`
