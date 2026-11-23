# Bericht U.20: Zeiten als Minuten

> Branch `U.20-zeiten-als-minuten` · Basis `2052ab8` (Worktree ab `f995781`) · Stand siehe Commits · 2026-11-23 · Dauer: 21:07 – 21:27 und Nacharbeit 21:33 – 21:45 (32 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
`prep_time`, `cook_time`, `bake_time`, `total_time` sind ganze Minuten oder `null`, in Schema, Migration 008, KI-Import, Editor (Minutenfelder mit Parser; Unlesbares rot, Speichern gesperrt) und Anzeige („45 Min.“, „1 Std.“, „1 Std. 30 Min.“, „24 Std.“; Infozeile, Info-Sheet, Karte). Text von alten PWA-Ständen, YAML- und ZIP-Dateien rechnet der Server um, statt 422 zu liefern. Nicht Umrechenbares wird geleert und als „Backzeit: <Text>“ an die Notizen gehängt. Das Frontend rechnet Text aus alten Caches, Entwürfen und YAML-Dateien beim Lesen nach denselben Regeln um.

## Commits
- `38b6f7d` feat(backend): Zeiten als Minuten im Rezeptschema
- `62883ae` feat(db): Migration 008 rechnet Zeiten im Bestand in Minuten um
- `5c9534d` feat(ai): KI-Import liefert alle vier Zeiten als Minuten
- `060b17e` feat(frontend): Zeiten als Minuten lesen und anzeigen
- `c0c6010` feat(frontend): Editor mit Zahlfeldern für Zeiten in Minuten
- `5e2e65e` docs: Zeiten als Minuten in Rules, Exportformat und Konzept vermerkt
- `0fbf0c3` fix(db): Migration 008 im Offline-Modus ohne Datenzugriff
- `bec4374` docs: Bericht U.20
- Nacharbeit 1:
  - `c290d58` Merge branch 'main' into U.20-zeiten-als-minuten
  - `afe0f5d` fix(backend): Zeittext nie verlieren, kaufmännisch runden
  - `b6e491c` fix(db): Migration 008 mit eingefrorener Parser-Kopie statt App-Import
  - `662241a` fix(frontend): Zeittext bei Notizen anderer Form nicht verlieren
  - `cc11745` fix(frontend): Zeitfelder rot markieren und Speichern sperren

## Verifikation
- Frontend: `npm run lint:check && npm run typecheck && npm test && npm run build` → grün; 62 Dateien, 741 Tests, 17,9 s (Seed 1795465317038)
- Backend: `uv sync --frozen` (x86_64-Python) · `uv audit …` → keine Funde · `ruff check`/`format --check` → grün · `uv run pytest` mit Test-DB (`postgres:16-alpine`, `-p 127.0.0.1::5432`) → 251 passed in 22,8 s (davon 34 mit Marker `db`)
  - Der erste Lauf fand einen Fehler: `test_alembic_offline_accepts_special_password` (`alembic --sql`), weil 008 im Offline-Modus Daten lesen wollte. Behoben mit `0fbf0c3`.
- Container: Backend-Image gebaut, eigenes Netz `u20-net`, DB per Alembic auf 007, darin die sechs Bestandsrezepte (fünf Werte, `45 Min.` doppelt) eingefügt, dann den Container gestartet. Im Log: `Running upgrade 007_image_kind -> 008_times_as_minutes`, `Application startup complete`. `GET /api/health` → `{"status":"ok","database":"connected"}`. Danach in der DB: 45, 45, 15, 10, 15 sowie `null` mit Notiz „Alt\nBackzeit: 130°–150° ca. 25 Min Umluft“. Das Frontend-Image habe ich nicht gebaut: Dockerfile und Abhängigkeiten sind unverändert, `npm run build` ist grün.
- Sichtprüfung: keine (Shots-Szenario `rezept` auf Minuten umgestellt, aber nicht gerendert)
- Prüfzeit: ~3 min; größter Posten: Frontend-Verifikation (94 s)
- Tests: Frontend +55 (gezählt aus den Specs: `recipeTime.spec` 42, `formatRecipeTime.spec` +8, `MoreDetails.spec` 2, je 1 in `offlineCache`, `useDraft`, `recipeMapping`; 2 in `RecipeDisplay.spec` angepasst). Backend +49 (`test_recipe_time.py` 46, Migration 1, API 2; `test_ai` erweitert). Laufzeit der Suite vorher nicht gemessen. Langsamste: `test_upgrade_downgrade_upgrade` 1,66 s, `test_008_times_as_minutes_up_down_up` 1,53 s
- **Nach Nacharbeit 1** (nach dem Merge von `main` mit U.6):
  - Frontend grün: 64 Dateien, 807 Tests, 8,4 s (Seed 1795466481340).
  - Backend grün: 265 passed in 15,5 s, davon 34 mit Marker `db`; Test-DB per `-p 127.0.0.1::5432` und `DB_HOST=127.0.0.1`. Langsamster Test: `test_008_times_as_minutes_up_down_up` 1,15 s.
  - Container-Lauf mit neu gebautem Image wiederholt, Ergebnis wie oben: 008 im Log, Health ok, 45/45/15/10/15/`null` mit Notiz.
  - Neue Tests: Frontend +11 (`recipeTime.spec` +6, `MoreDetails.spec` +4, `Edit.spec` +1), Backend +14 (Rundung 4, Notizen 2, `test_alembic_versions.py` 8). Die übrigen neuen Frontend-Tests stammen aus U.6.
- Prüfskripte: nur Scratchpad (Container-Prüfung als Befehlsfolge, nicht abgelegt)

## Struktur und Doku
- Neue Module: `backend/app/recipe_time.py` (Parser, `normalize_times`) und `frontend/src/js/recipeTime.ts` (Spiegel). Das ist eine **bewusste Doppelung** zwischen Python und TS, ohne gemeinsamen Code möglich. Die Testtabellen beider Seiten sind gleich und tragen einen Querverweis.
- Migration 008 enthält seit Nacharbeit 1 eine **eingefrorene Kopie** des Parsers (Stand U.20), die zweite bewusste Doppelung. Grund: Migrationen importieren keinen App-Code (Rule `backend-db.md`, geprüft in `tests/test_alembic_versions.py`).
- `js/invalidQuantity.ts` (aus U.6) findet jetzt auch Felder mit `data-invalid-message`. Der Name passt dadurch nur noch ungefähr; Umbenennen wäre ein XS-Folgepunkt.
- Berührte Aussagen: nachgetragen in `.claude/rules/backend-db.md`, `ai-import.md`, `frontend.md` (die alte Aussage „Freitext wie gespeichert, U.20 ersetzt sie“ ist ersetzt), `docs/plans/export-import.md`, `docs/plans/konzept-editor.md` 7. README beschreibt kein Datenformat, dort nichts geändert.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- Runde 1, vorab: `main` (mit U.6) in den Branch gemergt, ohne Konflikte, um das Muster „Speichern sperren bei unlesbarem Feld“ zu nutzen → `c290d58`
- Runde 1.1: Migration 008 importierte App-Code. Jetzt mit eingefrorener Kopie; ein Test prüft alle Migrationen auf `app`-Importe; Rule ergänzt → `b6e491c`
- Runde 1.2: Waren die Notizen kein Text, ging der Zeittext verloren.
  - Jetzt bekommt eine Liste einen Eintrag; bei anderen Typen bleibt das Zeitfeld unverändert.
  - Gilt für Schema, Migration und Frontend, mit Tests für Liste und Objekt, auch in der Migration → `afe0f5d`, `b6e491c`, `662241a`
- Runde 1.3: Rundung einheitlich kaufmännisch (0,5 auf; Python `math.floor(x + 0.5)`, Frontend `Math.round`), Test mit 2,5 auf beiden Seiten → `afe0f5d`, `662241a`
- Runde 1.4: Zeitfelder im Editor sind jetzt Textfelder mit Parser, wie die Mengenfelder.
  - Unlesbares und Negatives wird rot mit dem Hinweis „Minuten als Zahl, z. B. 90 oder 1:30“ und nicht übernommen.
  - `Edit.vue` sperrt das Speichern (`findInvalidQuantity`), klappt „Weitere Angaben“ auf und setzt den Fokus aufs Feld.
  - Damit ist auch die vorher offene Eingabe „1:30“ / „1,5 h“ umgesetzt → `cc11745`
- Runde 1.5: Hinweis zu alten PWA-Ständen unter „Deploy“ ergänzt

## Abweichungen vom Auftrag
- **Basis:** Zwischen `2052ab8` und HEAD liegen außer `docs(roadmap)` auch die Merges von W.48 und W.49 (Shuffle, Shot-Szenarien je Thema). Der Worktree startete auf `main@f995781`. Fachlich berührt das U.20 nicht, deshalb ohne Halt weitergearbeitet.
- **`initRecipe`** (YAML-Import, KI-Ergebnis) übernahm bisher nur `bake_time` und verwarf `prep_time`, `cook_time`, `total_time` und `notes`. Jetzt übernimmt es alle vier Zeiten und `notes`. Ohne `notes` ginge die Notiz zu Nicht-Umrechenbarem verloren.
- **KI-Import:** `AIRecipe` hat kein `notes`. Spannen und unklare Zeiten liefert das Modell laut Prompt als `null`; die Angabe steht dann nur noch im Schritttext, falls dort. Das ist eine Annahme nach der Promptregel „nichts erfinden“. Die Alternative wäre der obere bzw. untere Wert der Spanne.
- **Schema für Structured Outputs:** Gebaut ist es als `anyOf integer/null`, ohne `minimum`. Unbestätigt: Ob OpenAI strict das annimmt, ist nicht gegen die echte API geprüft (nur mit Zustimmung, siehe Fallstricke). Die OpenAI-Doku führt `integer` als unterstützten Typ; nicht per Websuche gegengeprüft.

## Nachgetragen in Specs/Plänen
- `docs/plans/export-import.md`: Zeiten im Format 1 (Minuten, alte Exporte mit Text); 11.2 muss `data` über `RecipeData` validieren
- `docs/plans/konzept-editor.md` 7: „umgesetzt mit U.20“

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Testaufruf KI-Import gegen die echte API** mit dem neuen Schema (Text und Foto), vor oder direkt nach dem Deploy · XS · braucht deine Zustimmung
- **Deploy:** Migration 008 läuft beim Start. Vorher Backup nach README (`./scripts/backup.sh`). Rollback per `IMAGE_TAG` erst nach `alembic downgrade 007_image_kind`, ausgeführt im noch laufenden neuen Container (nur dieser kennt 008). Sonst hängt das alte Image auf einer DB mit unbekannter Revision, und die alte Fassung von `RecipeData` (`str | None`) lehnt Zahlen mit 422 ab.
- **Alte PWA-Stände bis zum SW-Update:**
  - Das alte `formatRecipeTime` ruft `.trim()` auf und wirft bei einer Zeit als Zahl. Info-Sheet und Infozeile der Rezeptansicht stürzen dann ab; abgeleitet aus dem Quelltext vor U.20, nicht im Browser nachgestellt.
  - Speichern geht, der Server nimmt Zahl und Text an.
  - Es endet mit dem SW-Update: bei der nächsten erfolgreichen Navigation oder bei Rückkehr nach mindestens 10 min Hintergrund.
- **Merge-Nähe:** U.14 ändert ebenfalls `RecipeCard.vue` (dort nur das Icon in der Zeitzeile), `SharedRecipe.vue`, `RecipeDisplay.spec.ts`, `scripts/shots/scenarios/rezept.ts` und `frontend.md`. Konflikte erwarte ich nur in Textnähe. U.6 ist schon eingemergt.
- `initRecipe` verwirft weiter `difficulty` und `servings` aus YAML-Dateien; `loadYamlCookbook` verwirft das Ergebnis von `initRecipe` · XS
- Die Beispieldateien `src/assets/samples/*.yaml` enthalten Text-Zeiten und werden nirgends importiert. Prüfen, ob sie entfallen können · XS

## Status je Roadmap-Punkt
- `U.20` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.20 Zeiten als Minuten mit Migration 008, Anzeige ab 60 Min. „1 Std. 30 Min.“ (R-08) · 2026-11-23 · <sha>`
