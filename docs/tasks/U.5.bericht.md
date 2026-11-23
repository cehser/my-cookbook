# Bericht U.5: Editor – Rahmen und Kopf

> Branch `U.5-editor-rahmen-und-kopf` · Basis `d8f994a` (+ `main@e851670` hereingeholt, W.47; + `main@4e79428`, U.4) · Stand siehe letzter Commit · 2026-11-23 · Dauer: 16:35 – 17:20 (45 min) + Nacharbeit 1: 17:23 – 17:34 (11 min) + Nacharbeit 2: 17:34 – 17:38 (4 min), davon Warten an Checkpoints 0 min · Status: fertig

## Ergebnis
Der Editor hat eine Kopfleiste `Schließen · Status · ↶ ↷ ⋮ · Speichern` mit Speicherstand in Worten (`aria-live`), ein Entwurf-Banner mit Zeitpunkt und „Verwerfen“ samt Rückgängig-Toast und ein Verlassen-Sheet (Speichern / Als Entwurf behalten / Verwerfen / Weiter bearbeiten) für alle Router-Wege. Tags lassen sich im Editor über Chips und das neue `TagPicker`-Sheet bearbeiten; „Ergibt“ nimmt Komma, Punkt und Brüche. Die Seite folgt Skizze 5.6, „Weitere Angaben“ steht zugeklappt am Ende. `Edit.vue` ist von 710 auf 494 Zeilen geschrumpft.

## Commits
- `c038ab9` feat(frontend): Mengen-Parser für Komma, Punkt und Brüche
- `2e21c59` feat(frontend): Entwurf mit Zeitstempel und draftState
- `0cc219d` feat(frontend): Toast mit Aktionsknopf für Rückgängig
- `b9255fc` feat(frontend): Speicherstand des Editors als reine Funktion
- `78e1b98` feat(frontend): TagPicker als Auswahl-Sheet
- `443a240` feat(frontend): Ergibt ohne Angabe anlegen und leeren (enthält versehentlich auch das Löschen von `useUnsavedGuard.ts`, siehe Abweichungen)
- `9c02b9c` feat(frontend): Editor-Rahmen mit Kopfleiste, Banner und Verlassen-Sheet
- `b05f213` test(frontend): Screenshot-Szenarien für den Editor-Rahmen
- `987e82d` chore(frontend): ESLint-Ausnahme für window.confirm entfernen
- `2f84bcc` Merge branch 'main' (W.47)
- `714a262` test(frontend): Editor-Specs mit resetAllMocks
- `c921a90` fix(frontend): Status der Kopfleiste auf dem iPhone in eigener Zeile
- `3aedd9a` docs(frontend): Screenshots Editor-Rahmen U.5
- `eda4035` docs(frontend): Entwurf, Verlassen-Sheet und Abweichungen U.5 festhalten

## Verifikation
- `npm run lint:check` → 0 Probleme (13,1 s)
- `npm run typecheck` → grün (11,7 s)
- `npm test` → 53 Dateien, 589 Tests grün (22,4 s; Vitest-Dauer 18,5 s)
- `npm run build` → grün (7,2 s)
- Reihenfolge (Rule aus W.47): alle neuen bzw. geänderten Specs mit `--sequence.shuffle`, Seeds 3, 42, 1234 → je 124 Tests grün
- Router-Fallstrick: `src/views/EditLeave.spec.ts` mit echtem Router und echtem `AppConfirmHost`: Sheet bleibt während des Leave-Guards offen, Verwerfen und Speichern setzen die Navigation ohne zweite Rückfrage fort, Weiter bearbeiten bleibt, ohne Änderungen keine Rückfrage
- Sichtprüfung: Screenshots iPhone hell/dunkel unter `docs/plans/u5-editor/` (Editor oben, Entwurf-Banner, Verlassen-Sheet, Tag-Sheet, Weitere Angaben zu/offen). Daraus Befund „Status bricht mitten im Wort“ → behoben in `c921a90`. In den Ganzseitenbildern „Weitere Angaben offen“ steht die `sticky`-Kopfleiste mitten im Bild (Aufnahme nach Klick mit Scroll), kein Fehler der Seite.
- Prüfzeit: ~2 min für die Schlussverifikation; größter Posten: Tests
- Tests: +89 neu bzw. umgebaut (quantity 34, editStatus 9, tags 8, TagPicker 8, useDraft +7, useToast +1, useRecipeHelper +2, Edit.spec 8 → 24, EditLeave 4); Suite vor U.5 nicht gemessen, nachher 18,5 s; langsamste: `useToast.spec.ts > zeigt die Meldung an …` 0,44 s, `router/index.spec.ts > vite:preloadError …` 0,30 s, `EditLeave.spec.ts > ohne Änderungen …` 0,29 s
- Prüfskripte: Screenshot-Szenarien wiederholbar in `frontend/scripts/shots/scenarios.ts` (`edit-*`)

