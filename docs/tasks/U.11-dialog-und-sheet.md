# Auftrag U.11: Gemeinsame Dialog- und Sheet-Komponente, Bestätigung statt `confirm()`

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.11 · Basis: `main@12debaf` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Die App hat genau einen Weg für Overlays: ein Sheet von unten (iPhone) bzw. einen Dialog (Desktop), dazu eine Bestätigungsrückfrage als Promise. Fokus, Escape, Backdrop und Wischen nach unten funktionieren überall gleich. Kein `window.confirm` mehr. Die Komponenten sind die Grundlage für U.5 (Verlassen-Sheet, Tag-Sheet), U.6 (Zeilenmenü) und U.9 (Rückfragen in der Verwaltung).

## Erst lesen
1. `docs/plans/ux-audit.md`: X-04 und X-08, dazu R-11 und die Probe P7/P14 im Anhang
2. `docs/plans/konzept-editor.md`: 4.4 (Verlassen-Sheet, Rückfrage beim Verwerfen) und die Skizzen 5.4 bis 5.7. So werden die Komponenten später genutzt; die API muss das tragen, gebaut wird es hier nicht.
3. Bestand:
   - Overlays: `components/recipe/display/MetadataOverlay.vue`, `MobileIngredientsBar.vue`, `components/recipe/ui/ShareManager.vue`, das ⋮-Menü in `views/Recipe.vue`
   - `confirm()`: `git grep -n "confirm(" frontend/src`
   - `BModal` in `Edit.vue` und `HomeView.vue` (KI-Import), `composables/useImportPages.ts` (Kommentar zu `lazy`)
4. `.claude/rules/frontend.md`, `docs/DEVELOPMENT-GUIDELINES.md`

## Auftrag
1. **Bauweise wählen** und im Bericht begründen:
   - **A:** dünne eigene Hülle über `BModal`/`BOffcanvas` aus bootstrap-vue-next (vorhanden, keine neue Abhängigkeit)
   - **B:** eigene Komponente
   - Kriterien: Fokusfalle und Rückgabe des Fokus, Escape, Backdrop zum Wegtippen, Wischen nach unten auf Touch, `role="dialog"`/`aria-modal`, Safe-Area unten, Dunkelmodus, Testbarkeit in happy-dom
   - Wischen nach unten bringt bootstrap-vue-next vermutlich nicht mit (unbestätigt). Dann bei A selbst ergänzen.
2. **Komponenten** in `components/common/`:
   - **`AppSheet`:** unten auf schmalen Bildschirmen, zentriert als Dialog ab Tablet-Breite. Kopf mit Titel und Schließen, Inhalt per Slot, optional ein Fußbereich. Das Sheet muss so viel Inhalt tragen, dass später eine Liste mit Suchfeld (Tag-Sheet) hineinpasst.
   - **Bestätigung als Composable,** z. B. `useConfirm()`: `await confirm({ titel, text, bestaetigen: "Löschen", abbrechen: "Behalten", gefahr: true })` liefert `true`/`false`. Eine Instanz app-weit (z. B. in `App.vue`), Knöpfe mit klaren Verben, bei Gefahr rot. Ab 44 pt Tippziel (X-03).
   - **Action-Sheet-Variante** (mehrere Aktionen, eine rot) mindestens so, dass das Verlassen-Sheet aus dem Editor-Konzept (Speichern / Verwerfen / Weiter bearbeiten) ohne neue Komponente baubar ist. Hier nur bereitstellen und testen, nicht im Editor einbauen.
3. **`confirm()` ersetzen** an allen Aufrufstellen:
   - `AdminRecipes`, `AdminShares`, `RecipeCard`, `Edit.vue` (Änderungen verwerfen), `ProfileView` (Abmelden), `Recipe.vue` (Löschen)
   - Texte nach X-08, z. B. „Rezept „…“ löschen?“, Knöpfe „Löschen“/„Behalten“
   - `useUnsavedGuard.ts` ist ungenutzt und wird in U.5 ersetzt: nicht anfassen.
