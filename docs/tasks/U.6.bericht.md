# Bericht U.6: Editor – Zeilen

> Branch `U.6-editor-zeilen` · Basis `2052ab8` (HEAD-Start `7f93983`, nur `docs(roadmap)` dazwischen) · Stand siehe letzter Commit · 2026-11-23 · Dauer: 20:42 – 21:08 (26 min) + Nacharbeit 1: 21:12 – 21:24 (12 min), davon Warten an Checkpoints 0 min · Status: fertig

## Ergebnis
Zutaten stehen als eine Zeile `Menge | Einheit | Name | ⋯`. „Weiter“ führt durch die Felder bis in die nächste Zeile, am Listenende entsteht eine neue. Mengen nehmen Komma, Punkt und Brüche, leer heißt `null`, Unlesbares wird rot mit Hinweis. Notiz, Verarbeitung (`processing`, jetzt im Editor änderbar), Nach oben/unten, In Abschnitt … und Löschen liegen im ⋯-Menü. Löschen wirkt sofort und bietet 5 s „Rückgängig“. In den Zeilen gibt es keine Papierkörbe mehr. Leere Zeilen fallen beim Speichern weg, danach meldet der Editor „Gespeichert“. Wird ein Rezept ganz leer, kommt der Hinweis statt eines 422.

## Commits
- `3819d5a` refactor(frontend): Mengenfeld-Logik als useQuantityInput
- `fe29990` feat(frontend): Regeln für leere Zeilen als reine Funktionen
- `f22e5a9` feat(frontend): Editor-Zeilen mit Menü, Fokusführung und Rückgängig
- `88fa3c5` test(frontend): Zeilen, Menü, Löschen und leere Zeilen im Editor
- `b94ab7c` fix(frontend): Zeilenfelder auf 44 pt ausrichten, Platzhalter ohne Umbruch
- `2eccfc9` test(frontend): Screenshot-Szenarien für die Editor-Zeilen
- `b1dd779` docs(frontend): Screenshots Editor-Zeilen U.6
- `4d90b90` docs(frontend): Editor-Zeilen und Abweichungen U.6 festhalten

## Verifikation
- `npm run lint:check` → 0 Probleme (10,0 s)
- `npm run typecheck` → grün (9,8 s)
- `npm test` → 62 Dateien, 729 Tests grün (Vitest 6,3 s)
- `npm run build` → grün (4,4 s)
- Reihenfolge: neue und geänderte Specs (`components/edit`, `views`, `recipeRows`) mit `--sequence.shuffle`, Seeds 3, 42 und 1234 → je 139 Tests grün
- Gegenprobe Zeilenschlüssel: Mit Index-Schlüssel statt Objektidentität scheitert „Löschen … Rückgängig“: Die rote Menge der gelöschten Zeile wandert in die nächste Zeile. Mit dem Fix ist der Test grün.
- Sichtprüfung: Screenshots iPhone hell und dunkel unter `docs/plans/u6-editor/`:
  - Zutaten mit Verarbeitung und Notiz
  - offenes ⋯-Menü
  - Toast „Zutat gelöscht · Rückgängig“
  - Schritte mit Notiz
  - Hinweis beim leeren Rezept

  Drei Befunde daraus sind in `b94ab7c` behoben:
  - Text im einzeiligen Textfeld saß oben
  - Platzhalter „Menge“ war abgeschnitten
  - Menüeintrag brach um
- Prüfzeit: ~1 min für die Schlussverifikation; größter Posten: Lint und Typecheck
- Tests: +44 / −0 (`recipeRows.spec.ts` 15 neu, `SectionCard.spec.ts` 18 neu, `Edit.spec.ts` +11). Die Suite vorher habe ich nicht gemessen, nachher braucht sie 6,3 s. Langsamste Tests (unverändert fremd):
  - `useToast.spec.ts > zeigt die Meldung an …` 0,47 s
  - `EditLeave.spec.ts > Sheet bleibt …` 0,35 s
  - `AIRecipeImport.spec.ts > Schließen und Wiederöffnen …` 0,27 s
- Prüfskripte: Screenshot-Szenarien wiederholbar in `frontend/scripts/shots/scenarios.ts` (`edit-zeilen-*`)

