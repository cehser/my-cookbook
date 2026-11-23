# Bericht U.19: Editor – Abschnitte nur bei Bedarf

> Branch `U.19-editor-abschnitte` · Basis `042ccee` (HEAD-Start `8708335`, nur `docs(roadmap)` dazwischen; `main@d7b4ef2` mit U.14 und U.20 per `f3bcb01` hereingeholt) · Stand siehe letzter Commit · 2026-11-23 · Dauer: 21:35 – 21:59 (24 min) + Nacharbeit 1: 22:04 – 22:16 (12 min), davon Warten an Checkpoints 0 min · Status: fertig

## Ergebnis
Ein Rezept ohne Abschnitte zeigt zwei schlichte Listen „Zutaten“ und „Schritte“ ohne Kartenrahmen, darunter „In Abschnitte aufteilen …“. Das Sheet verlangt zwei verschiedene Namen, unbenannte Kopien entstehen nicht mehr. Mit Abschnitten hat jede Überschrift ein ⋯-Menü (Umbenennen …, Nach oben, Nach unten, Löschen …) und am Ende steht „+ Abschnitt“ mit Namensabfrage. Löschen fragt „Inhalt in „…“ übernehmen“ oder „Abschnitt mit n Zutaten und m Schritten löschen“, danach gibt es Rückgängig. Verwaiste Einträge erscheinen beim Öffnen vorne als eigener Abschnitt, und das Rezept gilt dadurch nicht als geändert.

## Commits
- `4745e21` refactor(frontend): Rückgängig-Toast als useUndoToast herauslösen
- `f764a87` feat(frontend): Abschnitte normalisieren und Namen prüfen
- `f253f23` feat(frontend): Abschnitte im Editor nur bei Bedarf
- `452916b` test(frontend): Abschnitte im Editor
- `72945b5` test(frontend): Screenshot-Szenarien für die Abschnitte
- `0f14748` docs(frontend): Screenshots Editor-Abschnitte U.19
- `a6d4278` docs(frontend): Abschnitte im Editor festhalten
- `7aecf84` chore(frontend): ungenutztes InlineEditField entfernen
- `f3bcb01` Merge branch 'main' into U.19-editor-abschnitte
- `e968a08` docs(frontend): Screenshots Abschnitte nach Merge neu
- `8137f47`, `58d418a` docs(roadmap): Bericht U.19
- `34e6e82` fix(frontend): Abschnitte in Entwurf und KI-Import normalisieren (Nacharbeit 1)
- `2ed5a6a` fix(frontend): Abschnittsname aus Leerzeichen als "Ohne Überschrift" (Nacharbeit 1)
- `7b2f983` docs(frontend): Normalisierung in Entwurf und initRecipe festhalten (Nacharbeit 1)
- `6b04dae` docs(roadmap): Bericht U.19 um Nacharbeit 1 ergänzt

## Verifikation
Nach dem Merge von `main`:
- `npm run lint:check` → 0 Probleme (18,1 s)
- `npm run typecheck` → grün (14,9 s)
- `npm test` → 68 Dateien, 866 Tests grün (Vitest 16,0 s, Seed 1795467398449)
- `npm run build` → grün (8,1 s)
- Reihenfolge: Specs zu Abschnitten, Editor und `components/edit` mit den Seeds 3, 42 und 1234 → je 110 grün
- Gegenprobe Normalisierung: Ohne den Aufruf in `onLoaded` scheitert „verwaiste Einträge … nicht als geändert (E-12)“, mit Aufruf grün.
- Sichtprüfung: Screenshots iPhone hell und dunkel unter `docs/plans/u19-editor/`:
  - `edit-abschnitte-ohne`: schlichte Listen, „In Abschnitte aufteilen …“
  - `edit-abschnitte-aufteilen`: Sheet mit zwei Feldern
  - `edit-abschnitte-menue`: zwei Abschnitte, Menü offen, „Nach unten“ am Ende ausgegraut
  - `edit-abschnitte-loeschen`: Lösch-Sheet mit Übernehmen, Mitlöschen und dem Hinweis auf die entfallende Gliederung

  Nach dem Merge neu aufgenommen. Keine Befunde.
