# Bericht U.11: Gemeinsame Dialog- und Sheet-Komponente, Bestätigung statt `confirm()`

> Branch `U.11-dialog-und-sheet` · Basis `12debaf` (HEAD-Start `5c158de`, nur `docs(roadmap)` dazwischen) · Stand `3a4b935` + Bericht · 2026-11-23 · Dauer: 14:25 – 14:47 (22 min, davon Warten an Checkpoints 0 min) · Status: fertig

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

## Verifikation
- `npm run lint:check` → 0 Fehler; `npm run typecheck` → grün; `npm test` → 43 Dateien, 436 Tests grün (4,8–5,0 s); `npm run build` → grün (984 ms). Gesamt 37 s.
- ESLint-Gegenprobe: Eine Probedatei mit `confirm("a")` und `window.confirm("b")` ergibt 2 Fehler (danach gelöscht).
- Abnahme-Grep: `git grep -n "confirm(" frontend/src` trifft außer `useUnsavedGuard.ts` und `useConfirm.ts` auch die Aufrufe `await confirm({…})` an den sechs Stellen. Das ist die vom Auftrag vorgegebene Composable-Funktion, kein `window.confirm`. `git grep -n "window.confirm" frontend/src` trifft nur noch `useUnsavedGuard.ts`.
- Sichtprüfung: Screenshots per `npm run shots` (iPhone hell/dunkel), geprüft: Rückfrage hell, Zutaten-Sheet dunkel, Teilen hell:
  - [iphone-hell-rezept-loeschen-rueckfrage.png](../plans/u11-dialog/iphone-hell-rezept-loeschen-rueckfrage.png) · [iphone-dunkel-rezept-loeschen-rueckfrage.png](../plans/u11-dialog/iphone-dunkel-rezept-loeschen-rueckfrage.png)
  - [iphone-hell-rezept-zutaten-sheet.png](../plans/u11-dialog/iphone-hell-rezept-zutaten-sheet.png) · [iphone-dunkel-rezept-zutaten-sheet.png](../plans/u11-dialog/iphone-dunkel-rezept-zutaten-sheet.png)
  - [iphone-hell-rezept-teilen-sheet.png](../plans/u11-dialog/iphone-hell-rezept-teilen-sheet.png) · [iphone-dunkel-rezept-teilen-sheet.png](../plans/u11-dialog/iphone-dunkel-rezept-teilen-sheet.png)
- KI-Import-Dialog (`BModal` in `HomeView`): Code unverändert, `HomeView.spec.ts` und `AIRecipeImport.spec.ts` grün. Nicht im Browser bedient.
- Wischen und iOS-Verhalten (Tastatur, Safe-Area, Scroll-Sperre in der PWA) sind nicht am Gerät geprüft. Die Wischschwelle ist als reine Funktion getestet.
- Prüfzeit: ~1 min; größter Posten: Build und Screenshots
- Tests: +29 / −0 (AppSheet 9, overlay 7, useConfirm/AppActionSheet 8, RecipeDisplay +2, Recipe +3; AdminRecipes umgestellt). Suite vorher nicht gesondert gemessen, nachher 4,8 s; langsamste: `useToast > zeigt die Meldung an und blendet sie nach 5 s aus` 0,48 s (Bestand)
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
- keine

## Abweichungen vom Auftrag
- **Abmelden ohne eigenen Spec-Fall:** U.8 legt `frontend/src/views/ProfileView.spec.ts` neu an. Ein zweites Anlegen hier gäbe einen Add/Add-Konflikt. Belegt ist die Ersetzung über `Recipe.spec.ts` (Abbrechen löscht nicht, Bestätigen löscht) und `AdminRecipes.spec.ts`. Für `handleLogout` siehe Folgepunkt.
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
- **Nach Merge von U.8 (XS):** in `ProfileView.spec.ts` einen Fall „Abmelden: Abbrechen ruft `logout` nicht auf, Bestätigen schon“ (`@/composables/useConfirm` mocken).
- **Rückgängig-Toast statt Rückfrage beim Löschen** (eigener Punkt, wie im Auftrag vorgesehen): verzögertes Löschen mit Vormerkung (`pendingCreates`-Muster, Markierung `deleted` ohne sofortigen `DELETE`), Toast „Rezept gelöscht · Rückgängig“ 5 s, bei Navigation oder Ablauf senden. Berührt `recipeStore.deleteRecipe` und Übertragung · M · Opus
- **Am Gerät prüfen (iPhone-PWA):** Wischen am Griff, Scroll-Sperre bei offenem Sheet, Sheet mit eingeblendeter Tastatur (für das Tag-Sheet in U.5 relevant), Safe-Area unten · XS · in U.5 oder eigene Abnahme
- Kartenmenü in `RecipeCard` (eigenes FAB-Menü) noch ohne `AppMenu`; gehört zu H-05/U.14.
- `useImportPages.ts`-Kommentar zu `BModal ohne lazy` bleibt richtig (KI-Import unverändert). Bei U.7 entscheiden, ob der Dialog auf `AppSheet` wechselt; dann wäre der Inhalt nicht mehr dauerhaft gemountet.

## Status je Roadmap-Punkt
- `U.11` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.11 Gemeinsame Dialog- und Sheet-Komponente (X-04), Bestätigung statt confirm() (X-08) · 2026-11-23 · <sha>`
