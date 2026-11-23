# Bericht U.18: Löschen mit Rückgängig statt Rückfrage

> Branch `U.18-loeschen-mit-rueckgaengig` · Basis `3399084` · Stand `0b1575a` · 2026-11-23 · Dauer: 22:11 – 22:28 und Nacharbeit 1 22:34 – 22:46 (29 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Ein Rezept löscht man jetzt mit einem Tipp, ohne Rückfrage. Es verschwindet sofort aus der Liste, und ein Toast zeigt „Rezept gelöscht.“ mit „Rückgängig“ (5 s). Erst nach Ablauf geht das `DELETE` an den Server, mit der bisherigen Logik von `deleteRecipe`: Vormerkung, Ersteller-Abgleich, 404 als Erfolg. Die Löschung ist je Nutzer mit Frist in IndexedDB vorgemerkt. Wird die App in der Frist geschlossen oder ist sie offline, sendet das nächste Laden mit Netz die Löschung. Bis dahin bleibt das Rezept ausgeblendet. Lehnt der Server mit 4xx außer 404 ab, erscheint das Rezept an seiner Stelle wieder, und ein Toast nennt den Grund.

## Commits
- `2ad5a75` feat(frontend): Rezept löschen mit Rückgängig statt Rückfrage
- `eadeef0` test(frontend): Löschen mit Rückgängig in Store und Meldung prüfen
- `9da20f1` docs(frontend): Löschen mit Rückgängig in Rule und Audit festhalten
- `362373e` docs: Bericht U.18
- `a17151d` Merge branch 'main' into U.18-loeschen-mit-rueckgaengig (Nacharbeit 1)
- `c60406d` refactor(frontend): Ablauf der verzögerten Löschung nach store/scheduledDeletes.ts
- `2d8f8be` fix(frontend): Lösch-Toast endet mit der Frist und meldet gescheitertes Rückgängig
- `0b1575a` docs(frontend): Rule Löschen mit Rückgängig auf Frist und Modul nachziehen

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
- `store/recipeStore.ts`: von 763 auf 829 Zeilen (nur dünne Aktionen und Ausblenden in den Ladepfaden). Der Ablauf liegt seit Nacharbeit 1 in `store/scheduledDeletes.ts` (209 Zeilen).
- `pendingCreates.ts`: nur `TransferHandlers.held`, das die Übertragung nicht anlegt (+6 Zeilen), sonst unverändert.
- `deleteConfirmOptions` entfernt (keine Aufrufer mehr). `deleteFailedMessage` nimmt optional den Namen.
- Rule `.claude/rules/frontend.md`: neuer Absatz „Löschen mit Rückgängig“, der Absatz „Löschen“ ist auf den eigentlichen Löschvorgang zugeschnitten, der Hinweis bei den Rückfragen ist angepasst. Audit X-08 ist als umgesetzt vermerkt.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- **Runde 1, Punkt 0:** main hereingeholt (U.19, U.21). Den Konflikt in `.claude/rules/frontend.md` habe ich gelöst; die Abschnitte aus U.19 und beide Lösch-Absätze bleiben stehen. → `a17151d`
- **Runde 1, Punkt 1 (Blocker, Rückgängig scheitert still nach Fristablauf):**
  - Vormerkung, Timer und Toast hängen jetzt an einem `dueAt`.
  - Der Toast läuft genau bis `dueAt` (`useToast` mit den neuen Optionen `durationMs` und `noHoverPause`) und hält unter der Maus nicht mehr an.
  - `undoDelete` liefert `too-late`, sobald `Date.now() >= dueAt` ist, auch wenn der Timer gedrosselt noch aussteht.
  - `useRecipeDelete` meldet in diesem Fall „Zu spät – Rezept ist gelöscht.“.
  - Specs: Hover in `useToast.spec`, Rückgängig nach Fristablauf in der Store-Spec, Meldung in `Recipe.spec`.
  - Gegenproben: Ohne `noHoverPause` wird der Hover-Test rot, ohne die `dueAt`-Prüfung werden die Fristablauf- und die Zwei-Tab-Spec rot.
  - → `c60406d`, `2d8f8be`
- **Runde 1, Punkt 2 (IDB-Fehler beim Rückgängig):** `undoDelete` liefert `failed` und löscht wie bisher sofort. `useRecipeDelete` meldet jetzt „Rückgängig nicht möglich (Speicher auf diesem Gerät): Rezept wird gelöscht.“. Specs gibt es aus Sicht der Oberfläche (`Recipe.spec`) und im Store. → `c60406d`, `2d8f8be`
- **Runde 1, Punkt 3 (mehrere Tabs):** Die `dueAt`-Prüfung deckt das ab. In der Spec läuft Tab B als eigene Modulinstanz (`vi.resetModules`) und sendet nach Ablauf; das Rückgängig in Tab A liefert danach `too-late`, und das Rezept bleibt weg. → `c60406d`
- **Runde 1, Punkt 4 (Herauslösen):** Die Zustandsmaschine liegt jetzt in `store/scheduledDeletes.ts` (209 Zeilen). Der Store reicht Liste und Rückrufe als `DeleteHost` herein und hat nur noch dünne Aktionen. Der Timer ruft die Store-Aktion `commitDelete`, damit Specs sie beobachten können. `hiddenRows` ist auf die vorgemerkten Löschungen begrenzt; `withoutHeld` räumt bei jedem Aufruf auf. → `c60406d`
  - `recipeStore.ts` hat jetzt 829 Zeilen, vor U.18 auf main waren es 763. Die verbleibenden +66 Zeilen sind Imports, das Feld `deleteRejected`, die vier Wrapper samt `deleteHost` und das Ausblenden auf den fünf Ladepfaden.
- **Runde 1, Punkt 5 (`useUndoToast`):** nicht genutzt. Gründe:
  - `useUndoToast` bindet den Toast an ein ersetzbares Editor-Rezept (`RecipeRef`, Identitätsprüfung).
  - Es setzt weder Dauer noch `noHoverPause` und verwirft das Ergebnis des Rückgängig.
  - Für den Lösch-Toast bräuchte es einen künstlichen Ref und Erweiterungen, die den Editor nichts angehen.
  - Begründung im Kopf von `useRecipeDelete.ts` und in der Rule.
- **Verifikation nach Runde 1:**
  - lint und typecheck sauber.
  - `npm test`: 71 Dateien, 906 Tests grün (Seed 1795470146782), 10,0 s.
  - Build erfolgreich.
  - Prüfzeit: lint 17 s, typecheck 14 s, test 12 s, build 41 s.
  - Tests in Runde 1: +6 (Store 3, Recipe.spec 2, useToast 1).
## Abweichungen vom Auftrag
- **`useUndoToast` nicht genutzt** (siehe auch Nacharbeit, Punkt 5): Bei der ersten Umsetzung gab es ihn nur auf dem nicht gemergten Branch `U.19-editor-abschnitte`, nicht auf der Basis. Außerdem ist er an ein ersetzbares Editor-Rezept (`Ref<Recipe>`) gebunden. `useRecipeDelete` nutzt deshalb `useToast` mit `action` direkt. Der Bezug ist die ID: Der Toast schließt nicht vorzeitig, und ein Rückgängig nach Ablauf bewirkt nichts (`undoDelete` → `false`). Es gibt keine Abhängigkeit von U.19 und keinen Merge-Konflikt.
- **Vorgemerkte Rezepte (`pendingCreates`):** Die `deleted`-Markierung wird nicht sofort gesetzt und beim Rückgängig aufgehoben, sondern erst nach Ablauf über das unveränderte `deleteRecipe`. Das Ergebnis ist dasselbe. Grund: Eine sofort gesetzte Markierung hätte die Übertragung noch in der Frist senden lassen („Erst vorgemerkte Löschungen“), und abgelehnte Einträge entfallen beim Markieren sofort, Rückgängig wäre also unmöglich. In der Frist überspringt die Übertragung das Rezept (`held`).
- **Rezeptansicht:** Sie navigiert zuerst zur Übersicht und plant erst dann die Löschung. Andersherum meldete die Ansicht kurz „Rezept nicht gefunden“ und strich das Rezept aus „Zuletzt“. Bricht die Navigation ab, wird nichts gelöscht.
- **Ohne IndexedDB bzw. ohne `sub`:** Die Löschung gilt nur im Tab (Timer, Wiederholung nach Ausfall über `retryDeletes`). Schließt man die App in der Frist, geht sie verloren, und das Rezept bleibt auf dem Server. Bisher wäre das Löschen offline ohnehin gescheitert.
- **Rückgängig mit IDB-Fehler:** Lässt sich der IDB-Eintrag nicht entfernen, scheitert das Rückgängig, und es wird sofort gelöscht. Ein stehengebliebener Eintrag hätte sonst beim nächsten Start trotz Rückgängig gelöscht.

## Nachgetragen in Specs/Plänen
- `docs/plans/ux-audit.md`: X-08 „Umgesetzt“

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Fokus nach Löschen aus dem Kartenmenü:** Die Karte samt ⋮ verschwindet, der Fokus fällt auf `body`. Besser wäre der Fokus auf die nächste Karte bzw. den Rückgängig-Knopf. · XS–S

## Status je Roadmap-Punkt
- `U.18` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.18 Löschen mit Rückgängig statt Rückfrage (Toast 5 s, DELETE nach Ablauf auch nach Neustart und offline, Vormerkung store/pendingDeletes.ts, Ablauf store/scheduledDeletes.ts) · 2026-11-23 · 0b1575a`
