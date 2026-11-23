# Bericht U.18: Löschen mit Rückgängig statt Rückfrage

> Branch `U.18-loeschen-mit-rueckgaengig` · Basis `3399084` · Stand `9da20f1` · 2026-11-23 · Dauer: 22:11 – 22:28 (17 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Ein Rezept löscht man jetzt mit einem Tipp, ohne Rückfrage. Es verschwindet sofort aus der Liste, und ein Toast zeigt „Rezept gelöscht.“ mit „Rückgängig“ (5 s). Erst nach Ablauf geht das `DELETE` an den Server, mit der bisherigen Logik von `deleteRecipe`: Vormerkung, Ersteller-Abgleich, 404 als Erfolg. Die Löschung ist je Nutzer mit Frist in IndexedDB vorgemerkt. Wird die App in der Frist geschlossen oder ist sie offline, sendet das nächste Laden mit Netz die Löschung. Bis dahin bleibt das Rezept ausgeblendet. Lehnt der Server mit 4xx außer 404 ab, erscheint das Rezept an seiner Stelle wieder, und ein Toast nennt den Grund.

## Commits
- `2ad5a75` feat(frontend): Rezept löschen mit Rückgängig statt Rückfrage
- `eadeef0` test(frontend): Löschen mit Rückgängig in Store und Meldung prüfen
- `9da20f1` docs(frontend): Löschen mit Rückgängig in Rule und Audit festhalten

## Verifikation
- `npm run lint:check` → sauber
- `npm run typecheck` → sauber
- `npm test` → 69 Dateien, 854 Tests grün (Seed 1795469119534), 9,0 s
- `npm run build` → erfolgreich (Precache 60 Einträge)
- Gegenprobe: Ohne den `held`-Filter in der Übertragung und ohne `withoutHeld` im Listenabruf scheitern 5 der 15 neuen Store-Tests.
- Bestehende Store-Specs (`recipeStore.spec.ts`, darunter `deleteRecipe`, Vormerkung, W.38, W.41) sind unverändert grün.
- Sichtprüfung: keine (kein Shot-Szenario für Toasts; Ablauf über Specs abgedeckt)
- Prüfzeit: ~1 min (lint 17 s, typecheck 15 s, test 11 s, build 15 s); größter Posten: lint
- Tests: +17 / −1. Neu: `store/pendingDeletes.spec.ts` (15), `components/layout/TransferNotice.spec.ts` (1), Recipe.spec ein Fall mehr. Entfallen ist der Rückfrage-Abbruch in der Karte, ersetzt durch „ohne Rückfrage“. Suite vorher nicht gemessen, nachher 9,0 s. Langsamste: `useToast.spec.ts > zeigt die Meldung an und blendet sie nach 5 s aus` 0,86 s (unverändert, nicht aus diesem Auftrag)
- Prüfskripte: nur Scratchpad

## Struktur und Doku
- Neues Modul `store/pendingDeletes.ts` (157 Zeilen): IDB-Vormerkung je Nutzer mit Frist, Merker des Tabs. Die IDB greift es direkt über idb-keyval an, nicht über `offlineCache`. Grund: Die Store-Spec mockt `offlineCache` mit fester Exportliste und hätte sonst geändert werden müssen; der Schlüssel gehört allein diesem Modul.
- Bewusstes Duplikat: `locked` (4 Zeilen) wie in `pendingCreates.ts`. Es ist eine eigene Kette für einen anderen Schlüssel, damit sich die beiden Vormerkungen nicht gegenseitig aufhalten.
- Gewachsen: `store/recipeStore.ts` von 763 auf 945 Zeilen. Dazu kamen Timer, `scheduleDelete`, `undoDelete`, `commitDelete`, `flushDueDeletes`, `restoreRow` und `withoutHeld`. Siehe Folgepunkt.
- `pendingCreates.ts`: nur `TransferHandlers.held`, das die Übertragung nicht anlegt (+6 Zeilen), sonst unverändert.
- `deleteConfirmOptions` entfernt (keine Aufrufer mehr). `deleteFailedMessage` nimmt optional den Namen.
- Rule `.claude/rules/frontend.md`: neuer Absatz „Löschen mit Rückgängig“, der Absatz „Löschen“ ist auf den eigentlichen Löschvorgang zugeschnitten, der Hinweis bei den Rückfragen ist angepasst. Audit X-08 ist als umgesetzt vermerkt.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **`useUndoToast` nicht genutzt:** Es gibt ihn nur auf dem nicht gemergten Branch `U.19-editor-abschnitte`, nicht auf der Basis. Außerdem ist er an ein ersetzbares Editor-Rezept (`Ref<Recipe>`) gebunden. `useRecipeDelete` nutzt deshalb `useToast` mit `action` direkt. Der Bezug ist die ID: Der Toast schließt nicht vorzeitig, und ein Rückgängig nach Ablauf bewirkt nichts (`undoDelete` → `false`). Es gibt keine Abhängigkeit von U.19 und keinen Merge-Konflikt.
- **Vorgemerkte Rezepte (`pendingCreates`):** Die `deleted`-Markierung wird nicht sofort gesetzt und beim Rückgängig aufgehoben, sondern erst nach Ablauf über das unveränderte `deleteRecipe`. Das Ergebnis ist dasselbe. Grund: Eine sofort gesetzte Markierung hätte die Übertragung noch in der Frist senden lassen („Erst vorgemerkte Löschungen“), und abgelehnte Einträge entfallen beim Markieren sofort, Rückgängig wäre also unmöglich. In der Frist überspringt die Übertragung das Rezept (`held`).
- **Rezeptansicht:** Sie navigiert zuerst zur Übersicht und plant erst dann die Löschung. Andersherum meldete die Ansicht kurz „Rezept nicht gefunden“ und strich das Rezept aus „Zuletzt“. Bricht die Navigation ab, wird nichts gelöscht.
- **Ohne IndexedDB bzw. ohne `sub`:** Die Löschung gilt nur im Tab (Timer, Wiederholung nach Ausfall über `retryDeletes`). Schließt man die App in der Frist, geht sie verloren, und das Rezept bleibt auf dem Server. Bisher wäre das Löschen offline ohnehin gescheitert.
- **Rückgängig mit IDB-Fehler:** Lässt sich der IDB-Eintrag nicht entfernen, scheitert das Rückgängig, und es wird sofort gelöscht. Ein stehengebliebener Eintrag hätte sonst beim nächsten Start trotz Rückgängig gelöscht.

## Nachgetragen in Specs/Plänen
- `docs/plans/ux-audit.md`: X-08 „Umgesetzt“

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Ablauf der verzögerten Löschung aus `recipeStore.ts` herauslösen** (Timer, `commitDelete`, `flushDueDeletes`, `hiddenRows`), etwa als `store/scheduledDeletes.ts` mit dünnen Store-Aktionen. Der Store ist um 182 Zeilen auf 945 gewachsen. Ich habe es hier nicht getan, weil die Aktionen `this.deleteRecipe`, `this.recipes` und `saveRecipes` brauchen und ein Umbau des Store-Zuschnitts außerhalb des Auftrags lag. · S · Sonnet
- **Fokus nach Löschen aus dem Kartenmenü:** Die Karte samt ⋮ verschwindet, der Fokus fällt auf `body`. Besser wäre der Fokus auf die nächste Karte bzw. den Rückgängig-Knopf. · XS–S
- **Mehrere Tabs:** Erreicht ein Tab nach Ablauf das Laden, während der auslösende Tab noch sendet, gehen zwei `DELETE` raus. Das zweite endet als 404 und damit als Erfolg; das ist harmlos und so belassen.

## Status je Roadmap-Punkt
- `U.18` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.18 Löschen mit Rückgängig statt Rückfrage (Toast 5 s, DELETE nach Ablauf auch nach Neustart und offline, Vormerkung store/pendingDeletes.ts) · 2026-11-23 · 9da20f1`