## Struktur und Doku
- Neue Module: `js/quantity.ts`, `js/editStatus.ts`, `js/tags.ts`, `components/common/TagPicker.vue`, `components/edit/{EditHeader,DraftBanner,EditTags,EditImage,YieldsField,MoreDetails}.vue`. `Edit.vue` 710 → 494 Zeilen. Kein bewusstes Duplikat: `collectTags` ersetzt `allTags` in `RecipeCard.vue` noch nicht (Karte nicht umbauen, U.14).
- `useToast` kann jetzt einen Aktionsknopf (`{ action }`), nutzbar für U.6 (Zeile gelöscht · Rückgängig) und U.18.
- `useRecipeHelper.setYieldsValue` nimmt `null` und legt fehlende Angaben an.
- Rules: nachgetragen in `.claude/rules/frontend.md` (Absatz „Entwurf und Verlassen im Editor“, Toast-Aktion, ESLint-Ausnahme entfallen, Leave-Guard-Hinweis). Konzept 8.1: „U.5 umgesetzt“ mit Abweichungen.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- Runde 1, Befund 1 (Entwurf bekam beim Öffnen einen neuen Zeitstempel) → `b663570`: `useDraft` merkt sich den gesicherten Stand (`storedJson`) und schreibt nur bei echtem Unterschied, auch beim Abbau, bei `beforeunload` und nach zurückgenommener Änderung. Neu `flushDraft`. Tests in `useDraft.spec.ts` und `Edit.spec.ts` („Entwurf geöffnet und behalten: Zeitpunkt bleibt“).
- Runde 1, Befund 2 („Als Entwurf behalten“ konnte still verlieren; nur Foto) → `670cac3`:
  - Der Guard sichert sofort per `flushDraft`; scheitert `setItem`, bleibt der Editor offen und meldet „Entwurf nicht gesichert …“.
  - Die Option gibt es nur bei geändertem Rezept. Ist ein Foto gewählt oder zum Entfernen vorgemerkt, sagt der Sheet-Text, dass das nur mit Speichern gilt.
  - Der Status meldet mit offener Foto-Änderung immer „Nicht gespeichert“ (`editStatus` mit `imagePending`).
  - Tests in `Edit.spec.ts` und `editStatus.spec.ts`.
- Runde 1, Befund 3 (mehrfaches Zurück bei offenem Sheet) → `670cac3` (Code, im selben Edit-Commit wie Befund 2) und `4689a24` (Tests):
  - Alle Navigationen während des offenen Sheets teilen sich eine Rückfrage (`leaving`). Der Router verwirft die früheren, die zuletzt gewünschte folgt der Antwort.
  - Drei Fälle mit echtem Router in `EditLeave.spec.ts`: zweites `push` mit Verwerfen bzw. Speichern, zweimal Zurück mit Weiter bearbeiten bzw. Verwerfen.
  - Gegenprobe ohne den Fix: alle drei scheitern.
- Rule nachgezogen → `7d834c4`
- Verifikation nach der Nacharbeit:
  - `lint:check` 0 Probleme (11,2 s)
  - `typecheck` grün (9,0 s)
  - `test` 53 Dateien, 603 Tests grün (Vitest 7,8 s)
  - `build` grün (40,8 s)
  - Gesamtsuite mit `--sequence.shuffle --sequence.seed=42`: 603 grün
- Nicht in dieser Runde: Konflikt mit U.4 in `scripts/shots/scenarios.ts` (laut Master nach dessen Merge)
- Runde 2, Befund 1 (`main` mit U.4 hereinholen) → `f7ee58c`:
  - Konflikt in `scenarios.ts` gelöst, beide Seiten behalten. Beide deklarierten `lasagne`; die Editor-Variante heißt jetzt `editLasagne`.
  - `npm run shots -- --list` zeigt 24 Szenarien: 6× `edit-*` (U.5), 7 aus U.4, 11 bestehende.
- Runde 2, Befund 2 (Folgepunkt aus U.4) → `267ae1f`:
  - Vorschau und Bildbereich im Editor nutzen `own_picture_src` statt `picture_src`. Ohne eigenes Bild zeigt die Vorschau wie die Rezeptansicht den kompakten Kopf ohne Platzhalter.
  - `EditImage` braucht keinen Abgleich mit der Platzhalter-URL mehr.
  - Tests in `Edit.spec.ts` für Vorschau ohne und mit Bild. Gegenprobe mit `picture_src`: beide scheitern.
  - Beim Gegenproben setzte `git checkout -- Edit.vue` auch die noch nicht committete Umstellung zurück. Ich habe sie sofort neu eingespielt und getestet; kein Verlust im Commit.
