# Auftrag U.19: Editor – Abschnitte nur bei Bedarf

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.19 · Basis: `main@042ccee` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Ein Rezept ohne Abschnitte zeigt im Editor zwei schlichte Listen „Zutaten“ und „Schritte“, ohne Kartenrahmen. Wer gliedern will, findet „In Abschnitte aufteilen …“. Das legt benannte Abschnitte an, nie einen zweiten unbenannten. Jeder Abschnitt hat ein ⋯-Menü mit Umbenennen, Verschieben und Löschen. Löschen fragt, ob der Inhalt übernommen oder mitgelöscht wird, danach gibt es Rückgängig.

Damit sind behoben:
- **E-12:** verwaiste Einträge im Editor unsichtbar
- **E-13:** doppelte Abschnittsnamen; beim lokalen Test des PO am 2026-11-23 erschien ein neuer Abschnitt als Kopie des unbenannten
- **E-06:** Abschnitt löschen ohne Rückfrage

Datenmodell und Format bleiben unverändert.

## Erst lesen
1. `docs/plans/konzept-editor.md`:
   - 3: Datenmodell, Regeln 1–3, Reihenfolge D15 „vorne“
   - 4.1: Option B mit Ablauf
   - Skizzen 5.2 (mit Abschnitten), Abschnittsmenü und Aufteilen-Sheet in 5.x
   - 7: D2 B, D3, D4, D15
   - 8.1: Vermerk „U.6 umgesetzt“
2. `docs/plans/ux-audit.md` E-06; neue Befunde E-12 und E-13 in Konzept 2.2
3. `docs/tasks/U.6.bericht.md`: Zeilen, `RowMenu`, `useRowList` (Zeilenschlüssel), `useRowDelete` (Rückgängig-Muster), „In Abschnitt …“
4. Code:
   - `components/edit/SectionCard.vue`, `composables/useSectionEditor.ts`
   - `js/recipeSections.ts` (`effectiveSections`)
   - `views/Edit.vue` (Laden, Schnappschuss für `isDirty`)
5. `.claude/rules/frontend.md`: Editor-Absätze, Overlays

## Auftrag
1. **Regel 1, beim Laden normalisieren** (E-12, D15):
   - Abschnittsnamen, die in Zutaten oder Schritten vorkommen, aber in `sections` fehlen, werden aufgenommen.
   - Sie stehen vorne, in der Reihenfolge ihres ersten Auftretens, wie `effectiveSections` es heute schon zeigt.
   - Das passiert vor dem Schnappschuss für `isDirty`; das Rezept gilt dadurch nicht als geändert.
   - Gilt auch für KI-Import, Entwurf und Duplikat.
2. **Regel 2, eindeutige Namen** (E-13, D3):
   - Umbenennen auf einen vorhandenen Namen wird mit Hinweis abgelehnt.
   - Neue Abschnitte bekommen ihren Namen beim Anlegen, nie `""` neben einem anderen `""`.
   - Leere Namen sind nur für den einen unbenannten Abschnitt erlaubt (Regel 3).
3. **Regel 3, ein unbenannter Abschnitt bleibt erlaubt** (Altbestand, KI-Import): Mit mehreren Abschnitten zeigt der Editor ihn als „Ohne Überschrift“, die Rezeptansicht wie bisher ohne Überschrift.
4. **Ohne Abschnitte** (D2 B):
   - zwei schlichte Listen „Zutaten“ und „Schritte“ ohne Kartenrahmen
   - darunter ein dezenter Eintrag „In Abschnitte aufteilen …“
   - Das Sheet fragt zwei Namen ab, „Bisheriger Teil heißt“ und „Neuer Abschnitt“; beide Pflicht und verschieden.
5. **Mit Abschnitten:**
   - Überschrift mit ⋯-Menü (`AppMenu`): Umbenennen (Sheet oder Inline mit Regel 2), Nach oben, Nach unten, Löschen
   - Dazu „+ Abschnitt“ am Ende, mit Namensabfrage.
   - Bleibt nur ein Abschnitt übrig, wird er wieder unbenannt, und die Gliederung verschwindet. Vorher fragen, wenn er einen Namen hatte? Das entscheidest du nach Konzept 4.1 und begründest es im Bericht.
