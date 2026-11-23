# Bericht U.11: Gemeinsame Dialog- und Sheet-Komponente, Bestätigung statt `confirm()`

> Branch `U.11-dialog-und-sheet` · Basis `12debaf` (HEAD-Start `5c158de`, nur `docs(roadmap)` dazwischen) · Stand `1dbf235` + Bericht · 2026-11-23 · Dauer: 14:25 – 14:47 und Nacharbeit 1 14:50 – 15:02, Nacharbeit 2 15:36 – 15:44 (42 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Overlays laufen über eine Komponente `AppSheet`: Sheet von unten unter 768 px, zentrierter Dialog ab Tablet. Fokus geht hinein und zurück, dazu Fokusfalle, Escape, Backdrop, Wischen nach unten am Griff, Scroll-Sperre und Safe-Area. Info-Overlay, Zutaten-Sheet und Teilen nutzen sie; das ⋮-Menü ist ein `AppMenu` mit `role="menu"` und Tastaturbedienung. Alle `window.confirm`-Rückfragen laufen über `useConfirm()` (Promise, Action-Sheet mit Verben, Gefahr rot); `choose()` trägt das Verlassen-Sheet aus U.5 ohne neue Komponente. ESLint verbietet `window.confirm` künftig.

**Bauweise: B (eigene Komponente).** Ein PoC in happy-dom mit `BModal` und `BOffcanvas` aus bootstrap-vue-next 1.2.4 (Test gelöscht) ergab: Nach dem Öffnen blieb der Fokus außerhalb, Escape schloss nicht, `BModal` hatte kein `aria-modal`. Damit wären die geforderten Tests nur gegen Interna oder mit Stubs möglich gewesen. Dazu kommt: Wischen fehlt dort ohnehin, und für Sheet ↔ Dialog hätte man je nach Breite zwischen zwei Komponenten wechseln müssen. Die eigene Lösung braucht keine neue Abhängigkeit. `focus-trap` liegt nur transitiv über bvn vor und wird bewusst nicht direkt genutzt. Fokusfalle, Stapel, Scroll-Sperre und Wischschwelle stecken in `js/overlay.ts` (108 Zeilen, ohne Vue). Nicht übernommen: `useScrollLock` aus VueUse, weil eine zweite Instanz auf `body` beim Schließen die Sperre der ersten aufhebt (Quelltext 15.x gelesen); stattdessen eine Sperre mit Zähler. **Inhalt nur bei offenem Sheet gemountet** (bewusst anders als `BModal` ohne `lazy`), dokumentiert in der Rule.

## Commits
- `20f7a55` feat(frontend): AppSheet, Action-Sheet und useConfirm als Promise
- `7f6a673` fix(frontend): Rückfragen über useConfirm statt window.confirm
- `2883a5b` feat(frontend): Info, Zutaten und Teilen als AppSheet
- `78cd514` feat(frontend): ⋮-Menü der Rezeptansicht als AppMenu mit role=menu
- `1a09d23` docs(frontend): Screenshots für Rückfrage, Zutaten-Sheet und Teilen
- `0efe2cf` build(frontend): window.confirm per ESLint verbieten
- `3a4b935` docs(frontend): Overlays und Rückfragen in Rule und Guidelines
- `8e38381` docs(roadmap): Bericht U.11
- Nacharbeit 1: `23a879d`, `0648ec1`, `0d46d57`, `fc78c61` (siehe unten)
- Nacharbeit 2: `f8344ca` (Merge `main`), `1dbf235` (siehe unten)

## Verifikation
- `npm run lint:check` → 0 Fehler; `npm run typecheck` → grün; `npm test` → 46 Dateien, 481 Tests grün (10,6 s, mit den Specs aus `main`); `npm run build` → grün (1,75 s). Gesamt 87 s (nach Nacharbeit 2 auf dem Stand mit `main` wiederholt).
- ESLint-Gegenprobe: Eine Probedatei mit `confirm("a")` und `window.confirm("b")` ergibt 2 Fehler (danach gelöscht).
- Abnahme-Grep: `git grep -n "confirm(" frontend/src` trifft außer `useUnsavedGuard.ts` und `useConfirm.ts` auch die Aufrufe `await confirm({…})` an den sechs Stellen. Das ist die vom Auftrag vorgegebene Composable-Funktion, kein `window.confirm`. `git grep -n "window.confirm" frontend/src` trifft nur noch `useUnsavedGuard.ts`.
- Sichtprüfung: Screenshots per `npm run shots` (iPhone hell/dunkel), geprüft: Rückfrage hell, Zutaten-Sheet dunkel, Teilen hell:
  - [iphone-hell-rezept-loeschen-rueckfrage.png](../plans/u11-dialog/iphone-hell-rezept-loeschen-rueckfrage.png) · [iphone-dunkel-rezept-loeschen-rueckfrage.png](../plans/u11-dialog/iphone-dunkel-rezept-loeschen-rueckfrage.png)
  - [iphone-hell-rezept-zutaten-sheet.png](../plans/u11-dialog/iphone-hell-rezept-zutaten-sheet.png) · [iphone-dunkel-rezept-zutaten-sheet.png](../plans/u11-dialog/iphone-dunkel-rezept-zutaten-sheet.png)
  - [iphone-hell-rezept-teilen-sheet.png](../plans/u11-dialog/iphone-hell-rezept-teilen-sheet.png) · [iphone-dunkel-rezept-teilen-sheet.png](../plans/u11-dialog/iphone-dunkel-rezept-teilen-sheet.png)
- KI-Import-Dialog (`BModal` in `HomeView`): Code unverändert, `HomeView.spec.ts` und `AIRecipeImport.spec.ts` grün. Nicht im Browser bedient.
- Wischen und iOS-Verhalten (Tastatur, Safe-Area, Scroll-Sperre in der PWA) sind nicht am Gerät geprüft. Die Wischschwelle ist als reine Funktion getestet.
- Prüfzeit: ~1 min; größter Posten: Build und Screenshots
- Tests: +33 / −0 (davon +1 in `ProfileView.spec.ts`) (AppSheet 9, overlay 7, useConfirm/AppActionSheet 11, RecipeDisplay +2, Recipe +3; AdminRecipes umgestellt). Suite vorher nicht gesondert gemessen, nachher 4,8 s; langsamste: `useToast > zeigt die Meldung an und blendet sie nach 5 s aus` 0,48 s (Bestand)
- Prüfskripte: Szenarien wiederholbar in `frontend/scripts/shots/scenarios.ts`

## Struktur und Doku
- Neue Module: `components/common/AppSheet.vue` (359 Zeilen, davon gut die Hälfte CSS), `AppActionSheet.vue`, `AppConfirmHost.vue`, `AppMenu.vue` (224), `composables/useConfirm.ts`, `js/overlay.ts`. `Recipe.vue` ist geschrumpft (−209/+ wenige), `MetadataOverlay.vue` und `ShareManager.vue` deutlich kleiner (doppeltes Mobil-/Desktop-Template entfällt).
- Lösch-Rückfrage einmal in `deleteConfirmOptions` (`js/appendFeedback.ts`) statt dreimal.
- Rule `.claude/rules/frontend.md`: neuer Abschnitt „Overlays und Rückfragen“. `DEVELOPMENT-GUIDELINES.md`: Abschnitt 6.4. Übrige Aussagen stimmen noch.

## Mitgenommen
- `2883a5b` ⓘ in der Rezeptansicht als `<button>` mit `aria-label="Informationen"` statt `div` · XS. Ohne das gibt es kein Fokusziel, an das der Dialog den Fokus zurückgeben kann. Das ist der Bedien-Teil von R-04; der Info-Bereich selbst bleibt U.4.

## Rückfragen
- keine

## Nacharbeit
- Runde 1, Befund 1: Eine offene Rückfrage überlebte einen Routenwechsel, und Bestätigen führte den Handler der verlassenen Seite aus. → `23a879d`: `AppConfirmHost` löst bei jeder Navigation (`router.beforeEach`, läuft nach den Leave-Guards) alle offenen und wartenden Rückfragen mit `null`/`false` auf. Tests: offene und wartende Rückfrage, dann Routenwechsel → `false`/`null`, Sheet zu, Handler löscht nicht, Scroll-Sperre frei; danach funktionieren neue Rückfragen. Gegenprobe: Ohne den Hook wird der Test rot.
- Runde 1, Befund 2: Ein Doppeltipp reihte zwei Rückfragen ein. → `0648ec1`: Je `useConfirm()`-Instanz (Aufrufer) ist höchstens eine Rückfrage offen; ein weiterer Aufruf liefert sofort `false`/`null` und reiht nichts ein. Das sichert alle Aufrufstellen auf einmal, nicht nur `RecipeCard`. Test im Muster der Karte: zwei Tipps, einmal Bestätigen → genau ein Löschen. Der bisherige Test „zwei Aufrufe nacheinander“ nutzt jetzt zwei Aufrufer.
- `0d46d57`: Rule um Routenwechsel und Doppeltipp ergänzt.
- `fc78c61`: `App.spec.ts` stubbt `AppConfirmHost`, weil der `vue-router`-Mock dort `routerKey` nicht kennt. **Hinweis für Bisect:** Zwischen `23a879d` und `fc78c61` ist `App.spec.ts` rot.
- Runde 2: `main` (`48a62c1`, U.8) gemergt → `f8344ca`. Konflikt nur bei den Importen von `ProfileView.vue`; aufgelöst mit dem U.8-Stand plus `useConfirm`-Import und meinem `handleLogout`. Der Diff gegen `main` enthält in der Datei nur diese drei Stellen. Übrige Dateien (`scenarios.ts`, `frontend.md`, `DEVELOPMENT-GUIDELINES.md`) liefen ohne Konflikt durch.
- Runde 2: `1dbf235` ergänzt in `ProfileView.spec.ts` den Fall „Abmelden: Abbrechen ruft `logout` nicht auf, Bestätigen genau einmal“ (Abnahme Auftrag 5 „meldet ab“).
- Runde 2, Prüfung nach dem Merge: `scenarios.ts` enthält alle elf Szenarien (meine drei in der Mitte, U.8s drei am Ende, `--list` geprüft). Meine drei laufen gegen den neuen Build, ein Bild angesehen. Rule `frontend.md`: „Overlays und Rückfragen“ (U.11) und „Profilkopf und Rollenbegriffe“ (U.8) stehen nebeneinander, kein Widerspruch. Guidelines 6.4 unverändert.

## Abweichungen vom Auftrag
- **Abmelden:** Der Spec-Fall kam erst nach dem Merge von U.8 (Nacharbeit 2), weil U.8 die Datei anlegte.
- Options-Namen englisch (`title`, `text`, `confirmLabel`, `cancelLabel`, `danger`) statt `titel`/`bestaetigen` aus dem Beispiel, passend zum übrigen Code.
- Info-Overlay ab Tablet: früher eine Seitenleiste über dem Bild, jetzt der zentrierte Dialog von `AppSheet`. Teilen ab Tablet: früher eine Leiste von rechts, jetzt ebenfalls Dialog. Inhalt und Verhalten sind gleich geblieben, nur der Rahmen ist neu (X-04 verlangt eine gemeinsame Komponente). Dunkelmodus nutzt die Tokens statt des fest schwarzen Glas-Stils.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Merge-Hinweise:**
  - `scenarios.ts`: Meine Szenarien stehen in der Mitte, U.8 hängt am Ende an. Kein Konflikt erwartet.
  - `frontend.md`: Mein Abschnitt steht nach „Koch-Modus“. U.8 ergänzt weiter unten, W.45 ändert den Absatz „Rechte“. Getrennte Hunks.
  - `AdminRecipes.spec.ts`: Ich ändere Kopf und Lösch-Block, W.45 fügt dahinter einen Block an. Getrennte Hunks.
  - `ProfileView.vue`: nur `handleLogout` geändert, wie im Auftrag vorgegeben.
- ~~Nach Merge von U.8: Spec-Fall Abmelden~~ erledigt in Nacharbeit 2 (`1dbf235`).
- **Rückgängig-Toast statt Rückfrage beim Löschen** (eigener Punkt, wie im Auftrag vorgesehen): verzögertes Löschen mit Vormerkung (`pendingCreates`-Muster, Markierung `deleted` ohne sofortigen `DELETE`), Toast „Rezept gelöscht · Rückgängig“ 5 s, bei Navigation oder Ablauf senden. Berührt `recipeStore.deleteRecipe` und Übertragung · M · Opus
- **Am Gerät prüfen (iPhone-PWA):** Wischen am Griff, Scroll-Sperre bei offenem Sheet, Sheet mit eingeblendeter Tastatur (für das Tag-Sheet in U.5 relevant), Safe-Area unten · XS · in U.5 oder eigene Abnahme
- Kartenmenü in `RecipeCard` (eigenes FAB-Menü) noch ohne `AppMenu`; gehört zu H-05/U.14.
- `useImportPages.ts`-Kommentar zu `BModal ohne lazy` bleibt richtig (KI-Import unverändert). Bei U.7 entscheiden, ob der Dialog auf `AppSheet` wechselt; dann wäre der Inhalt nicht mehr dauerhaft gemountet.

## Status je Roadmap-Punkt
- `U.11` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.11 Gemeinsame Dialog- und Sheet-Komponente (X-04), Bestätigung statt confirm() (X-08) · 2026-11-23 · 1dbf235`