- Prüfzeit: ~1 min für die Schlussverifikation; größte Posten: Lint und Tests
- Tests: +28 / −0:
  - `useSectionEditor.spec.ts`: 12 neu
  - `recipeSections.spec.ts`: +7
  - `Edit.spec.ts`: +9; dort hat `ORIGINAL` jetzt `sections: [{ section: "" }]` statt `[]`, wie nach dem Laden

  Die Suite habe ich vorher nicht gemessen, nachher braucht sie 16,0 s. Langsamste Tests:
  - `useToast.spec.ts > zeigt die Meldung an …` 0,80 s (fremd)
  - `Edit.spec.ts > Abschnitte (U.19) > Speichern und Laden …` 0,24 s
  - `router/index.spec.ts > Chunk-Fehler-Handler …` 0,22 s (fremd)
- Prüfskripte: Screenshot-Szenarien wiederholbar in `frontend/scripts/shots/scenarios/editor.ts` (`edit-abschnitte-*`)

### Für deine Geräteprüfung (iPhone, installierte PWA)
1. Aufteilen- und Umbenennen-Sheet mit eingeblendeter Tastatur: Bleiben die Felder und „Aufteilen“ sichtbar (Konzept 9 Nr. 6)?
2. „Weiter“ im ersten Feld springt ins zweite. Bleibt die Tastatur dabei offen?
3. Abschnittsmenü beim letzten Abschnitt am unteren Rand: Es klappt nach unten auf (`AppMenu`, wie das Zeilenmenü in U.6).

## Struktur und Doku
- Neue Module:
  - `components/edit/SectionList.vue` (250 Zeilen): Container für den Rezeptinhalt, Sheets und Zustand. Zeilen-Composables und Datalist kommen aus `Edit.vue`.
  - `components/edit/SectionNameSheet.vue` für Aufteilen, Umbenennen und „+ Abschnitt“: eine Komponente mit ein oder zwei Feldern statt dreier fast gleicher Sheets
  - `components/edit/SectionDeleteSheet.vue` (auf `AppActionSheet`)
  - `composables/useUndoToast.ts`: Muster aus `useRowDelete`, das jetzt darauf aufsetzt. Damit gibt es keine zweite Kopie.
  - `useSectionEditor.ts` neu geschrieben
- Größen:
  - `Edit.vue` 510 → 444 Zeilen. Darin sind +4 Zeilen aus `main` (U.14/U.20).
  - `SectionCard.vue` 326 → 369 Zeilen: neuer Kopf mit Menü und dessen Styles
- `composables/useIngredientEditor.ts` und `useStepEditor.ts` nehmen jetzt `RecipeRef` (nur lesend), damit `SectionList` `toRef(props, "recipe")` übergeben kann.
- Rules: `.claude/rules/frontend.md` hat den neuen Absatz „Abschnitte im Editor“ (Regeln 1–3, Bauteile, Löschen). „Ziehen“ und `useUndoToast` sind nachgetragen.

## Mitgenommen
- `7aecf84` `InlineEditField.vue` entfernt. Einziger Nutzer war der ersetzte Abschnittskopf. · XS

## Rückfragen
- keine

## Nacharbeit
- Runde 1, Befund 1 (Normalisierung für Entwurf, KI-Import und Duplikat ungetestet) → `34e6e82`. Beim Testen kamen zwei Fehler zutage:
  - **Entwurf:** Die Normalisierung nach `restoreDraft` galt als Änderung. Ein alter Entwurf stand danach auf „Nicht gespeichert“ und wurde mit neuem Zeitpunkt überschrieben. Jetzt normalisiert `parseDraft` die Abschnitte (wie U.20 die Zeiten), und der Aufruf in `Edit.vue` entfällt. Status „Entwurf gesichert“ und Zeitpunkt bleiben; weicht ein Entwurf nur durch die Normalisierung ab, zeigt der Editor „Gespeichert“.
  - **KI-Import (und YAML):** `initRecipe` hängte verwaiste Abschnitte selbst **hinten** an, bevor der Editor sie sah (gegen D15). Ohne Angabe legte es zudem einen leeren Abschnitt neben benannte. Jetzt läuft `initRecipe` über `normalizeSections`: verwaiste stehen vorne, kein leerer daneben.
  - `normalizeForEditor` ergänzt fehlende Listen (Entwürfe).
  - Tests:
    - `Edit.spec.ts` +4: alter Entwurf mit verwaistem und doppeltem „“; Entwurf, der nur durch die Normalisierung abweicht; KI-Import-Ergebnis über `initRecipe`; Duplikat über `deepCopyJSON` mit neuer ID
    - `useDraft.spec.ts` +1
    - `recipes.spec.ts` neu (+2)
    - `recipeSections.spec.ts` +1
  - KI-Import und Duplikat sind in `Edit.spec.ts` mit der Rezeptform geprüft, die der jeweilige Weg an den Editor übergibt (`initRecipe` bzw. Kopie). Der Ablauf über Router und `appendRecipe` ist nicht Teil des Tests; im Betrieb lädt `/edit` beide wie jedes Rezept über `onLoaded`.
  - Fixture `recipe()` in `useDraft.spec.ts` hat jetzt `sections: [{ section: "" }]` statt `[]`, wie `ORIGINAL` in `Edit.spec.ts`.