- Verifikation nach Runde 2:
  - `lint:check` 0 Probleme (9,9 s)
  - `typecheck` grün (8,8 s)
  - `test` 56 Dateien, 635 Tests grün (Vitest 5,4 s)
  - `build` grün (4,2 s)
  - Gesamtsuite mit `--sequence.shuffle --sequence.seed=1234`: 635 grün

## Abweichungen vom Auftrag
- **Status-Zeile auf dem iPhone unter der Leiste** (< 576 px) statt zwischen den Knöpfen: Die ≈ 60–70 pt reichten in 13 px nicht ohne Wortbruch (Screenshot). Konzept 5.1 nennt das als Ausweg.
- **„Nur auf diesem Gerät“** aus `store.localStatus(uuid)` statt aus dem letzten `SaveResult`: zeigt den Zustand auch beim Öffnen eines vorgemerkten Rezepts.
- **↷ ins ⋮** fest ab ≤ 380 px Breite (`useMediaQuery`), nicht erst bei Platzmangel gemessen.
- **Ergibt leer** entfernt `yields`, statt `null` als Wert zu speichern (Backend `YieldEntry.value` ist eine Zahl, `null` wäre 422 bzw. ungültig). 0 wird als ungültig markiert.
- **Banner** hat zusätzlich ✕ (Konzept 4.4: „bis P4 etwas ändert oder ihn schließt“).
- **Verwerfen im Banner leert den Verlauf nicht**: ↶ holt den Entwurfsstand zurück (wie Rückgängig im Toast). Dokumentiert in Rule und Konzept.
- **Commit-Schnitt:** Das `git rm` von `useUnsavedGuard.ts` war gestaged und landete in `443a240` (Ergibt) statt in einem eigenen Commit; die ESLint-Ausnahme ist separat in `987e82d`. Ohne interaktives Rebase nicht sauber zu trennen; inhaltlich korrekt.

## Nachgetragen in Specs/Plänen
- `docs/plans/konzept-editor.md` 8.1: U.5 umgesetzt, Abweichungen
- `.claude/rules/frontend.md`: Entwurf und Verlassen im Editor

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Geräteprüfung (Konzept 9) für deine Sichtprüfung, nur am iPhone möglich:**
  1. Nr. 5: Wischen zurück vom linken Rand in der Standalone-PWA löst `onBeforeRouteLeave` aus, das Verlassen-Sheet erscheint, die Seite bleibt
  2. Nr. 6: Tag-Sheet mit eingeblendeter Tastatur: Suchfeld bleibt sichtbar
  3. Nr. 7: Kopfleiste auf 375 pt (iPhone SE/mini): passt die Zeile mit ↷ im ⋮, Status darunter lesbar
  4. Nr. 1 (für Ergibt): `inputmode="decimal"` liefert bei deutscher Region „,“
- **Farbe „Speichern“/„Fertig“:** `btn-primary` ist Bootstrap-Blau, nicht die Akzentfarbe Olivgrün; gilt app-weit (auch `AppActionSheet`). Gehört zu X-02 (Farben) · XS–S · Sonnet
- **Foto im Entwurf:** Ein gewähltes Foto liegt weiterhin nicht im Entwurf. Das Sheet sagt das seit der Nacharbeit, sichert das Foto aber nicht. Fotos im Entwurf (z. B. in IndexedDB) wären ein eigener Punkt, eher mit 7.1 · S
- **Tags an der Karte:** `RecipeCard.allTags` auf `collectTags` umstellen, wenn U.14 den `TagPicker` übernimmt (in U.14 enthalten)
- **Merge-Hinweis:** U.6 und U.19 ändern ebenfalls `Edit.vue`; sie sollten auf diesem Stand aufsetzen.

## Status je Roadmap-Punkt
- `U.5` fertig (Geräteprüfungen Konzept 9 Nr. 5–7 offen für Sichtprüfung)

## Vorschlag Roadmap-Zeilen
`- [x] U.5 Editor: Rahmen und Kopf (Kopfleiste mit Status, Verlassen-Sheet, Entwurf-Banner, TagPicker, Ergibt-Parser, Weitere Angaben; E-01, E-02, E-04 Portionen, E-07–E-10) · 2026-11-23 · <merge-sha>`
