# Auftrag W.87: Rezept sofort aus dem Gerät, kein Flackern beim Zurück

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkte W.87, W.88 · Basis: `main@fba2400` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- **W.87:** Beim Öffnen eines Rezepts erscheint der Inhalt sofort, ohne leeres Gerüst. Ist er nicht sofort da, erscheint ein Skelett statt leerer Abschnitte.
- **W.88:** Die Rückkehr zur Startseite flackert nicht.

## Befund (Live-Test des PO auf `d517792`, iPhone-PWA; Master am Code nachvollzogen)
- **Gerüst:** `loadRecipe` (`composables/useRecipeHelper.ts`) zeigt sofort die Listenzeile, deren Zutaten und Schritte leer sind. `loadCompleteEntry` (`store/recipeDetails.ts`) fragt online immer zuerst die API ab. Der Detail-Cache dient nur als Rückfall, auch wenn er aktuell ist (`prefetchRecipeDetails` hält ihn auf der Revision der Liste). Bis die Antwort da ist, sieht man ein leeres Gerüst.
- **Flackern:** Ursache unbelegt. `App.vue`: Übergang `page` mit `out-in` und Deckkraft, je 0,18 s, Startseite in `KeepAlive`. `HomeView.vue` stellt die Scrollposition in `onActivated` per `nextTick` wieder her (W.79, W.81). Bericht 12.8: Ansicht und Editor lesen die Bild-ID der Listenzeile. Kandidaten: (a) Leerphase zwischen Aus- und Einblenden, (b) ein Bild an falscher Scrollposition vor dem Sprung, (c) Bilder oder Karten werden beim Einblenden neu aufgebaut.

## Erst lesen
- Rule `.claude/rules/frontend.md`: „Startseite bleibt erhalten“, Scrollen beim Öffnen (W.83), „Speichern“ bzw. Detail-Cache mit Revision (12.3/12.4, O16, O17), „Offline speichern“ (Überlagerung, offener Eintrag geht vor)
- `docs/plans/konzept-offline-bearbeitung.md`: Detail-Cache, Revisionen (O16, O17)
- Code: `store/recipeDetails.ts`, `store/listRevisions.ts` (`loadCompleteEntry`, `revisions()`), `store/loadSources.ts` (`dataSource`), `composables/useRecipeHelper.ts`, `views/Recipe.vue`, `views/Edit.vue` bzw. `useEditBase`, `App.vue`, `views/HomeView.vue`, `router/index.ts`

## Auftrag
### W.87 Rezept sofort (PO: Option B)
1. **Detail-Cache zuerst:** Trägt der Detail-Cache dieselbe Revision wie die Listenzeile (`host.revisions()[uuid]`), ist er die vollständige Fassung. Dann wird ohne Netzabruf geladen, in Ansicht und Editor, die Revision ist die Basis.
   - Ein offener `pendingUpdates`-Eintrag geht weiter vor (12.6).
   - Gilt die Revision der Liste nur, wenn die Liste in dieser Sitzung von der API kam? Wenn die Liste nur aus dem Cache stammt (Start offline, `dataSource`), kann auch ihre Revision veraltet sein. Dann den Cache sofort zeigen und im Hintergrund von der API auffrischen. Gibt es dort eine neuere Revision, die Ansicht ersetzen, im Editor nur solange nichts geändert ist. Lösung wählen und begründen.
2. **Sonst Skelett:** Ohne passenden Cache wie bisher API, sonst Cache. Dabei zeigt die Ansicht für Zutaten und Schritte ein Skelett statt leerer Abschnitte, erst nach ~150 ms, damit kurze Ladezeiten nicht aufblitzen. Kopf (Titel, Bild) aus der Listenzeile darf sofort stehen.
   - Skelett in Tokens (Guidelines 6.5), ruhig, mit `prefers-reduced-motion` ohne Animation. Für Screenreader: `aria-busy` bzw. Status „Lädt“.
   - Der Editor zeigt bis zur vollständigen Fassung keinen bearbeitbaren leeren Inhalt (prüfen, wie es heute ist; nicht verschlechtern).
3. **Specs:** gleiche Revision → kein API-Aufruf; abweichende bzw. fehlende Revision → API; offline → Cache; offener Eintrag geht vor; Skelett erst nach Verzögerung (Fake-Timer), verschwindet mit den Daten. Gegenprobe für den ersten Fall.

### W.88 Flackern beim Zurück
4. **Ursache belegen**, bevor etwas geändert wird: Bildfolge des Rückwegs Rezept → Startseite (gescrollt, mit Bildern) über die Shot-Werkzeuge (Playwright, WebKit-Profil iPhone, Screenshots in kurzen Abständen bzw. `page.video`) oder Performance-Aufzeichnung. Festhalten, welcher Kandidat (a–c oder anderer) es ist.
5. **Beheben** nach Befund, zum Beispiel:
   - Scrollposition vor dem ersten sichtbaren Bild setzen (Transition-Hook `before-enter`/`onActivated` ohne `nextTick`, Zusammenspiel mit `scrollBehavior` aus W.83)
   - Übergang beim Zurück zur Startseite kürzen oder entfallen lassen
   - Neuaufbau der Bilder vermeiden
   - Begründen. Keine animierten Scrolls (W.81), Startposition der Rezeptansicht oben (W.83) bleibt.
6. **Beleg danach:** dieselbe Bildfolge ohne Flackern. Den Rest prüft der PO am Gerät in 12.10, das im Bericht nennen.

### Gemeinsam
7. **Screenshots:** Skelett (iPhone, hell und dunkel), Bildfolge vorher und nachher in `docs/plans/W.87-laden/`.
8. **Doku:** Rule `frontend.md` (Laden der Detailansicht, Skelett, Rückweg Startseite).

## Nicht in diesem Auftrag
- Neuladen der Liste, Prefetch-Strategie, Service Worker
- Übergänge zwischen anderen Seiten als Rezept ↔ Startseite (nur nicht verschlechtern)

## Entscheidungen, die ich treffe
- keine. Option B ist entschieden (PO, 2026-11-27).

## Fallstricke
- **Basis des Editors:** Die Revision muss genau zur gelieferten Fassung gehören (12.4). Cache-Fassung ohne Revision (Altformat) gilt nie als aktuell.
- **`loadSeq`:** Ein spätes Auffrischen darf ein inzwischen anderes Rezept nicht überschreiben.
- **Listenzeile mit leerem Cache-Eintrag** (`looksLikeListRow`, W.37) gilt nicht als vollständig.
- **`KeepAlive`, `out-in` und `scrollBehavior`** greifen ineinander (W.79, W.81, W.83). Änderungen am Übergang in allen drei Fällen prüfen: Rezept öffnen, Zurück per Knopf, Zurück per Geste bzw. Browser.
- **W.86** läuft parallel in `store/imageUploads.ts` und `js/draftImages.ts`. Diese Dateien nicht anfassen.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- Rezept mit aktuellem Detail-Cache öffnet ohne Netzabruf und ohne leeres Gerüst; sonst Skelett nach Verzögerung
- Ursache des Flackerns benannt und belegt, behoben mit Bildfolge vorher/nachher
- Specs mit Gegenprobe, Screenshots
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
