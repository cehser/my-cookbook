# Auftrag U.20: Zeiten als Minuten

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.20 · Basis: `main@2052ab8` · Aufwand: M–L · Modell: Opus · Start: manuell · Exklusiv: nein

## Ziel
Die Zubereitungszeiten (`prep_time`, `cook_time`, `total_time`, `bake_time`) werden als Minuten gespeichert, als ganze Zahl oder `null`. Die Anzeige rechnet ab 60 Minuten in Stunden und Minuten um: „45 Min.“, „1 Std.“, „1 Std. 30 Min.“, „24 Std.“.

Betroffen sind:
- Bestand: wird per Migration umgestellt
- KI-Import, Editor, Rezeptansicht, Karten
- YAML- und ZIP-Austausch: alte Dateien bleiben lesbar
- alte PWA-Stände: ihr Speichern scheitert nicht

Entschieden am 2026-11-23, R-08 im Konzept Editor 7.

## Erst lesen
1. `docs/plans/konzept-editor.md` 7 (R-08 und Anzeigeformat)
2. `docs/plans/ux-audit.md` R-08
3. `docs/plans/export-import.md` (Format 11.1, Import 11.2)
4. Backend:
   - `schemas/recipe.py` (`RecipeData`, `normalize_recipe_data`), `schemas/ai.py` (`AIRecipe`: bisher nur `bake_time` als Text)
   - `prompts/system_prompt.md`
   - `alembic/versions/005_normalize_recipe_data.py` als Vorbild für eine Datenmigration in JSONB
   - `routes/admin.py` (Export)
5. Frontend:
   - `types/recipe.ts`, `components/edit/MoreDetails.vue` (Zeitfelder)
   - `js/formatRecipeTime.ts` (U.4: zeigt heute Freitext), `RecipeInfoLine`, `MetadataOverlay`, `RecipeCard.vue` (Zeit an der Karte)
6. `.claude/rules/backend-db.md`, `backend-tooling.md`, `ai-import.md`

## Auftrag
### Phase 1: Erkundung (ohne Code-Änderung am Modell)
1. **Bestand auswerten** anhand eines Dumps, den ich bereitstelle: lokale Kopie, nie gegen Produktion. Ermitteln, welche Zeitangaben vorkommen, mit Häufigkeit je Muster:
   - „45 Minuten“, „1h 30 Min.“, „1,5 Std.“, „90“
   - Spannen wie „20–30 Min.“
   - Freitext wie „über Nacht“ oder „nach Belieben“
   - leer
2. **Parser entwerfen** (eine Funktion, Backend und, falls nötig, Frontend): Muster → Minuten. Je Muster festhalten, was herauskommt.
3. **Vorschlag für nicht Umrechenbares**, mindestens zwei Optionen mit Folgen. Zum Beispiel:
   - in die Rezept-Notizen übernehmen, als „Zeit: über Nacht“
   - verwerfen
   - Spannen: obere oder untere Grenze

   **→ Checkpoint 1**

### Phase 2: Umsetzung nach meiner Entscheidung
4. **Backend:**
   - Die Zeitfelder in `RecipeData` sind `int | None` (Minuten, ≥ 0).
   - Eingehende Texte von alten Clients und alten YAML- bzw. ZIP-Dateien parst `normalize_recipe_data` in Minuten, statt mit 422 abzulehnen. Nicht Umrechenbares wird nach Checkpoint 1 behandelt.
   - Der Export schreibt Minuten.
5. **Migration 008:** wandelt den Bestand mit demselben Parser um, inklusive `downgrade` (Minuten zurück in Text „N Min.“). DB-Tests decken up, down, up und die Muster aus der Erkundung ab.
6. **KI-Import:**
   - `AIRecipe` bekommt alle vier Zeiten als Minuten (`int | None`).
   - Prompt und Structured-Outputs-Schema werden angepasst.
   - Die Fehlerabbildung bleibt.
