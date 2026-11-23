# Auftrag U.16: Bildschirm anlassen in geteilten Rezepten

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.16 · Basis: `main@6b7ee60` · Aufwand: XS · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Wer ein geteiltes Rezept über einen Link öffnet (`/shared/<token>`, ohne Anmeldung), dessen Bildschirm bleibt an, solange die Seite sichtbar ist. Es gibt dort keinen Schalter, der Bildschirm bleibt immer an (C1, entschieden 2026-11-23). Die Rezeptansicht für angemeldete Nutzer bleibt unverändert, mit ihrem Schalter im ⋮-Menü.

## Erst lesen
1. `docs/tasks/U.3.bericht.md`: Wake Lock, Folgepunkt U.16
2. `composables/useWakeLock.ts` (bekommt `enabled` als Ref), `views/SharedRecipe.vue`, `views/Recipe.vue` (Nutzung mit `uiStore.recipe.keepAwake`)

## Auftrag
1. `SharedRecipe.vue` ruft `useWakeLock` mit einem dauerhaft wahren Wert auf, sobald ein Rezept geladen ist. Bei Fehler oder Ladezustand ist der Wert falsch.
2. Ohne Unterstützung der API passiert nichts, ohne Hinweis. In der Rezeptansicht zeigt das Menü einen Hinweis; geteilte Rezepte haben kein Menü.
3. **Tests:**
   - Rezept geladen: Die Sperre wird angefordert.
   - Fehler oder unbekannter Token: Es wird keine Sperre angefordert.
   - Beim Verlassen der Seite: Die Sperre wird freigegeben.
   - Den bestehenden Spec von `useWakeLock` als Muster nehmen.
4. Rule `frontend.md`: den Satz zum Wake Lock um „geteilte Rezepte: immer an“ ergänzen.

## Ablage
- `views/SharedRecipe.vue`, Spec daneben

## Nicht in diesem Auftrag
- einen Schalter für geteilte Rezepte
- Änderungen an `useWakeLock` selbst, außer ein Test zeigt einen Fehler

## Entscheidungen, die ich treffe
- keine (C1: immer an)

## Fallstricke
- **Start erst nach dem Merge von U.4.** U.4 ändert die Anzeigekomponenten, die `SharedRecipe.vue` mitbenutzt.
- **Testreihenfolge:** Wake-Lock-Hosts nach jedem Test aushängen (Muster aus W.47, `useWakeLock.spec.ts`).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Im geteilten Rezept bleibt der Bildschirm an, ohne Schalter; Tests grün
- Rule ergänzt
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
