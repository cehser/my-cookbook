# Bericht U.21: Info-Dialog abschaffen

> Branch `U.21-info-dialog-abschaffen` · Basis `d7b4ef2` (HEAD-Basis `8df4c08`, nur `docs(roadmap)`) · Stand `79ed5ce` · 2026-11-23 · Dauer: 21:57 – 22:10 (13 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Die Rezeptansicht zeigt ihre Zusatzangaben ohne Fenster. Die Infozeile unter dem Titel nennt mit Gesamtzeit nur diese, sonst alle vorhandenen Einzelzeiten mit Kurzbezeichnung („Backen 45 Min.“), dazu Portionen und Schwierigkeit. Autor und Quelle stehen klein als Fußzeile unter der Zubereitung („Quelle: chefkoch.de · Autor: Oma Erna“). ⓘ-Knopf und `MetadataOverlay` sind entfernt. Das gilt in Rezeptansicht, geteiltem Rezept und Editor-Vorschau, weil alle drei `RecipeDisplay` nutzen (`Recipe.vue`, `SharedRecipe.vue`, `Edit.vue` unverändert, dort hing kein Prop oder Event am ⓘ).

## Commits
- `f5c31ff` feat(frontend): Info-Dialog durch Infozeile und Fußzeile ersetzen
- `00e18a6` test(frontend): Shots für Infozeile und Fußzeile statt Info-Sheet
- `79ed5ce` docs(frontend): Rule Rezeptinhalt auf Infozeile und Fußzeile umstellen
- (dieser Bericht) docs: Bericht U.21

## Verifikation
- `npm run lint:check` → grün (18,7 s)
- `npm run typecheck` → grün (15,0 s)
- `npm test` → 67 Dateien, 846 Tests grün, Seed `1795468141011`, Duration 17,57 s
- `npm run build` → grün (built in 1,23 s, gesamt 7,6 s)
- Sichtprüfung: Shots iPhone hell/dunkel in `docs/plans/info-dialog/`:
  - `iphone-{hell,dunkel}-rezept-nur-backzeit.png`: Infozeile „Backen 45 Min. · 12 Stück · Einfach“, kein ⓘ, rechts kein Freiraum mehr für den Knopf
  - `iphone-{hell,dunkel}-rezept-fusszeile.png`: ans Ende gescrollt, Fußzeile mit Trennlinie über der Zutatenleiste
  - `iphone-{hell,dunkel}-rezept-notizen-auf.png`: Infozeile mit Gesamtzeit (3 Std. 30 Min.), ohne Einzelzeiten
  - Umbruch: Mit allen drei Einzelzeiten (temporäres Szenario, nicht committet, 390 pt) bricht die Zeile zwischen den Einträgen um; die längste erste Zeile endet bei ~335 px, passt also auch in die 343 px Inhaltsbreite bei 375 pt. 375 pt selbst ist nicht im Harness (nur 390 × 844), daher dort nicht fotografiert.
- Prüfzeit: ~1 min; größter Posten: Tests
- Tests: +10 / −2 (weg: ⓘ öffnet Dialog samt Fokus-Rückgabe, Einzelzeiten im Dialog; neu: kein ⓘ/kein Dialog, Infozeile mit Gesamtzeit, ohne Gesamtzeit mit Einzelzeiten, ganz ohne Zeiten, Fußzeile mit Link an zwei Breiten inkl. Lage nach dem letzten Schritt, nur Autor, Buch und Buch + Link, kein Link für `javascript:`, ohne beides keine Fußzeile). Suite vorher nicht gemessen, nachher 17,57 s; langsamste: `useToast.spec.ts › zeigt die Meldung an und blendet sie nach 5 s aus` 0,98 s (unberührt)
- Prüfskripte: nur Scratchpad

## Struktur und Doku
- Neues Modul: `components/recipe/display/RecipeSource.vue` (57 Zeilen). `RecipeDisplay.vue` 303 → 289 Zeilen, `RecipeHeader.vue` −69 (Knopf samt CSS), `MetadataOverlay.vue` (126) gelöscht.
- Rule `.claude/rules/frontend.md`, Absatz „Rezeptinhalt“: Infozeile/Fußzeile statt Info-Sheet nachgetragen, dazu die Falle mit Vollseiten-Shots (feste Zutatenleiste).
- Historische Erwähnungen von `MetadataOverlay` in `docs/plans/ui-roadmap-2025-26.md`, `ux-audit.md` und alten Aufträgen/Berichten bleiben als Historie stehen.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- „`MetadataOverlay.vue` samt Spec“: Eine eigene Spec gab es nicht; die Dialog-Tests lagen in `RecipeDisplay.spec.ts` und sind dort ersetzt. `AppSheet`-Specs verweisen nicht auf das ⓘ.
- Fußzeile mit Trenner „ · “ wie im Auftragsbeispiel; Link-Text ist der Host ohne „www.“. Link nur für `http(s)`, andere Werte (etwa `javascript:`) erscheinen als Text – vorher hat der Dialog `source_url` ungeprüft als `href` gesetzt.
- Uhr-Icon nur vor der ersten Einzelzeit, die weiteren ohne Icon (sonst drei Uhren in einer Zeile).
- Shot `rezept-fusszeile` nicht als Vollseite: Dort bleibt die feste Zutatenleiste an der Viewport-Kante und deckt das Rezeptende ab; stattdessen `scrollTo` mit um einen Abschnitt verlängerter Lasagne (sonst hält Playwright die Fußzeile unter der Leiste für sichtbar und scrollt nicht). Die Infozeile mit Gesamtzeit zeigt deshalb `rezept-notizen-auf`.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- Linkfarbe der Fußzeile ist im hellen Theme Bootstrap-Blau, im dunklen Grün – gehört zu U.10 (Farben und Tokens).
- Echte Prüfung bei 375 pt: Harness kennt nur 390 × 844; ein Gerät „iphone-se“ (375 × 667) im Shot-Harness wäre XS, falls öfter gebraucht.

## Status je Roadmap-Punkt
- `U.21` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.21 Info-Dialog abschaffen: Zeiten in der Infozeile, Autor/Quelle als Fußzeile, ⓘ und MetadataOverlay entfallen · 2026-11-23 · 79ed5ce`
