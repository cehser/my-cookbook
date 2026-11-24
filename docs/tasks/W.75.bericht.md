# Bericht W.75: `detailToRecipe` lässt Altfelder aus `data` nicht durch

> Branch `W.75-detail-felder` · Basis `19faf32` (HEAD-Start `0f94042`, nur `docs(roadmap)`) · Stand `aaedf51` · 2026-11-24 · Dauer: 22:25 – 22:30 (5 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
`detailToRecipe` nimmt `lastUpdated`, `recipe_uuid`, `recipe_name` und `tags` (neben `first_image_id`, `created_by`, `listOnly`, `revision`) aus `data` heraus; die Werte der API gewinnen. Ein altes `data.lastUpdated` verfälscht die Sortierung „zuletzt geändert“ nicht mehr. `listItemToRecipe` nimmt nur benannte Felder der Listenzeile, dort war nichts zu tun.

## Commits
- `d637d73` fix(frontend): API-Felder gewinnen gegen Altfelder in data
- `aaedf51` docs(frontend): Rule zu Altfeldern in data bei detailToRecipe

## Verifikation
- `npm run lint:check` → grün
- `npm run typecheck` → grün
- `npm test` → 92 Dateien, 1332 Tests grün, 15,7 s (Seed 1795555731653)
- `npm run build` → grün
- Gegenprobe: neue Spec mit alter Fassung von `recipeMapping.ts` → 1 rot („Felder der API gewinnen …“), mit Fix grün
- Sichtprüfung: keine
- Prüfzeit: ~1 min; größter Posten: Tests/Build
- Tests: +1 neu, 1 umgeschrieben (siehe Abweichungen); Suite vorher nicht gemessen, nachher 15,7 s; langsamste nicht erhoben
- Prüfskripte: nur Scratchpad (keine)

## Struktur und Doku
- Gewachsene Dateien, neue Module, bewusste Duplikate: keine
- Berührte Aussagen in CLAUDE.md, Rules: nachgetragen in `.claude/rules/frontend.md` (Absatz „Speichern“, Detail-Cache mit Revision)

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Bestehende Spec „data überschreibt die Standardwerte, auch tags“ sicherte genau das alte Verhalten für `tags`; umgeschrieben auf `sections` (Standardliste wird weiter von `data` überschrieben), `tags` deckt jetzt die neue Spec ab.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- keine (alte Detail-Cache-Einträge korrigiert der Prefetch bei neuer Revision, laut Auftrag ausreichend)

## Status je Roadmap-Punkt
- `W.75` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.75 detailToRecipe: API-Felder gewinnen gegen Altfelder in data · 2026-11-24 · aaedf51`