- Runde 1, Befund 2 (`sectionLabel` trimmt nicht) → `2ed5a6a`:
  - `sectionLabel` und `isStructured` trimmen.
  - `RowMenu` nutzt `sectionLabel`, `SectionCard` markiert einen Namen aus Leerzeichen als unbenannt.
  - Test in `SectionCard.spec.ts` (Überschrift und Ziel „Ohne Überschrift“), `recipeSections.spec.ts` +1
- Doku → `7b2f983`: Rule `frontend.md` (Entwurf, `initRecipe`, `sectionLabel`), Konzept 8.1
- Verifikation nach Runde 1:
  - `lint:check` 0 Probleme (20,2 s)
  - `typecheck` grün (12,7 s)
  - `test` 69 Dateien, 876 Tests grün (Vitest 21,3 s)
  - `build` grün (39,2 s)
  - Gesamtsuite mit den Seeds 3, 42 und 1234: je 876 grün
  - Tests +10
  - `main` bis `3399084` enthält nur `docs(roadmap)`-Commits, kein erneuter Merge nötig.

## Abweichungen vom Auftrag
- **Letzter Abschnitt ohne eigene Rückfrage** (Entscheidung nach Auftrag 5): Das Lösch-Sheet sagt vorher „Danach bleibt nur „Teig“, die Gliederung entfällt.“, und Rückgängig holt Namen und Gliederung zurück. Konzept 4.1 sieht vor, dass der Abschnitt „wieder unbenannt“ wird. Eine zweite Rückfrage direkt nach der ersten wäre für P4 ein Schritt ohne Nutzen, weil nichts verloren geht.
- **Regel 1 erweitert:** Doppelte Einträge in `sections` (Altbestand aus E-13) entfallen beim Laden, der erste bleibt. Die Rezeptansicht zeigte solche Abschnitte doppelt, der Editor zeigte zwei Karten mit demselben Inhalt. An Zutaten und Schritten ändert sich nichts. Fehlendes `section` an Einträgen wird `""`.
- **Regel 2** vergleicht Namen ohne Rücksicht auf Groß- und Kleinschreibung.
- **Ein einzelner benannter Abschnitt** (Altbestand) gilt als gegliedert: Er zeigt seine Überschrift mit Menü, aber ohne Löschen. Sonst wäre der Name im Editor unsichtbar und in der Ansicht sichtbar. Umbenennen auf leer entfernt die Überschrift (Hinweis im Sheet); das ist der einzige Fall, in dem ein leerer Name erlaubt ist.
- **Abschnitte ziehen** entfällt ganz, auch ab 768 px (der Auftrag lässt „gar nicht“ zu). Verschieben geht über das Menü.
- **Umbenennen** im Sheet, nicht inline.
- **Übernommener Inhalt** steht als Block hinter den Einträgen des Ziels, beim ersten Abschnitt vor denen des nächsten. Die Konzeptskizze legt das nicht fest.
- **`initRecipe` geändert** (Nacharbeit 1): Es ordnet Abschnitte jetzt wie Regel 1 (verwaiste vorne). Das gilt auch für den YAML-Import. Bei bisher so angelegten Rezepten stehen sie in `sections` hinten; das bleibt, bis jemand umsortiert, denn Regel 1 ordnet nur fehlende Namen ein.
- **Überschriften** nach dem Merge mit U.14: „Rezept-Inhalt“ h2, Abschnittstitel h3, „Zutaten“/„Schritte“ darunter h4. Ohne Abschnitte bleiben „Zutaten“/„Schritte“ h3 wie in U.14.

## Nachgetragen in Specs/Plänen
- `docs/plans/konzept-editor.md`: 8.1 „U.19 umgesetzt“ samt Abweichungen; E-06, E-12 und E-13 erledigt

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- keine

## Status je Roadmap-Punkt
- `U.19` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.19 Editor – Abschnitte nur bei Bedarf · 2026-11-23 · 7b2f983`
