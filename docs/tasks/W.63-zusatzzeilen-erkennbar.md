# Auftrag W.63: Zusatzzeilen im Editor als Notiz bzw. Verarbeitung erkennbar

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt W.63 · Basis: `main@d296338` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Notiz und Verarbeitung unter einem Schritt bzw. einer Zutat sind im Editor auf einen Blick als solche erkennbar, auch wenn sie ausgefüllt sind. Lange Notizen sind ganz lesbar.

Heute kennzeichnet sie nur ein graues `↳`, das Feld beginnt bündig mit der Schrittnummer. Sobald Text drinsteht, verschwindet der Platzhalter und damit jede Kennzeichnung. Das Notizfeld bleibt einzeilig, zeigt Scrollpfeile und schneidet den Text ab.

## Erst lesen
1. `frontend/src/components/edit/editRows.css` (`.row-extra*`)
2. `frontend/src/components/edit/StepRow.vue`, `IngredientRow.vue` (Notiz, Verarbeitung, `useTextareaAutosize` am Schrittfeld als Muster)
3. `frontend/src/components/recipe/display/ItemNotes.vue` (Darstellung der Notiz in der Ansicht)
4. `docs/plans/konzept-editor.md` (Glossar, D6/E-Punkte zu Zeilen) und `docs/DEVELOPMENT-GUIDELINES.md`
5. Rule `.claude/rules/screenshots.md`, Szenario `frontend/scripts/shots/scenarios/editor.ts`

## Auftrag
Gestaltung **Option A** (PO 2026-11-24):

```
3  [Zum Schluss mit Salz, Chili- und Kurkumapulver abschmecken.] ⋯
   ┃ 🗨 NOTIZ                                                   ✕
   ┃ [Die Suppe schmeckt am nächsten Tag doppelt so gut. Dazu
   ┃  passen Garnelenspieße (dann ist das Rezept allerdings nicht
   ┃  mehr vegan).]
```

1. **Sichtbare Beschriftung über dem Feld:**
   - „Notiz“ mit `bi-chat-left-text` bzw. „Verarbeitung“ ohne Symbol oder mit einem passenden Symbol aus `bootstrap-icons`. Vorhanden sind z. B. `scissors` und `fork-knife`. Die Wahl im Bericht begründen.
   - Kleine Schrift wie die Abschnittsköpfe „ZUTATEN“/„SCHRITTE“ oder `--font-size-sm`, gedämpfte Farbe.
   - Das `✕` steht in der Beschriftungszeile oder rechts neben dem Feld, je nachdem, was am iPhone besser passt.
   - Die Beschriftung ist das sichtbare `<label>` des Feldes, `visually-hidden` entfällt.
2. **Einrückung und Verbindung:**
   - Der Block steht bündig unter dem Eingabefeld des Schritts. Bei der Zutat steht er unter der Zeile ab der Mengenspalte oder dem Namensfeld; das legt der Umsetzer fest.
   - Eine senkrechte Linie links (2–3 px, Token-Farbe) verbindet ihn mit der Zeile. `↳` entfällt.
3. **Feld:**
   - Schrift und Farbe wie `ItemNotes` in der Ansicht (`--font-size-sm`, gedämpft), aber gut lesbar im Dunkelmodus.
   - Notizen wachsen mit dem Text mit (`useTextareaAutosize`), ohne Scrollbalken; ebenso die Notiz bei der Zutat.
   - Die Verarbeitung bleibt einzeilig (`input`).
4. **Gleiches Muster** für alle drei Zusatzzeilen: Notiz am Schritt, Notiz an der Zutat, Verarbeitung. Gemeinsame Teile kommen in `editRows.css` oder eine kleine Komponente (z. B. `RowExtra.vue`), wenn das Duplikate spart.
5. **Breiten:**
   - 375 px (iPhone): keine horizontale Rollbalken, Beschriftung und `✕` nicht umgebrochen.
   - ab 768 px mit Ziehgriffen: Die Einrückung passt zu den Griffen.
   - Hell- und Dunkelmodus.
6. **Tests:**
   - Specs von `StepRow` und `IngredientRow` bzw. `RowExtra` prüfen:
     - Beschriftung sichtbar und mit dem Feld verbunden (`getByLabelText`)
     - `✕` entfernt
     - Fokus nach dem Hinzufügen
     - Notiz wächst (Autosize angebunden)
   - Bestehende Specs bleiben grün; Selektoren auf `visually-hidden`-Labels anpassen.
7. **Screenshots:**
   - Szenario `editor` um ein Rezept mit langer Schritt-Notiz, Zutat-Notiz und Verarbeitung ergänzen.
   - Aufnahmen bei 375 px und Desktop, hell und dunkel.
   - Vorher/Nachher im Bericht.
8. **Doku:** Glossar oder Konzept Editor nachziehen, falls dort `↳` oder die Darstellung beschrieben ist.

## Nicht in diesem Auftrag
- Darstellung der Notizen in der Rezeptansicht
- Mehrere Notizen je Eintrag in der Oberfläche (die Daten sind eine Liste, der Editor zeigt sie zeilenweise in einem Feld; bleibt so)
- Zeitanzeige in der Ansicht (eigener Punkt)

## Entscheidungen, die ich treffe
- keine. Option A ist entschieden, das Symbol für die Verarbeitung wählt der Umsetzer.

## Fallstricke
- **Autosize mit `textList`/`join("\n")`:** Der Wert entsteht aus der Liste, `useTextareaAutosize` braucht eine reaktive Quelle (`input`), nicht nur das Element. Muster am Schrittfeld.
- **Leere Notiz direkt nach „Notiz hinzufügen“** (`[""]`): Die Beschriftung erscheint sofort, das Feld hat den Fokus.
- **Ziehen und Ablegen** (Sortable, ab 768 px): Der Zusatzblock gehört zur Zeile und wandert mit; Ghost-Darstellung prüfen.
- **Kontrast:** Gedämpfte Farbe im Feld muss im Dunkelmodus lesbar bleiben (Screenshot).
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Notiz und Verarbeitung sind mit und ohne Inhalt sichtbar beschriftet und optisch der Zeile zugeordnet
- Lange Notizen vollständig sichtbar, ohne Scrollbalken
- Screenshots 375 px und Desktop, hell und dunkel, im Bericht
- Verifikation gemäß Projekt-CLAUDE.md (Frontend) und `npm run shots -- editor`
