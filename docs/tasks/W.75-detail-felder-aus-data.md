# Auftrag W.75: `detailToRecipe` lässt Altfelder aus `data` nicht durch

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt W.75 · Basis: `main@19faf32` · Aufwand: XS · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Felder, die die API neben `data` liefert, gewinnen immer gegen gleichnamige Altfelder in `data`.

Heute verteilt `detailToRecipe` (`frontend/src/js/recipeMapping.ts`) `...data` **nach** `lastUpdated: detail.updated_at`, `recipe_uuid`, `recipe_name` und `tags`:
- Steht im Bestand ein altes `lastUpdated` in `data`, überschreibt es das echte `updated_at`. Die Sortierung „zuletzt geändert“ ist für solche Rezepte dann falsch, bis sie gespeichert werden.
- Dasselbe Risiko besteht für `recipe_uuid`, `recipe_name` und `tags`, falls sie im Altbestand in `data` stehen.
- Seit W.56 speichert das Backend solche Felder nicht mehr. Der Bestand bereinigt sich aber erst beim nächsten Speichern.

`first_image_id`, `created_by` und `revision` sind schon ausgenommen.

## Auftrag
1. In `detailToRecipe` zusätzlich `lastUpdated`, `recipe_uuid`, `recipe_name` und `tags` aus `data` herausnehmen, nach dem Muster der vorhandenen Destrukturierung, oder die Felder der API nach `...data` setzen. Ergebnis: Werte der API gewinnen.
2. `listItemToRecipe` prüfen; sie nimmt nur benannte Felder, also voraussichtlich nichts zu tun. Kurz bestätigen.
3. Spec in `recipeMapping.spec.ts`: Ein Detail mit `data.lastUpdated`, `data.recipe_name`, `data.recipe_uuid` und `data.tags` ergibt die Werte der API. Gegenprobe mit der alten Reihenfolge muss rot sein.
4. Rule `frontend.md` (Absatz „Speichern“ oder „Detail-Cache“) um einen Halbsatz ergänzen.

## Nicht in diesem Auftrag
- Backend, Datenbereinigung des Bestands

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- Den Detail-Cache nicht vergessen. `readRecipeDetail` liefert gespeicherte Rezepte, die schon über `detailToRecipe` liefen. Alte Cache-Einträge können das falsche `lastUpdated` noch tragen, bis der Prefetch sie neu holt (Revision). Das reicht; keine Migration des Caches.
- **12.5** läuft parallel im Store. Hier nur `js/recipeMapping.ts` und dessen Spec ändern.

## Checkpoints
- keine

## Abnahme
- Werte der API gewinnen gegen Altfelder in `data`; Spec mit Gegenprobe
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