### Für deine Geräteprüfung (iPhone, installierte PWA)
1. „Weiter“ Menge → Einheit → Name → nächste Zeile bzw. neue Zeile: Bleibt die Tastatur offen? Die neue Zeile wird erst nach dem Rendern fokussiert (`nextTick`); iOS kann dann zuklappen (Konzept 9 Nr. 3).
2. `inputmode="decimal"` bei deutscher Region: Kommt „,“? (9 Nr. 1)
3. Namensbreite auf 390 pt: Passt „Rinderhackfleisch“ ohne Umbruch? Im Screenshot (Chromium, Segoe statt SF Pro) passt es knapp (9 Nr. 2).
4. Notiz bzw. Verarbeitung über ⋯: Bekommt das neue Feld den Fokus samt Tastatur? Der Fokus folgt nach dem Schließen des Menüs, nicht direkt aus dem Tipp.
5. ⋯-Menü am unteren Bildschirmrand: Es klappt nach unten auf (`AppMenu`) und kann unter der Tastatur bzw. dem Rand liegen; dann scrollen.
6. Langes Drücken zum Ziehen ist nicht gebaut (D6, nach Gerätetest).

## Struktur und Doku
- Neue Module:
  - `components/edit/RowMenu.vue`
  - `components/edit/editRows.css` (ungescopte gemeinsame Styles)
  - `composables/useQuantityInput.ts`, `useRowList.ts`, `useRowSortable.ts`, `useRowDelete.ts`
  - `js/recipeRows.ts`
- Größen:
  - `Edit.vue` 518 → 499 Zeilen: Das Abschnitts-Ziehen läuft über `useRowSortable`.
  - `SectionCard.vue` 340 → 320 Zeilen: Ziehen über `useRowSortable`, gemeinsame Styles in `editRows.css`.
  - `IngredientRow.vue` 263 → 318 Zeilen: Mengenfeld, Verarbeitungszeile, Fokusführung.
- Kein bewusstes Duplikat. Die Mengenlogik aus `YieldsField` steckt jetzt in `useQuantityInput`, das beide nutzen.
- `InlineEditField` braucht nur noch der Abschnittskopf (U.19).
- Rules: `.claude/rules/frontend.md` hat den neuen Absatz „Zeilen im Editor“ (Zeilen, Fokus, Menge, Zeilenschlüssel, Löschen mit Rückgängig, leere Zeilen, Griffe). Konzept 8.1: „U.6 umgesetzt“ samt Abweichungen.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- Runde 1, Befund 0 (main mit W.49 hereinholen) → `a8eb224`: Konflikt modify/delete in `scripts/shots/scenarios.ts` gelöst. Die `edit-zeilen-*`-Szenarien liegen jetzt in `scenarios/editor.ts` (`editRowScenarios()`, nutzt `user` aus `common.ts`), `scenarios.ts` ist gelöscht. `npm run shots -- --list` zeigt alle bisherigen und die fünf `edit-zeilen-*`; Probelauf `edit-zeilen-zutaten` ok.
- Runde 1, Befund 1 (processing als String) → `77fe844`:
  - neu `js/textList.ts` mit derselben Normalisierung wie die Ansicht (Liste, einzelner Text, Zahl)
  - `IngredientsSection` nutzt sie jetzt ebenfalls
  - `IngredientRow` und `StepRow` lesen Notizen und Verarbeitung darüber
  - `recipeRows` wertet einen Text als Inhalt
  - Tests: Verarbeitung als Liste und als Text, Notizen als Text bei Zutat und Schritt (`SectionCard.spec.ts`), `recipeRows.spec.ts` +1
- Runde 1, Befund 3 (Toast nach ↶ wirkungslos) → `5c6e14e`: `useToast` liefert ein Handle `{ hide, closed }`. `useRowDelete` beobachtet das Rezept und schließt den Toast, sobald es ersetzt wird; eine Änderung am selben Rezept lässt ihn stehen. Test in `Edit.spec.ts`.
- Runde 1, Befund 2 (Speichern bei roter Menge) → `165536c`:
  - `saveRecipe` sucht über `js/invalidQuantity.ts` das erste rote Mengenfeld (`aria-invalid`, Zutat oder Ergibt) und speichert dann nicht. Das gilt vor „Unverändert.“ und damit auch für Strg+S.
  - Hinweis „Menge in Zeile n korrigieren.“, mit Abschnitten „Menge in Zeile n („Füllung“) korrigieren.“, bei Ergibt „Menge bei „Ergibt“ korrigieren.“
  - Fokus auf das Feld nach `nextTick`. Im Verlassen-Sheet liefert der Guard `false`, der Editor bleibt offen.
  - Abschnittsname aus `data-section-name` an der Karte
  - 6 Tests in `Edit.spec.ts`; die Specs zu Befund 3 stecken im selben Commit