7. **Frontend:**
   - Typen umstellen.
   - Der Editor bekommt Zahlfelder in Minuten. Eine Eingabe „1:30“ oder „1,5 h“ darf er umrechnen; das ist eine Komfortfunktion und optional.
   - `formatRecipeTime` übernimmt das Format: < 60 → „N Min.“, ≥ 60 → „H Std.“ bzw. „H Std. M Min.“. Infozeile, Info-Sheet und Karte nutzen es.
   - Alte Caches (IDB, Entwürfe) mit Text werden beim Lesen geparst oder verworfen; nichts darf abstürzen.
8. **Tests:**
   - Parser-Tabelle im Backend und im Frontend
   - Migration
   - PUT eines alten Clients mit Text → 200, gespeichert als Minuten
   - YAML- und ZIP-Import alt
   - KI-Antwort
   - Anzeigeformat
   - Editor
9. **Verifikation:** Container lokal bauen und starten (Migration im Log, Health). Dann die Migration gegen eine Kopie des Prod-Dumps laufen lassen, nicht gegen Produktion, und die Stichprobe der Ergebnisse im Bericht zeigen.

   **→ Checkpoint 2**

10. **Doku:**
    - README (Datenformat, falls dort beschrieben)
    - `export-import.md`
    - Rules `backend-db.md` und `ai-import.md`
    - Konzept Editor 7: Vermerk „umgesetzt mit U.20“

## Ablage
- Parser im Backend neben `normalize_recipe_data` (`schemas/recipe.py`) oder als eigenes Modul unter `app/`
- Migration unter `alembic/versions/008_…`
- Frontend: `js/formatRecipeTime.ts`, Parser in `js/` (bei Bedarf neben `quantity.ts`)

## Nicht in diesem Auftrag
- Filter „unter 30 Minuten“, Gesamtzeit-Berechnung aus Einzelzeiten
- PDF-Export (10.1)
- Änderungen an Produktivdaten. Die Migration läuft dort erst mit dem nächsten Deploy und meiner Freigabe.

## Entscheidungen, die ich treffe
- Umgang mit nicht umrechenbaren Angaben und mit Spannen (Checkpoint 1)
- Freigabe der Migration nach dem Probelauf auf der Dump-Kopie (Checkpoint 2)

## Fallstricke
- **Alte PWA-Stände** senden noch Text in den Zeitfeldern. Ein striktes `int` lieferte 422 und blockierte deren Speichern. Deshalb parst der Server eingehenden Text.
- **Die Migration läuft in Produktion beim Start** (Alembic beim App-Start). Vorher ein Backup nach README. `downgrade` muss funktionieren, sonst gibt es kein Rollback per `IMAGE_TAG`.
- **Structured Outputs:** Das JSON-Schema für OpenAI erlaubt bestimmte Typen und Optionen nicht. Die Rule `ai-import.md` beachten; einen Testaufruf gegen die echte API nur mit meiner Zustimmung.
- **`RecipeCard.vue`** wird parallel in U.14 umgebaut. Hier nur die Zeitanzeige anfassen; beim Merge kann es eng werden.
- **Prod-Daten:** Der Dump enthält echte Rezepte. Keine Inhalte in Berichte oder Commits übernehmen, nur Muster und Häufigkeiten.
- **Windows ARM64:** Für lokale DB-Tests und den Container-Build gelten die Rules `backend-tooling.md` (x86_64-Python, `-p 127.0.0.1::5432`, `DB_HOST=127.0.0.1`).

## Checkpoints
- **1, nach der Erkundung:** Mustertabelle mit Häufigkeiten, Parser-Ergebnisse, Optionen für Nicht-Umrechenbares und Spannen mit Empfehlung. Halt bis zu meiner Entscheidung.
- **2, vor dem Merge:** Probelauf der Migration auf der Dump-Kopie mit Stichprobe (vorher → nachher, ohne Rezeptinhalte), `downgrade` geprüft. Halt bis zu meiner Freigabe.

## Abnahme
- Zeiten als Minuten in Modell, KI-Import, Editor und Anzeige; Format ab 60 Min. wie vorgegeben
- Migration 008 mit `upgrade` und `downgrade`, getestet; Probelauf auf der Dump-Kopie dokumentiert
- Alte Clients, YAML und ZIP bleiben lesbar und speicherbar
- Verifikation gemäß Projekt-CLAUDE.md (Frontend, Backend mit DB-Tests, Container)
