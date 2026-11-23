# Auftrag U.6: Editor – Zeilen

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.6 · Basis: `main@2052ab8` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Zutaten und Schritte lassen sich auf dem iPhone ruhig und schnell erfassen:
- eine Zutatzeile `Menge | Einheit | Name | ⋯` mit Fokusführung
- Notiz, Verarbeitung, Verschieben und Löschen im ⋯-Menü
- Löschen ohne Rückfrage, mit Rückgängig
- Mengen mit Komma, Punkt und Brüchen
- leere Zeilen werden beim Speichern verworfen

Abschnitte (Aufteilen, Abschnittsmenü, Regeln 1–3) bleiben, wie sie sind; die kommen mit U.19.

## Erst lesen
1. `docs/plans/konzept-editor.md`:
   - 4.2 (Zutatzeile, ⋯-Menü, Menge, neue Zutat, leere Zeilen und Speicher-Sperren, Schrittzeile)
   - Skizzen 5.2, 5.3
   - 7: D5 A, D6, D7, R-13 je Abschnitt
   - 8.1 (Abgrenzung U.6/U.19), 9 Nr. 1–4
2. `docs/plans/ux-audit.md`: E-03, E-04 (Zutaten), E-05, E-11, X-03, X-07; neue Befunde E-14, E-15 im Konzept 2.2
3. `docs/tasks/U.5.bericht.md`: Bausteine aus U.5 (`js/quantity.ts`, `useToast` mit Aktion, Kopfleiste, `editStatus`)
4. `docs/tasks/U.4.bericht.md`: `processing` und Notizen in der Ansicht. Die Ansicht zeigt `processing` seit U.4, im Editor ist es noch nicht änderbar.
5. Code:
   - `components/edit/IngredientRow.vue`, `StepRow.vue`, `SectionCard.vue`, `InlineEditField.vue`
   - `composables/useIngredientEditor.ts`, `useSectionEditor.ts`, `useEditHistory`
   - `views/Edit.vue`
6. `.claude/rules/frontend.md`: Entwurf und Verlassen, Speichern, Overlays (`AppMenu`, `AppSheet`)

## Auftrag
1. **Zutatzeile (D5 A, E-05):**
   - Felder `[Menge][Einheit][Name][⋯]` in Lesereihenfolge, `enterkeyhint="next"`
   - Fokus Menge → Einheit → Name → nächste Zeile; am Ende der Liste legt „Weiter“ eine neue Zeile an
   - Namen, die nicht passen, brechen um statt abgeschnitten zu werden (mitwachsendes Feld)
   - `InlineEditField` für den Namen entfällt
2. **Menge (D7, E-04):**
   - `js/quantity.ts` aus U.5 verwenden, `inputmode="decimal"`
   - leer ergibt `null`
   - Unlesbares wird rot markiert, mit Hinweis; der Wert bleibt bis zur Korrektur
   - Anzeige mit Komma
3. **⋯-Menü je Zeile (D6, E-03, E-15)** über `AppMenu` bzw. ein Sheet:
   - Notiz hinzufügen bzw. entfernen; das Feld erscheint sofort mit Fokus
   - Verarbeitung hinzufügen bzw. entfernen (nur bei Zutaten, `processing`)
   - Nach oben, Nach unten
   - In Abschnitt … (nur, wenn es mehrere Abschnitte gibt)
   - Löschen (rot): wirkt sofort, Toast „Zutat gelöscht · Rückgängig“ (5 s); Rückgängig über `useEditHistory`
   - Keine roten Papierkörbe mehr in den Zeilen.
4. **Griffe zum Ziehen nur im breiten Layout** (ab 768 px, D6). Am iPhone gibt es kein Ziehen; langes Drücken bleibt offen bis zum Gerätetest.
5. **Neue Zutat / neuer Schritt (E-14):**
   - leere Zeile mit Platzhalter, Fokus auf Menge bzw. Schritttext
   - Knöpfe „+ Zutat“ und „+ Schritt“ mit 44 pt, Farbe über Tokens
6. **Schrittzeile:**
   - Nummer je Abschnitt (R-13, E-11)
   - mitwachsendes Textfeld in 16 px
   - ⋯-Menü wie bei Zutaten, ohne Verarbeitung
   - Zeilenumbruch im Schritt bleibt erlaubt