- Optional (amounts[1] bleibt): war schon abgedeckt, `SectionCard.spec.ts` „„%s“ → %s, weitere Mengen bleiben“ (5 Fälle).
- Doku → `e98c10d`: Rule `frontend.md` (Sperre, Toast-Handle, `textList`), Konzept 8.1
- Verifikation nach Runde 1:
  - `lint:check` 0 Probleme (10,5 s)
  - `typecheck` grün (9,4 s)
  - `test` 62 Dateien, 741 Tests grün (Vitest 11,1 s)
  - `build` grün (60,3 s, Kaltlauf)
  - Gesamtsuite mit den Seeds 3, 42 und 1234: je 741 grün
  - Tests +11 (Edit.spec +7, SectionCard.spec +3, recipeRows.spec +1)
- Für deine Geräteprüfung zusätzlich: Speichern im Verlassen-Sheet bei roter Menge. Landet der Fokus nach dem Schließen des Sheets im Feld? In Specs ist das mit gemocktem Sheet geprüft, nicht mit echtem `AppConfirmHost`.

## Abweichungen vom Auftrag
- **Rückgängig nach Löschen** setzt denselben Eintrag direkt an dieselbe Stelle zurück, statt `undo()` aus `useEditHistory` zu rufen. Grund: Der Verlauf ist 500 ms entprellt. `undo()` nähme sonst Eingaben nach dem Löschen mit zurück oder träfe, je nach Zeitpunkt, den Schritt davor. ↶ macht das Löschen weiterhin als normalen Verlaufsschritt rückgängig. Wird das Rezept ersetzt (↶, Verwerfen, Entwurf), schließt der Toast (Nacharbeit 1).
- **⋯-Menü** ist ein Popover über `AppMenu`, kein Sheet (der Auftrag lässt beides zu). „In Abschnitt …“ zeigt je Ziel einen eigenen Eintrag statt eines Untermenüs.
- **Unlesbare Menge sperrt Speichern** (Vorgabe Master aus Nacharbeit 1).
- **Hinweis bei leerem Rezept** erscheint als Toast beim Tipp auf Speichern; der Knopf bleibt aktiv, die Zeilen bleiben stehen. Gesperrt wird nur, wenn der gespeicherte Stand Zeilen hatte; das spiegelt W.40 („schon leer darf leer bleiben“). Gilt auch für „Speichern“ im Verlassen-Sheet: Der Editor bleibt dann offen.
- **Leere Zeile** heißt zusätzlich: keine Notiz, keine Verarbeitung, keine weitere Menge. Eine Zeile nur mit Notiz wird also nicht still verworfen.
- **Verarbeitung:** Mehrere vorhandene Einträge stehen mit „, “ verbunden in einem Feld. Nach einer Änderung werden sie als ein Eintrag gespeichert; die Anzeige ändert sich dadurch nicht.
- **Menge 0** ist bei Zutaten erlaubt, bei „Ergibt“ bleibt sie rot.
- Der Abschnittskopf (Griff, Pfeile, 🗑, Tippen-zum-Bearbeiten) bleibt unverändert, wie beauftragt (U.19). Sein Papierkorb ist damit der einzige rote Knopf im Inhalt.

## Nachgetragen in Specs/Plänen
- `docs/plans/konzept-editor.md`: 8.1 „U.6 umgesetzt“ mit Abweichungen; E-14 und E-15 erledigt

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Langes Drücken zum Ziehen am iPhone** (D6): erst nach der Geräteprüfung entscheiden (Konzept 9 Nr. 4). S.
- **Konflikt mit W.49:** Die neuen Szenarien hängen am Ende von `scenarios.ts` (`editRowScenarios()`), weil W.49 noch nicht gemergt ist. Beim Merge gehören sie nach `scenarios/editor.ts`. XS, durch den Master.
## Status je Roadmap-Punkt
- `U.6` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.6 Editor – Zeilen · 2026-11-23 · 4d90b90`
