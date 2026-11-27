# Bericht W.87: Rezept sofort aus dem Gerät, kein Flackern beim Zurück

> Branch `W.87-rezept-sofort` · Basis `fba2400` · Stand `13297f3` · 2026-11-27 · Dauer: 09:39 – 10:07 (27 min laut Systemuhr, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
- **W.87:** Ein Rezept, dessen Detail-Cache dieselbe Revision wie die Listenzeile trägt, öffnet ohne Netzabruf, in Ansicht und Editor (Revision ist die Basis). Sonst steht der Kopf aus der Listenzeile sofort, Zutaten und Schritte erscheinen nach 150 ms als Skelett.
- **W.88:** Ursache des Flackerns belegt (Bildfolge, siehe unten). Der Rückweg Rezept → Startseite wechselt jetzt in einem Bild an die gemerkte Stelle, ohne Zwischenbilder und ohne Bildabruf.

## Commits
- `cceedfc` feat(frontend): Rezept sofort aus dem Detail-Cache, Skelett beim Laden
- `5393c60` fix(frontend): Portionen erst mit der vollständigen Fassung zeigen
- `3e40654` test(frontend): Bildfolgen und Fotos im Shot-Harness
- `a6fed6b` fix(frontend): Rückweg zur Startseite ohne Flackern
- `37190e3` docs(frontend): Laden der Detailansicht, Skelett und Rückweg in den Rules
- `13297f3` test(frontend): Ladezustand-Spec unabhängig von der Reihenfolge

## W.87: Lösung und Begründung (Punkt 1, Frage zur Listen-Revision)
- `listRevisions` gibt es nur aus Serverantworten dieser Sitzung: API-Liste, PUT-Antwort, `noteServerVersion`, `insertCreated`. Die Cache-Pfade (`showCachedData`, `loadRecipes` ohne API) leeren sie. „Gleiche Revision wie die Listenzeile“ heißt deshalb immer „gleich dem Server in dieser Sitzung“. Eine eigene Prüfung von `dataSource` ist nicht nötig.
- **Gleiche Revision:** Cache ohne Netzabruf, auch ohne Warten auf `isAuthenticated` (das kann bei einer Token-Erneuerung dauern).
- **Zeile ohne Revision** (Liste aus dem Cache: Start offline, Kaltstart vor der API-Liste, Sitzungswiederherstellung auf ein Rezept), Cache mit Revision, online: Der Cache erscheint sofort, die API frischt im Hintergrund auf (`CompleteEntry.refresh`). Eine neuere Revision ersetzt die Ansicht. Im Editor ersetzt sie nur, solange nichts geändert ist (`canReplace: !hasChanges`, auch kein übernommener Entwurf). Danach fasst der Editor Schnappschuss, Basis und Verlauf neu, über den bestehenden `isLoaded`-Weg. `loadSeq` verhindert, dass ein spätes Auffrischen ein inzwischen anderes Rezept überschreibt. Bleibt der Editor geändert stehen, trifft das Speichern auf die neue Revision und fragt über das 12.4-Sheet. Basis und Inhalt passen zusammen, es wird nichts still überschrieben.
- **Abweichende Revision bzw. Altformat:** API wie bisher, Cache nur als Rückfall, offline direkt Cache.
- Ein offener `pendingUpdates`-Eintrag geht unverändert vor. Leere Cache-Einträge (`looksLikeListRow`) zählen nie.
- `loadCompleteRecipe` (Duplizieren, Export) wartet auf `refresh`, verhält sich also wie vorher (Serverstand).
- **Editor heute:** Bis zur vollständigen Fassung zeigt er nur den Spinner (`listRowOnly`), keinen bearbeitbaren leeren Inhalt. Das ist unverändert.

## W.88: Befund (Punkt 4)
Bildfolge per CDP-Screencast mit Messung je Frame (Chromium, iPhone-Viewport 390 × 844). Startseite mit 20 Fotokarten bis „Risotto“ gescrollt, dann Rezept öffnen, dann zurück. Kontaktbögen: `docs/plans/W.87-laden/bildfolge-vorher-rueckweg-knopf.png`, `…-vorher-rueckweg-verlauf.png`.
- **Ursache 1 (anderer Kandidat, neu):** Die Scroll-Wiederherstellung des Browsers läuft schon auf `popstate`, während bei `out-in` noch das Rezept steht. Bei 17–64 ms springt das sichtbare Rezept von `scrollY 0` auf `579` (die Position der Startseite). Gleichzeitig ersetzt die Bottom Nav die Zutatenleiste. Erst danach blendet das versprungene Rezept aus.
- **Ursache 2 (Kandidat a):** Ausblenden und Einblenden gehen je 0,18 s über eine leere Fläche. Bei 214–264 ms liegt die Deckkraft beider Ansichten unter 0,05, insgesamt dauert der Wechsel rund 400 ms. Am iPhone kommt die Zurück-Geste von Safari hinzu: Sie zeigt schon die Startseite, danach erscheint das Rezept noch einmal und blendet aus. Das ist abgeleitet, nicht gemessen (Chromium kennt die Geste nicht).
- **Nebenbefund:** Die Startseite landet 36 px versetzt (`543` statt `579`). Beim Verlassen verschwindet der Bottom-Nav-Abstand schon mit dem Routenwechsel, der Browser kürzt die Position, und `onDeactivated` merkte sich den gekürzten Wert.
- **Kandidat c ausgeschlossen:** Kein Bildabruf während des Rückwegs, alle Kartenbilder sind beim ersten Bild der Startseite geladen und eingeblendet. Kandidat b in der vermuteten Form (Bild an falscher Stelle vor dem Sprung) tritt nicht auf: Die Startseite steht beim ersten Bild bereits an ihrer Position. Gesprungen ist das Rezept.

## W.88: Behebung (Punkt 5)
- **Rezept → Startseite ohne Überblendung** (`App.vue`, `:css="!instantSwap"`, gesetzt in `router.afterEach` nur für `Recipe` → `Gallery`). Die Startseite steht dank KeepAlive fertig bereit, eine Überblendung bringt dort nur das Wiedererscheinen des Rezepts und die Leerphase. Hinweg und alle anderen Wege behalten `page`.
- **`history.scrollRestoration`** ist auf dem Eintrag der Startseite `manual`, auf allen anderen `auto` (`router/index.ts`, `afterEach`). Ein Scratchpad-Test in Chromium zeigt: Es gilt der Modus des Zieleintrags. „manual auf dem Rezept“ wirkt nicht, „manual auf Home“ schon. Suche, Favoriten usw. behalten die Wiederherstellung des Browsers. Die Startseite stellt ihre Position selbst her (W.79).
- **Scrollposition im Leave-Guard** (`HomeView`, `onBeforeRouteLeave`) statt beim Deaktivieren: Die Rückkehr landet genau an der verlassenen Stelle.
- Keine animierten Scrolls (W.81). Das Rezept beginnt weiter oben (W.83): Die Szenarien `home-rezept-oben` und `home-rezept-zurueck` sind unverändert, iPhone und Desktop geprüft.

## Verifikation
- `npm run lint:check` → 0 Fehler (17,8 s)
- `npm run typecheck` → 0 Fehler (12,0 s)
- `npm test` → 365 Dateien, 1540 Tests grün (12,7 s mit JSON-Reporter). Danach drei weitere ganze Läufe mit wechselnden Seeds grün, die geänderten Spec-Dateien fünfmal mit wechselnden Seeds grün.
  - Seed `1795770259936` zeigte eine Reihenfolgeabhängigkeit im neuen Recipe-Spec: Der Nährwert-Block hinterlässt `listOnly`. Behoben in `13297f3`.
- `npm run build` → ok (4,5 s)
- Sichtprüfung (Shot-Harness, Chromium):
  - Skelett iPhone hell/dunkel, Desktop hell/dunkel, Zutaten-Sheet
  - Bildfolgen vorher/nachher für Zurück-Knopf, Verlauf (`history.back()`) und Hinweg
  - Rückweg Desktop nachher: ein Wechsel, `scrollY 1105`
  - W.79/W.83-Szenarien
- Prüfzeit: ~1 min; größter Posten: `lint:check`
- Tests: +24 / −0 (Store 9, `localUpdates` 1, `useRecipeHelper` 4, `RecipeDisplay` 3, `Recipe` 2, `Edit` 2, `App` 1, Router 1, `HomeView` 1). Suite vorher nicht gemessen, nachher 9,0–11,3 s. Langsamste: `useToast.spec.ts > zeigt die Meldung an und blendet sie nach 5 s aus` 0,22 s, dann neu `index.spec.ts > Eintrag der Startseite manual …` 0,19 s.
- Prüfskripte: Bildfolgen wiederholbar im Shot-Harness (`npm run shots -- rueckweg-knopf|rueckweg-verlauf|hinweg-rezept`, Thema `laden.ts`). Kontaktbogen-Skript und `scrollRestoration`-Test liegen nur im Scratchpad.

## Struktur und Doku
- Gewachsene Dateien:
  - `frontend/scripts/shots/run.ts` +142 Zeilen (Bildfolge, Foto-SVG)
  - neu `components/recipe/display/RecipeSkeleton.vue` und `scripts/shots/scenarios/laden.ts`
  - Specs: `recipeStore.spec.ts` +~150 Zeilen
  - keine bewussten Duplikate
- Rules nachgetragen:
  - `.claude/rules/frontend.md`: „Laden der Detailansicht“, „Skelett“ (Abschnitt Speichern/Detail-Cache), „Rückweg Rezept → Startseite“ samt `scrollRestoration` und Leave-Guard (Abschnitt Startseite)
  - `.claude/rules/screenshots.md`: Bildfolgen, `historyBack`, Fotos, `skipNetworkIdle`
- Die CLAUDE.md bleibt unberührt.

## Mitgenommen
- `5393c60` Portionen (Leiste, Regler) im Ladezustand ausgeblendet. Die Listenzeile ohne `yields` zeigte „1 Portion“ und sprang danach um · XS, im Scope des Skeletts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Bildfolge mit Chromium (Edge) statt WebKit: Das Harness nutzt `playwright-core` ohne Browser-Download, WebKit wäre eine neue Abhängigkeit. Die Geste und das Verhalten von `scrollRestoration` in WebKit prüft der PO in 12.10.
- „Vorher“ ist der Stand nach `cceedfc` (W.87). Der Rückweg berührt den W.87-Code nicht.

## Nachgetragen in Specs/Plänen
- `docs/plans/W.87-laden/`:
  - Skelett: `iphone-hell|dunkel-rezept-skelett.png`, `desktop-hell|dunkel-rezept-skelett.png`, `iphone-hell-rezept-skelett-zutaten.png`
  - Kontaktbögen `bildfolge-vorher-rueckweg-knopf|verlauf.png`, `bildfolge-nachher-rueckweg-knopf|verlauf.png`, `bildfolge-nachher-hinweg.png`
  - Im Knopf-Bogen nachher sind die Bilder nach dem ersten nur der Hover-Übergang am Stern unter dem Mauszeiger.

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Gerätetest 12.10 (PO):**
  - Rückweg per Knopf und per Wischgeste in der iPhone-PWA ohne Flackern, Startseite an derselben Stelle
  - WebKit wendet `scrollRestoration` des Zieleintrags an (unbestätigt)
  - Rezept mit aktuellem Detail-Cache öffnet ohne Gerüst
- **Folgepunkt (S): Hinweg Startseite → Rezept.** Bottom Nav und ihr Abstand verschwinden schon mit dem Routenwechsel, die ausblendende Startseite rückt dabei um die Leiste (36 px) hoch, sichtbar in `bildfolge-nachher-hinweg.png`. Vorschlag: `showBottomNav` an die angezeigte statt an die Zielroute binden (Transition-Hooks in `App.vue`).
- **Folgepunkt (XS):** Der Nährwert-Block in `Recipe.spec.ts` räumt `listOnly` nur im `beforeEach` auf und sollte es auch im `afterEach` tun.

## Status je Roadmap-Punkt
- `W.87` fertig
- `W.88` fertig (Gerätetest in 12.10)

## Vorschlag Roadmap-Zeilen
`- [x] W.87 Rezept sofort aus dem Detail-Cache, Skelett beim Laden · 2026-11-27 · 13297f3`
`- [x] W.88 Kein Flackern beim Zurück zur Startseite · 2026-11-27 · 13297f3`