6. **Löschen** (D4, E-06):
   - Ein Sheet bietet „Inhalt in ‚<anderer Abschnitt>‘ übernehmen“ (Zielwahl bei mehreren) oder „Abschnitt mit N Zutaten und M Schritten löschen“.
   - Danach Toast mit Rückgängig, nach dem Muster von `useRowDelete` (U.6). Abschnitt und Einträge kommen an ihre alte Stelle zurück.
7. **Zeilenmenü „In Abschnitt …“** (U.6) nutzt die normalisierten, eindeutigen Namen.
8. **Abschnittskopf:** Der alte Kopf (Griff, Pfeile, 🗑, `InlineEditField`) wird ersetzt. Griffe zum Ziehen ganzer Abschnitte gibt es nur ab 768 px oder gar nicht; Nach oben und Nach unten im Menü genügen.
9. **Tests:**
   - Normalisierung: verwaiste Einträge vorne, ohne `isDirty`
   - Umbenennen auf einen vorhandenen Namen wird abgelehnt
   - Aufteilen legt zwei benannte Abschnitte an
   - „+ Abschnitt“ verlangt einen Namen
   - Löschen mit Übernehmen bzw. Mitlöschen, jeweils mit Rückgängig
   - der letzte Abschnitt wird unbenannt
   - der Fall aus dem PO-Test (neuer Abschnitt neben unbenanntem) zeigt keine Kopie mehr
   - Speichern und Laden ohne Datenverlust: Einträge bleiben in ihrem Abschnitt
10. **Screenshots** per `npm run shots` in `scenarios/editor.ts`, iPhone hell und dunkel:
    - Rezept ohne Abschnitte (schlichte Listen)
    - Aufteilen-Sheet
    - Rezept mit zwei Abschnitten und offenem Abschnittsmenü
    - Lösch-Sheet
11. **Doku:**
    - Rule `frontend.md`: Abschnitte, Regeln 1–3
    - Konzept 8.1: „U.19 umgesetzt“, E-12 und E-13 erledigt

## Ablage
- `SectionCard.vue` (320 Zeilen) und `useSectionEditor.ts`
- Normalisierung als reine Funktion in `js/recipeSections.ts` oder `js/recipeRows.ts`
- Sheets für Aufteilen, Umbenennen und Löschen als eigene Komponenten unter `components/edit/`
- `Edit.vue` soll nicht wachsen

## Nicht in diesem Auftrag
- Abschnitts-IDs oder eine Modelländerung (Konzept 3, verworfen)
- Rezeptansicht ändern (sie verträgt alles über `effectiveSections`)
- Anlegen erst beim Speichern (7.1)
- Zutatzeilen (U.6, erledigt)

## Entscheidungen, die ich treffe
- keine (D2 B, D3, D4, D15 entschieden). Ob beim Zurückfallen auf einen Abschnitt nachgefragt wird, entscheidest du begründet (Auftrag 5).

## Fallstricke
- **Zuordnung über den Namen:** Umbenennen muss `section` an allen Zutaten und Schritten mitziehen, und zwar nur an denen dieses Abschnitts. Das ist mit eindeutigen Namen sicher, vorher nicht (E-13).
- **Verlauf und Entwurf (U.5/U.6):** Aufteilen, Umbenennen, Verschieben und Löschen sind je ein Schritt im Verlauf (↶ ↷). Das Rückgängig im Toast schließt, wenn das Rezept ersetzt wird; das Muster aus U.6 übernehmen.
- **Normalisierung und `isDirty`:** Sie gehört vor den Schnappschuss, sonst gilt jedes Altrezept beim Öffnen als geändert und die Rückfrage beim Verlassen erscheint ohne Grund.
- **Speichern ist abgesichert** (W.38, W.40, U.6): Leere Zeilen werden verworfen, ein leeres Rezept ist gesperrt. Löschen eines Abschnitts kann das Rezept leeren und muss dann in diese Sperre laufen.
- **U.20 läuft parallel** und ändert `MoreDetails.vue`, das Datenformat der Zeiten und `recipeTime`. Keine Überschneidung mit den Abschnitten erwartet. Ist U.20 vorher gemergt, `main` hereinholen.
- **Testreihenfolge:** Specs setzen ihren Zustand selbst zurück; die zufällige Reihenfolge ist dauerhaft an (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Regeln 1–3 umgesetzt; der Fall aus dem PO-Test ist behoben
- ohne Abschnitte schlichte Listen mit „In Abschnitte aufteilen …“
- mit Abschnitten Menü mit Umbenennen, Verschieben und Löschen samt Wahl und Rückgängig
- Tests und Screenshots wie oben
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
