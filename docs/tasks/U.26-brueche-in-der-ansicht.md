# Auftrag U.26: Brüche in der Rezeptansicht

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt U.26 · Basis: `main@0765a95` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Mengen wie 0,5 oder 1,25 zeigen Rezeptansicht und PDF als ½ bzw. 1¼, auch nach dem Umrechnen der Portionen. Mengen, die keinem gängigen Bruch entsprechen, bleiben Dezimalzahlen.

## Erst lesen
1. `docs/IDEAS.md` Idee 5, `docs/plans/konzept-editor.md` (E-04, Mengen-Parser)
2. `frontend/src/js/quantity.ts` (`formatScaledAmount`, `formatQuantity`, Parser mit Bruchzeichen) und `quantity.spec.ts`
3. Aufrufer: `components/recipe/display/IngredientsSection.vue`, `js/recipePdf.ts`
4. Rule `frontend.md`, Absatz „PDF-Export“ (gleiche Helfer für Ansicht und PDF)

## Auftrag
1. **Anzeige als Bruch** in `formatScaledAmount`, damit Ansicht und PDF gleich bleiben:
   - Brüche: ½, ⅓, ⅔, ¼, ¾. Ganze Zahl plus Bruch ohne Leerzeichen („1½“).
   - Toleranz für Rundung nach dem Umrechnen, z. B. ±0,02. Wert begründen.
   - Alles andere als Dezimalzahl wie heute (`de-DE`, max. 2 Nachkommastellen).
2. **Ausnahmen:** Werte ab einer Grenze (z. B. ≥ 10) bleiben dezimal („12,5 g“ statt „12½ g“). Die Grenze begründen.
3. **Editor unverändert:** `formatQuantity` (Mengenfelder) zeigt weiter Dezimalzahlen. Der Parser liest Brüche bereits.
4. **Barrierefreiheit:** Screenreader lesen „½“ uneinheitlich. Prüfen, ob ein `aria-label` mit der Dezimalzahl nötig ist, und das Ergebnis begründen.
5. **PDF-Schrift:** Prüfen, ob die eingebettete Inter (`assets/fonts/Inter-*.ttf`) die Zeichen ½ ⅓ ⅔ ¼ ¾ enthält. Fehlt eines, im PDF dezimal ausgeben (Option an der Funktion) und im Bericht nennen.
6. **Tests:**
   - `quantity.spec.ts`: die Brüche, ganze Zahl plus Bruch, Toleranz nach dem Umrechnen (z. B. 1 Menge bei 3 Portionen → ⅓)
   - Werte daneben und Werte über der Grenze bleiben dezimal
   - `null`/leer
   - Je ein Test in Ansicht und PDF
7. **Screenshots** per `npm run shots`, iPhone hell: Zutatenliste mit Brüchen, original und umgerechnet.
8. **Doku:** Rule `frontend.md` (Mengen in der Anzeige), IDEAS Idee 5 als „→ U.26“ markieren.

## Ablage
- `js/quantity.ts` (Formatierung), keine neue Datei nötig

## Nicht in diesem Auftrag
- Einheiten umrechnen (g ↔ kg), Mengen im Editor als Bruch anzeigen
- Brüche im Einkaufslisten-Export (5.1)

## Entscheidungen, die ich treffe
- keine. Vorgegeben sind die Bruchmenge (½ ⅓ ⅔ ¼ ¾, ohne Achtel), die Schreibweise „1½“ und „dezimal ab Grenze“. Was sich daran beim Umsetzen als falsch erweist, steht im Bericht.

## Fallstricke
- **Ansicht und PDF teilen sich die Helfer** (Rule „PDF-Export“). Nie nur eine Seite ändern.
- **Fließkomma:** 1/3 × 3 Portionen ergibt nicht exakt 1. Erst auf ganze Zahl bzw. Bruch prüfen, dann formatieren.
- **U.22 läuft parallel** (`recipeStore.ts`, `Recipe.vue`); keine Überschneidung erwartet.
- **Testreihenfolge:** zufällig, dauerhaft an (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Brüche in Ansicht und PDF, auch nach dem Umrechnen; sonst dezimal wie bisher
- Editor unverändert
- Tests und Screenshots wie oben
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
