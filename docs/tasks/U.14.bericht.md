# Bericht U.14: Karten, Tags und Seitenstruktur

> Branch `U.14-karten-und-tags` · Basis `2052ab8` (HEAD-Start `c9077ae`: W.49 gemergt, im Auftrag vorgesehen) · Stand siehe letzter Commit · 2026-11-23 · Dauer: 20:47 – 21:15 (28 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Auf den Rezeptkarten liegen Stern und ⋮ jetzt als eigene Knöpfe (44 × 44) außerhalb des Links. Das Kartenmenü ist ein `AppMenu`, das geöffnet über allen Karten und dem FAB liegt. Seine Einträge richten sich nach dem Recht des Nutzers. „Tags“ öffnet den `TagPicker`, jede Änderung geht sofort per `setRecipeTags` raus, und ein Fehler setzt die Tags zurück. Unter dem Raster bleibt Platz für das FAB, „Beispiel“ ist dort entfallen. Teilen öffnet nach „Erstellen“ das System-Teilen; ohne die API wird der Link kopiert, und Widerrufen fragt vorher nach. Jede Ansicht hat ein `<main>` (aus `App.vue`) und genau ein `h1`.

## Commits
- `a0e7e86` feat(frontend): Kartenmenü als AppMenu, Tags per TagPicker, Karte barrierefrei
- `c8793ef` feat(frontend): FAB ohne Beispiel, Platz unter dem Raster
- `7c8727b` feat(frontend): Teilen mit System-Teilen, Widerrufen mit Rückfrage
- `6accc83` feat(frontend): Seitenstruktur mit main und genau einem h1 je Ansicht
- `0712bd7` feat(frontend): Suche mit h1, Tag-Filter als Knöpfe
- `ebe7892` fix(frontend): AppMenu-Liste bleibt im Viewport
- `8c9abec` docs(frontend): Screenshots und Szenarien für Karten, Tags und Teilen
- `7a7274c` docs(frontend): Rule für Karten, Tags an der Karte, Teilen und Seitenstruktur

## Verifikation
- `npm run lint:check` → 0 Probleme (10,2 s)
- `npm run typecheck` → grün (10,1 s)
- `npm test` → 63 Dateien, 712 Tests grün (8,8 s; Vitest 7,1 s)
- `npm run build` → grün (7,1 s)
- Reihenfolge: 14 neue bzw. geänderte Specs mit `--sequence.shuffle`, Seeds 3, 42 und 1234 → je 168 Tests grün
- Sichtprüfung per `npm run shots`, iPhone hell und dunkel, unter `docs/plans/u14-karten/`:
  - [Home mit Karten und FAB](../plans/u14-karten/iphone-hell-home-karten.png), [FAB offen](../plans/u14-karten/iphone-hell-home-fab.png)
  - [Kartenmenü](../plans/u14-karten/iphone-dunkel-home-kartenmenue.png), [Tag-Sheet von der Karte](../plans/u14-karten/iphone-hell-home-tag-sheet.png)
  - [Teilen nach „Erstellen“](../plans/u14-karten/iphone-hell-rezept-teilen-erstellt.png)
  - Befund aus dem ersten Lauf: Das Menü einer Karte in der linken Spalte ragte links aus dem Bild. Behoben in `ebe7892`, neu fotografiert.
  - Das Teilen-Sheet des Systems lässt sich nicht fotografieren. Im headless Edge gibt es `navigator.share`, das Bild zeigt deshalb den Knopf „Teilen“ am Link.
- Prüfzeit: ~1 min für die Schlussverifikation; größter Posten: Lint und Typecheck
- Tests: 712 nach U.14. Neu sind `ShareManager.spec.ts` (6), `AppMenu.spec.ts` (3) und `ListViews.spec.ts` (4). Erweitert bzw. umgebaut wurden `RecipeCard.spec.ts` (7 → 13), `HomeView`, `App`, `Recipe`, `Edit`, `Profile`, `Administration`, `Callback`, `SharedRecipe` und `RecipeDisplay`. Die Suite vor U.14 habe ich nicht gemessen. Langsamste: `useToast > zeigt die Meldung an …` 0,42 s (Bestand), `EditLeave > Sheet bleibt während des Guards offen …` 0,15 s
- Prüfskripte: Szenarien wiederholbar in `frontend/scripts/shots/scenarios/home.ts` (neu, in `index.ts` eingetragen) und `rezept.ts` (`rezept-teilen-erstellt`)

## Struktur und Doku
- `RecipeCard.vue` ist von 591 auf 374 Zeilen geschrumpft (Inline-Tag-Editor, eigenes FAB-Menü und tote `quick-actions`-Styles entfallen). `ShareManager.vue` hat 256 Zeilen, davon gut 40 CSS.
- Duplikate entfernt: `allTags` in Karte und Suche → `collectTags`; `shareUrl` und die Widerrufen-Rückfrage stehen einmal in `api/shares.ts` bzw. `js/appendFeedback.ts` und werden auch in der Verwaltung genutzt.
- Ein eigenes Kartenmenü-Modul war nicht nötig: `AppMenu` direkt in der Karte, dazu ein `z-index` im offenen Zustand. `AppMenu` hält die Liste jetzt im Viewport. Das gilt app-weit, betrifft aber nur Menüs, die sonst hinausragen würden.
- Rule `.claude/rules/frontend.md`: neue Absätze „Rezeptkarten“, „Teilen“, „Seitenstruktur“, `AppMenu` um die Viewport-Verschiebung ergänzt, „Rechte“ angepasst. Die übrigen Aussagen stimmen noch.

## Mitgenommen
- `0712bd7` Suche: Tag-Filter als `button` mit `aria-pressed` und 44 pt statt `span` mit `@click`, Suchfeld mit `aria-label`, `collectTags` · XS. Das ist derselbe Befund wie H-06 an der Karte, in einer Ansicht, die der Auftrag nennt.
- `7c8727b` `shareUrl` und `revokeShareConfirmOptions` mit `AdminShares.vue` geteilt statt eine zweite Kopie anzulegen · XS
- `ebe7892` `AppMenu` im Viewport halten · XS. Ohne den Fix war die Abnahme „Kartenmenü ohne Überlappung“ in der linken Spalte nicht erfüllt.

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **Speichern je Änderung, ein PUT zur Zeit:** Jede Änderung im `TagPicker` geht sofort raus. Läuft noch ein PUT, wird die nächste Änderung gesammelt und danach mit dem letzten Stand gesendet, damit sich Antworten nicht überholen. Angezeigt wird sofort der gewünschte Stand; nach der letzten Antwort gilt wieder die Liste (Erfolg neu, Fehler alt, mit Meldung).
- **Tag-Chips an der Karte** bleiben reine Anzeige (`span` im Link, auf dem iPhone ohnehin ausgeblendet). Die anklickbaren Chips des alten Inline-Editors sind entfallen, im `TagPicker` sind sie `button`. Knöpfe im Link wären verschachtelte interaktive Elemente, genau der Befund aus H-06.
- **Teilen ohne Nutzergeste:** Lehnt `navigator.share` ab, aber nicht als Abbruch (iOS-Safari kann die Geste nach dem `await` auf die API verbraucht haben), erscheint der Hinweis „Zum Senden auf ‚Teilen‘ am Link tippen“. Dafür hat jeder Link einen eigenen Knopf „Teilen“ (bei vorhandener API), daneben „Kopieren“ und „Widerrufen“ mit Text statt nur Symbol.
- **Optik der Überschriften:** Die Ebenen sind neu, das Aussehen bleibt per Bootstrap-Klasse der alten Ebene (`class="h3"` usw.). Die Editor-Vorschau zeigt den Rezeptnamen als `h2` (neue Prop `titleTag`), damit der Editor bei offener Vorschau nur ein `h1` hat.

## Nachgetragen in Specs/Plänen
- nichts (Rule siehe oben)

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **R-15 (nur geprüft, nichts gebaut):** Das Kopfmenü der Rezeptansicht ist seit U.11 ein `AppMenu` mit `role="menu"`. Die Einträge sind 44 px hoch (`--action-btn-size`). „Duplizieren“ legt weiterhin sofort auf dem Server an; das gehört zu 7.1.
- **Am Gerät prüfen (iPhone-PWA):**
  - Öffnet „Erstellen“ das Teilen-Sheet, oder ist die Geste nach dem `await` verbraucht (dann Hinweis und Knopf am Link)?
  - Kartenmenü bei der letzten Reihe über dem FAB
  - Tag-Sheet mit Tastatur
- **H-07 Platzhalter ohne Bild im Dunkelmodus grell:** in den Screenshots gut sichtbar, nicht in diesem Auftrag · XS · Sonnet (gehört eher zu U.10)
- **Merge-Hinweis U.6:**
  - `SectionCard.vue`: hier nur `h6` → `h3` an zwei Stellen
  - `Edit.vue`: verborgenes `h1`, „Rezept-Inhalt“ als `h2`, `title-tag="h2"` an der Vorschau
  - `Edit.spec.ts`: neuer `describe` „Seitenstruktur“ vor „Speichern meldet ehrlich“
  - `frontend.md`: neue Absätze nach „Overlays und Rückfragen“
  - U.6 ändert dieselben Dateien, es sind kleine, getrennte Hunks. Legt U.6 in `SectionCard` neue Überschriften an, gehören sie unter `h2` „Rezept-Inhalt“ als `h3`.
- **Nebenbefund:** `HomeView.spec.ts` meldet „Failed to resolve component: router-link“ (Entwurfs-Chips ohne Router-Stub). Nur eine Warnung, nicht in diesem Auftrag geprüft, ob die Meldung schon vorher kam.

## Status je Roadmap-Punkt
- `U.14` fertig (Geräteprüfung Teilen offen für Sichtprüfung)

## Vorschlag Roadmap-Zeilen
`- [x] U.14 Karten, Tags und Seitenstruktur (Kartenmenü als AppMenu, Tags per TagPicker, Karte barrierefrei, FAB ohne Beispiel, Teilen mit navigator.share und Rückfrage, main und h1 je Ansicht; H-04, H-05, H-06, X-09, R-12) · 2026-11-23 · <merge-sha>`