7. **Leere Zeilen (Konzept 4.2):**
   - Komplett leere Zutaten (Menge, Einheit, Name) und leere Schritte werden vor dem Speichern an `current_recipe` verworfen, damit `isDirty` nach dem Speichern stimmt.
   - Wird das Rezept dadurch ganz leer, ist Speichern nicht möglich; Hinweis „Ein Rezept braucht mindestens eine Zutat oder einen Schritt. Zum Entfernen das Rezept löschen.“
   - Die Backend-Sperre (W.40) bleibt der Rückhalt.
8. **Größen (X-03, X-07):** alle Felder und Ziele dieses Auftrags mit 16 px und mindestens 44 pt; das Tablet-Layout mit zwei Spalten bleibt.
9. **Tests:**
   - Fokusführung und neue Zeile am Ende
   - Parser im Feld (rot, leer → `null`)
   - ⋯-Menü (Notiz, Verarbeitung, Verschieben, In Abschnitt)
   - Löschen und Rückgängig
   - leere Zeilen werden verworfen; ganz leer → Hinweis statt Speichern
   - Schrittnummern je Abschnitt
   - `isDirty` nach dem Speichern falsch
10. **Screenshots** per `npm run shots`, iPhone hell und dunkel:
    - Zutaten mit drei Zeilen und Notiz
    - offenes ⋯-Menü
    - Toast „gelöscht · Rückgängig“
    - Schritte
    - Hinweis bei leerem Rezept
11. **Doku:** Rule `frontend.md` (Zeilen, Löschen mit Rückgängig, leere Zeilen); Konzept 8.1 „U.6 umgesetzt“ mit Abweichungen.

## Ablage
- `IngredientRow.vue` und `StepRow.vue` neu aufbauen; ein gemeinsames Zeilenmenü als eigene Komponente unter `components/edit/`
- Fokusführung als Composable, falls sie über eine Zeile hinausreicht
- `Edit.vue` (518 Zeilen) und `SectionCard.vue` (340 Zeilen) sollen nicht wachsen

## Nicht in diesem Auftrag
- Abschnitte aufteilen, umbenennen, löschen, Regeln 1–3, eindeutige Namen (U.19)
- „Zutatenliste einfügen“ mit Zerlegung (Idee)
- Anlegen erst beim Speichern, leerer Zustand neuer Rezepte über den Hinweis aus 7 hinaus (7.1)
- Mengenspannen („2–3 Eier“): Modelländerung, nicht vorgesehen

## Entscheidungen, die ich treffe
- keine (D5–D7, R-13 entschieden). Die Verarbeitung (`processing`) liegt im ⋯-Menü wie die Notiz, als Zusatzzeile; das ist meine Vorgabe aus Konzept 4.2 sinngemäß.

## Fallstricke
- **Speichern ist abgesichert** (W.38, W.40): `IncompleteRecipeError`, 422 beim Leeren. Leere Zeilen werden im Editor verworfen, nicht erst in `recipeToPayload`, sonst bleibt `isDirty` wahr (Konzept 4.2).
- **Entwurf und Verlauf (U.5):** Löschen mit Rückgängig, ↶ ↷ und Entwurf müssen zusammenpassen. Ein gelöschter und wiederhergestellter Eintrag steht an derselben Stelle.
- **`amounts` hat mehrere Einträge** (`amounts[1…]`). Die Zeile zeigt den ersten; weitere dürfen beim Bearbeiten nicht verloren gehen.
- **Fokus und iOS-Tastatur:** Die Tastatur darf zwischen den Feldern nicht zuklappen; das lässt sich nur am Gerät prüfen (Konzept 9 Nr. 3). Im Bericht für meine Sichtprüfung nennen.
- **Screenshot-Szenarien:** W.49 teilt `scenarios.ts` in Themendateien auf. Ist W.49 gemergt, gehören die neuen Szenarien nach `scenarios/editor.ts`; sonst unten anhängen, den Konflikt löst der Master.
- **Testreihenfolge:** Specs setzen ihren Zustand selbst zurück; W.48 schaltet die zufällige Reihenfolge dauerhaft ein.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Zutatzeile, Schrittzeile, ⋯-Menü, Löschen mit Rückgängig und Mengen-Parser nach Konzept 4.2
- keine roten Papierkörbe mehr in den Zeilen
- leere Zeilen verworfen, Hinweis beim leeren Rezept
- `processing` im Editor bearbeitbar
- Tests und Screenshots wie oben; Liste der Geräteprüfungen im Bericht
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
