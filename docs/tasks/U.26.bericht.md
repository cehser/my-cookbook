# Bericht U.26: Brüche in der Rezeptansicht

> Branch `U.26-brueche-in-der-ansicht` · Basis `0765a95` (Worktree ab `a5096d4`) · Stand siehe Commits · 2026-11-24 · Dauer: 09:41 – 09:53 (12 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Rezeptansicht und PDF zeigen Mengen unter 10 als ½ ⅓ ⅔ ¼ ¾ bzw. „1½“, auch nach dem Umrechnen der Portionen (z. B. 1 EL bei 3 → 4 Portionen: „1⅓ EL“). Alles andere bleibt wie bisher dezimal (zwei signifikante Stellen, `de-DE`). Screenreader hören bei Brüchen die Dezimalzahl. Der Editor ist unverändert.

## Commits
- `e26d069` feat(frontend): Mengen als Bruch in Rezeptansicht und PDF
- `2987dad` test(frontend): Screenshot-Szenarien für Brüche in der Zutatenliste
- `889700e` docs(frontend): Rule zu Mengen in der Anzeige, Idee 5 → U.26
- (dieser Bericht) docs: Bericht U.26

## Umsetzung und Begründungen
- **Ort:** nur `formatScaledAmount` in `js/quantity.ts`; `IngredientsSection` und `recipePdf` rufen sie wie bisher auf (Rule „PDF-Export“). Neue Option `{ fractions: false }` liefert die alte Dezimalausgabe.
- **Ablauf:** Wert = Menge × Faktor, **vor** dem Runden prüfen: Ganzteil abtrennen, Rest ≤ 0,02 → ganze Zahl, Rest ≥ 0,98 → nächste ganze Zahl, Rest innerhalb ±0,02 an ¼ ⅓ ½ ⅔ ¾ → Bruch. 0 und Werte knapp über 0 (z. B. 0,01) bleiben dezimal.
- **Toleranz 0,02:** Gespeicherte Drittel („0,33“, „0,667“) weichen nach Umrechnen bis Faktor 6 höchstens 0,02 ab (0,33 × 6 = 1,98 → „2“). Die nächsten Nachbarn (¼/⅓) liegen 0,083 auseinander, also eindeutig. Runde Dezimalwerte 0,2/0,3/0,4/0,6/0,7/0,8 liegen ≥ 0,033 von jedem Bruch entfernt und bleiben dezimal. Nebenwirkung: 0,35 und 0,65 werden zu ⅓ bzw. ⅔ (5 % Abweichung), 0,99 zu „1“ (vorher „0,99“).
- **Grenze 10:** Die Anzeige rundet auf zwei signifikante Stellen; ab 10 gibt es damit keine Nachkommastellen mehr (12,5 → „13“). Ein Bruch wäre dort genauer als jede andere Menge der Liste; zudem sind Werte ab 10 meist g/ml. Hinweis: Das Beispiel im Auftrag („12,5 g“) zeigt die App schon vor U.26 als „13 g“.
- **Barrierefreiheit:** Kein `aria-label`: Am `span` (Rolle `generic`) ist Benennen laut ARIA 1.2 unzulässig und wird uneinheitlich gelesen. Stattdessen Bruch `aria-hidden="true"` und daneben die Dezimalzahl als `visually-hidden`. Begründung: Laut einer Zeichentabelle von Macmillan Learning (Tests 2022/23) lesen NVDA mit eSpeak NG und VoiceOver unter iOS 16 „½“ als „one half“. Zu ⅓/⅔ gibt es keine Angabe. Ein einzelner Bericht im Apple-Forum meldet, dass VoiceOver unter iOS 27 Bruchzeichen auslässt (unbestätigt). Die Dezimalzahl („1,5“, „0,33“) lesen alle zuverlässig. Am Gerät nicht geprüft.
- **PDF-Schrift:** Mit fontkit (aus `node_modules`, Skript nur im Scratchpad) geprüft: `Inter-Regular.ttf` und `Inter-Bold.ttf` enthalten ½ ⅓ ⅔ ¼ ¾. Das PDF braucht keinen Rückfall und nutzt die Brüche direkt (Menge im PDF ist fett → Bold).

## Verifikation
- `npm run lint:check` → sauber (16 s)
- `npm run typecheck` → sauber (14 s)
- `npm test` → 1088 bestanden, 0 fehlgeschlagen (Vitest 28–29 s; Seed des letzten Laufs `1795510304801`)
- `npm run build` → erfolgreich (9 s)
- Sichtprüfung: `npm run shots`, iPhone hell, Zutaten-Sheet original (3 Portionen) und auf 4 umgerechnet: `docs/plans/u26-brueche/iphone-hell-rezept-brueche.png`, `…-rezept-brueche-umgerechnet.png`. Bruchzeichen in Ansicht-Schrift sauber, Ausrichtung unauffällig.
- Prüfzeit: ~2 min; größter Posten: Vitest-Suite
- Tests: +39 / −0 (`quantity.spec.ts` +37: Brüche, ganze Zahl plus Bruch, Toleranz nach Umrechnen inkl. 1 × ⅓ und 0,33 × 6, Werte daneben, ab 10, `fractions: false`, `null`/`undefined`/`NaN`/`Infinity`; `recipePdf.spec.ts` +1; `RecipeDisplay.spec.ts` +1). Ein bestehender PDF-Test erwartet jetzt „1½ TL“ statt „1,5 TL“. Suite vorher nicht gemessen, nachher 28–29 s; langsamste: `EditNew.spec.ts` > „Foto entfernen liegt ebenso im Entwurf“ 1,1 s (unverändert, nicht berührt)
- Prüfskripte: nur Scratchpad (Glyphenprüfung)

## Struktur und Doku
- Gewachsene Dateien, neue Module, bewusste Duplikate: keine; `quantity.ts` +55 Zeilen
- Berührte Aussagen in CLAUDE.md, Rules: nachgetragen in `.claude/rules/frontend.md` (neuer Absatz „Mengen in der Anzeige“, Verweis im Absatz „PDF-Export“)

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Basis: Zwischen `0765a95` und HEAD liegt außer `docs(roadmap)` der Merge von U.22 (vom Master gemergt). Keine Überschneidung mit den hier berührten Dateien außer `.claude/rules/frontend.md` (andere Absätze). Nicht angehalten, nur gemeldet.
- PDF-Option „dezimal bei fehlender Glyphe“ nicht nötig (alle Zeichen vorhanden). Die Option `fractions: false` gibt es trotzdem; sie dient der Screenreader-Dezimalzahl.
- Barrierefreiheit über `visually-hidden` statt `aria-label` (Begründung oben).

## Nachgetragen in Specs/Plänen
- `docs/IDEAS.md`: Idee 5 als „→ U.26“ mit Verweis auf diesen Bericht

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- Ganze Stückzahlen ohne Einheit (Eier) zeigen umgerechnet „2⅔“, vorher „2,7“. Sinnvoller wäre Aufrunden auf ganze Stück; fachliche Entscheidung, ggf. eigener Punkt (XS–S).
- Screenreader-Verhalten am Gerät (VoiceOver iOS, TalkBack) prüfen, falls die Dezimalzahl als Ersatz nicht gewünscht ist (Gerätetest-Liste).

## Status je Roadmap-Punkt
- `U.26` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.26 Brüche in Rezeptansicht und PDF (½ ⅓ ⅔ ¼ ¾ unter 10, ±0,02, Screenreader dezimal) · 2026-11-24 · <merge-sha>`
