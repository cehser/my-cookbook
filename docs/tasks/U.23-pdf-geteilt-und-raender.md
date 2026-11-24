# Auftrag U.23: PDF in geteilten Rezepten, Ränder der Eingabefelder

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkte U.23, U.24 · Basis: `main@de3d734` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- **PDF:** Wer ein geteiltes Rezept über einen Link öffnet (`/s/:token`, ohne Anmeldung), kann es als PDF teilen oder herunterladen, genauso wie in der Rezeptansicht (10.1).
- **Ränder:** Die Ränder aller Eingabefelder erreichen gegen ihre Fläche mindestens 3:1 (WCAG 1.4.11), in hell und dunkel.

## Erst lesen
1. Berichte 10.1 (`useRecipePdf`, `RecipePdfSheet`, Nachladen, Teilen als eigener Tipp) und U.10 (Tokens, Kontrasttabelle, Folgepunkt Ränder 1,34:1)
2. `views/SharedRecipe.vue` (kein Menü, kein Store), `views/Recipe.vue` (Menüeintrag „Als PDF teilen“)
3. `src/assets/bootstrap-theme.css`, Token-CSS, `docs/DEVELOPMENT-GUIDELINES.md` (Farben, Kontraste)

## Auftrag
### U.23 PDF in geteilten Rezepten
1. Ein sichtbarer Knopf „Als PDF teilen“ in `SharedRecipe.vue`, z. B. im Kopf oder am Ende neben der Quelle; der Ort folgt dem bestehenden Layout und wird begründet. Er nutzt dasselbe Sheet und denselben Ablauf wie die Rezeptansicht.
2. Das geteilte Rezept hat keinen Store und keine Sitzung. Der PDF-Ablauf darf beides nicht voraussetzen: keine Portionen-Umrechnung aus dem Store, Bild über die öffentliche Bild-URL des geteilten Rezepts.
3. Prüfen, ob die öffentliche Bild-URL ohne Anmeldung ladbar ist (CORS bzw. gleiche Origin). Wenn nicht, PDF ohne Bild mit dem Hinweis aus 10.1.
4. **Tests:**
   - Knopf vorhanden
   - Erzeugung ohne Store und ohne Sitzung
   - Bild ladbar bzw. nicht ladbar
   - Teilen bzw. Download

### U.24 Ränder der Eingabefelder
5. Ein Token für Ränder mit ≥ 3:1 gegen die Feldfläche, in hell und dunkel (z. B. `--color-border-strong`, die Farbe der Umrissknöpfe aus U.10).
6. **Anwenden** auf alle Eingaben über die zentrale Bootstrap-Abbildung, nicht je Komponente: `.form-control`, `.form-select`, Checkboxen, Suchfeld, Editor-Felder, Felder in Sheets.
7. **Fokus und Fehler:** Der Fokusring bleibt erkennbar unterscheidbar vom Ruhezustand. Rote Fehlerränder (Menge, Zeit) bleiben unterscheidbar.
8. Die Kontrasttabelle in den Guidelines ergänzen.
9. **Screenshots** per `npm run shots`, hell und dunkel: Editor-Zeilen, Suche, KI-Import-Text, Verwaltung „Max. Laufzeit“.

## Ablage
- U.23: `SharedRecipe.vue` und ggf. kleine Anpassung in `useRecipePdf` für Kontexte ohne Store
- U.24: Token-CSS bzw. `bootstrap-theme.css`

## Nicht in diesem Auftrag
- PDF-Layout ändern
- weitere Farbänderungen

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **`useRecipePdf` hängt vermutlich am Store** (Portionen, `listOnly`). Für das geteilte Rezept eine Variante ohne Store, ohne den Pfad der Rezeptansicht zu verändern.
- **Service Worker:** Die PDF-Chunks werden beim ersten Gebrauch geladen. Für anonyme Besucher gilt dasselbe; dazu ist nichts nötig, aber prüfen, dass `/s/:token` den SW nicht braucht.
- **W.50 läuft parallel** (Admin-Schutz, Store-Aufräumen). Keine Überschneidung erwartet.
- **Testreihenfolge:** zufällig, dauerhaft an (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- PDF aus dem geteilten Rezept, ohne Anmeldung, mit Tests
- Ränder ≥ 3:1 hell und dunkel, Tabelle ergänzt, Screenshots
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