4. **Bestehende Overlays umstellen** (X-04):
   - Info-Overlay (`MetadataOverlay`), Zutaten-Sheet (`MobileIngredientsBar`, mit Backdrop und Wischen), Teilen (`ShareManager`) auf `AppSheet`
   - das ⋮-Menü in `Recipe.vue` auf `BDropdown` oder ein Menü mit `role="menu"` und `aria-expanded`
   - Verhalten und Inhalt der Overlays bleiben, nur der Rahmen ändert sich.
5. **Tests:**
   - Komponenten: Öffnen setzt den Fokus hinein, Escape schließt, Backdrop schließt, Schließen gibt den Fokus zurück, `role`/`aria`
   - `useConfirm`: liefert `true`/`false`, zwei Aufrufe nacheinander
   - je eine ersetzte Aufrufstelle: Abbrechen löst nichts aus, Bestätigen löscht bzw. meldet ab
   - Rezeptansicht: Zutaten-Sheet und ⋮-Menü mit Tastatur bedienbar
6. **Screenshots** per `npm run shots`, iPhone hell und dunkel: Lösch-Rückfrage, Zutaten-Sheet mit Backdrop, Teilen-Sheet. Neue Szenarien in `scenarios.ts`.
7. **Doku:** Rule `frontend.md` mit einem Absatz „Overlays und Rückfragen“ (welche Komponente wofür, kein `confirm()`). `DEVELOPMENT-GUIDELINES.md` mit einer Zeile dazu.

## Ablage
- neu: `components/common/AppSheet.vue`, die Bestätigungskomponente, `composables/useConfirm.ts`, Specs daneben
- geändert: die Aufrufstellen und Overlays oben; `App.vue` für die globale Instanz
- `Recipe.vue` soll nicht wachsen. Das ⋮-Menü bei Bedarf als eigene Komponente unter `components/recipe/ui/`.

## Nicht in diesem Auftrag
- Rückgängig-Toast statt Rückfrage beim Löschen: Er bräuchte verzögertes Löschen samt Vormerkung (`pendingCreates`). Das gehört in einen eigenen Punkt und ist im Bericht vorzuschlagen.
- Verlassen-Sheet, Route-Guard und Entwurf-Banner im Editor (U.5), Tag-Sheet (U.5/U.14), Zeilenmenü (U.6)
- KI-Import-Dialog (`BModal` in `HomeView`) umbauen (U.7). Dass er weiter funktioniert, ist Teil der Abnahme.
- Teilen fachlich ändern (R-12, U.14)

## Entscheidungen, die ich treffe
- keine. Die Bauweise A oder B wählst du nach den Kriterien und begründest sie im Bericht.

## Fallstricke
- **U.8 läuft parallel** und baut `ProfileView.vue` um. Ändere dort nur `handleLogout` (Rückfrage), nicht das Template. U.8 lässt die Funktion unverändert.
- **W.45 läuft parallel** und ändert `vite.config.js`, `SearchView.vue` und den Hook. Keine Überschneidung erwartet.
- **iOS-PWA:** `position: fixed` mit Bildschirmtastatur und Safe-Area (`env(safe-area-inset-bottom)`). Gegen Hintergrund-Scrollen bei offenem Sheet sperren (Body-Scroll-Lock), danach sauber freigeben.
- **`BModal` ohne `lazy`** hält seinen Inhalt gemountet (`useImportPages.ts`). Für `AppSheet` bewusst festlegen und dokumentieren.
- **happy-dom** kennt keine echten Touch-Gesten. Die Wischlogik als reine Funktion (Schwelle, Geschwindigkeit) testen, nicht über Pointer-Events im DOM.
- **Wake Lock (U.3)** im ⋮-Menü: Der Schalter muss im neuen Menü erhalten bleiben (U.15-Test in `Recipe.spec.ts`).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- `git grep -n "confirm(" frontend/src` trifft nur noch `useUnsavedGuard.ts` und das neue Composable
- Info-Overlay, Zutaten-Sheet, Teilen und ⋮-Menü haben Dialog- bzw. Menü-Semantik; Escape, Backdrop und Fokus belegt durch Tests
- Action-Sheet-Variante vorhanden und getestet
- Screenshots hell und dunkel im Bericht verlinkt; KI-Import-Dialog unverändert funktionsfähig
- Rule und Guidelines nachgetragen
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
