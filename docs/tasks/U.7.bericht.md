# Bericht U.7: KI-Import glätten

> Branch `U.7-ki-import-glaetten` · Basis `e851670` (Auftrag: `1ca3aa6`, dazwischen nur Doku-Commits des Masters) · Stand siehe Commits · 2026-11-23 · Dauer: 17:07 – 17:29 und Nacharbeit 17:30 – 17:42 (34 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Der KI-Import ist ein `AppSheet` „KI-Import“ (Sheet am iPhone, Dialog ab 768 px). Seiten, Text, Reiter, laufende Erkennung und Ergebnis liegen auf Modulebene in `useImportPages` und überdauern Schließen, Wiederöffnen und Routenwechsel, ebenso ein laufendes „Rezept importieren“ (Status und Meldungen in `useRecipeImport`); der Logout verwirft alles. Während der Erkennung steht eine Statuszeile mit Dauerhinweis und „Abbrechen“ (AbortController). Die Seiten lassen sich per ◀▶ und ab Tablet-Breite per Ziehen umsortieren.

## Commits
- `c591c1c` feat(ai): Import-Zustand auf Modulebene, Erkennung abbrechbar
- `aac828e` feat(frontend): KI-Import als AppSheet mit Statuszeile und Umsortieren
- `b3ae720` fix(frontend): ◀▶ der Importseiten als Umrissknöpfe
- `89cc35d` test(frontend): Shots für den KI-Import, Harness mit Upload-Schritt
- `11af613` docs(ai): Rules zum KI-Import-Dialog und Shot-Schritten nachziehen
- `ce05538` docs: Bericht U.7
- `119b1f6` Merge main (U.4) mit Konfliktlösung in `scenarios.ts`
- `63f1b5f` fix(ai): Import-Status und Meldungen auf Modulebene
- `1f45066` fix(frontend): Ziehen der Importseiten während der Erkennung sperren
- `e47debd` fix(auth): KI-Import-Zustand beim Logout verwerfen
- `0d96575` docs(ai): Lebensdauer des KI-Import-Zustands präzisieren
- (Nachtrag dieses Berichts) docs: Bericht U.7 um Nacharbeit 1 ergänzen

## Verifikation
- `npm run lint:check && npm run typecheck && npm test && npm run build` → grün, 512 Tests
- Specs der Änderung mit `--sequence.shuffle`, Seeds 3, 42, 1234 → je 34/34 grün
- Sichtprüfung: Shots `ki-import-seiten`, `ki-import-erkennung`, `ki-import-ergebnis`, iPhone hell und dunkel, unter `docs/plans/u7-ki-import/`. Ziehen per SortableJS nur im Code, nicht im Browser geprüft.
- Prüfzeit: ~2 min; größter Posten: `npm run build` und Vitest (17,5 s)
- Nach Nacharbeit 1 (auf Stand main mit U.4): `lint:check`, `typecheck`, `npm test`, `build` → grün, 549 Tests, Suite 4,9 s; ganze Suite `--sequence.shuffle --sequence.seed=42` → 549/549 grün. Prüfzeit ~70 s. Shots nicht neu erzeugt (Oberfläche unverändert).
- Tests: +13 / −0 (AIRecipeImport +10, HomeView +2, useImportPages +1). Suite nachher 17,5 s, vorher nicht gemessen. Langsamste Tests nicht erhoben.
- Prüfskripte: wiederholbar abgelegt unter `frontend/scripts/shots/scenarios.ts` (drei Szenarien)

## Struktur und Doku
- `AIRecipeImport.vue` von 362 auf 283 Zeilen geschrumpft (Logik nach `useImportPages`). `useImportPages.ts` von 45 auf 215 Zeilen gewachsen (Zustand, `addFiles`, `recognize`, `cancelRecognition`, `movePage`, `resetImport`). `ImportPageList.vue` von 75 auf 182 Zeilen (◀▶, Sortable). Neu: `ImportStatus.vue` (Statuszeile).
- Bewusstes Duplikat: Das Sortable-Setup in `ImportPageList.vue` ähnelt `SectionCard.vue` (DOM zurücksetzen, Vue rendert neu). Das Herauslösen in ein Composable `useSortableList` gehört nicht zu diesem Auftrag; siehe Folgepunkte.
- Rules: `ai-import.md` nachgetragen (Dialog, Zustand, Abbrechen, Umsortieren; veraltete Aussage zu `BModal` ohne `lazy` entfernt), `screenshots.md` (Schritte `upload`/`scrollTo`). `frontend.md` nicht angefasst, weil U.4 sie parallel ändert; dort steht nichts KI-Import-Spezifisches, das veraltet wäre.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- Runde 1, 0: `main` hereingeholt (U.4). Konflikt in `scenarios.ts` gelöst, alle Szenarien beider Seiten behalten (`--list`: 21, davon 3× U.7 und 7× U.4) → `119b1f6`
- Runde 1, 1: Doppelanlage und verlorene Meldungen. `importing`/`uploadProgress` auf Modulebene; `importRecipe()` liest Ergebnis und Herkunft aus `useImportPages`, setzt bei Ablehnung `error`, meldet Erfolg und Warnungen selbst per Toast und leert den Zustand vor der Navigation. `imported` schließt nur noch den Dialog. Schließen während des Speicherns bleibt erlaubt und ist sicher: Wiederöffnen zeigt „wird gespeichert“ mit gesperrtem Knopf. Tests: Schließen + Wiederöffnen während des Imports (ein POST, Toast kommt, danach leer), zweite Composable-Instanz während des Speicherns, `useRecipeImport.spec.ts` auf die neue API umgestellt (+2) → `63f1b5f`
- Runde 1, 2: Sortable mit `disabled` angelegt; neuer `ImportPageList.spec.ts` (+2: gesperrt angelegt und freigegeben, schmal ohne Sortable) → `1f45066`
- Runde 1, 3: `logout()` ruft `resetImport()` vor `clearUserData()`; Test mit gescheitertem Redirect (+1) → `e47debd`
- Runde 1, 4: Verwerfen leert auch `rawJson`; Test (+1) → in `63f1b5f`
- Rule `ai-import.md`: Lebensdauer präzisiert (Schließen, Routenwechsel ja; Logout, Neuladen nein; Import-Status; Toast ohne Komponente) → `0d96575`

## Abweichungen vom Auftrag
- **◀▶ immer, nicht nur auf Touch:** Die Pfeile sind auch am Desktop sichtbar (Tastatur, Barrierefreiheit). Ziehen kommt ab 768 px hinzu (`useMediaQuery`).
- **FAB-Eintrag „AI-Import“ → „KI-Import“** in `HomeView.vue` und Fehlermeldungen in `api/ai.ts` („Der KI-Import …“): gleicher Begriff wie der neue Titel. Sonst ist `HomeView.vue` nur am Dialog geändert.
- **Texte nach A-02:** Reiter „Fotos“ und „Text oder Link“, Knopf „Fotos wählen“ bzw. „Seite hinzufügen“, beide Wege „Erkennen“ (statt „Rezept erkennen“ und „Rezept extrahieren“), Erfolg „Rezept erkannt“. „Rezept importieren“ bleibt als Schritt bis 7.1.
- **Dauerhinweis:** „Das kann bis zu zwei Minuten dauern. Der Dialog darf geschlossen werden.“ Abgeleitet aus dem Zeitbudget (Backend 120 s, Client 135 s). Das Backend loggt keine Dauer, Produktionslogs lagen nicht vor; eine typische Dauer ist deshalb nicht genannt.
- **Screenshot-Harness erweitert:** `clicks` nimmt jetzt auch Upload- und Scroll-Schritte; ohne Upload ließ sich der Dialog mit drei Seiten nicht fotografieren. Mock-Verzögerungen laufen mit `unref`.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Backend rechnet nach Abbruch weiter** (hinzunehmen laut Auftrag): Die OpenAI-Anfrage läuft bis zu 120 s weiter und verbraucht Tokens; die Antwort verwirft der Client. Backend-Abbruch war ausgeschlossen.
- **Toter Schalter „Bild herunterladen und lokal speichern“** im Ergebnis: `downloadImage` wird nirgends ausgewertet, `downloadingImage` nie gesetzt (das Backend lädt `imageurl` laut `useRecipeImport` selbst). Vorschlag: entfernen oder anbinden, XS, passt zu 7.1.
- **`AdminSettings.vue` sagt noch „AI-Import“** (Verwaltung, U.9 läuft dort parallel): mit U.10 (Glossar) angleichen, XS.
- **Sortable-Muster herauslösen** (`SectionCard.vue`, `Edit.vue`, `ImportPageList.vue`): Composable für „DOM zurücksetzen, Index melden“, S.
- **Bündelgröße:** `oidc.ts` importiert jetzt `useImportPages` (zieht `api/ai`, `imageResize`, `js/recipes` mit `js-yaml` in den Haupt-Chunk). Precache 1227 → 1233 KiB, enthält aber auch U.4. Falls relevant: Reset per Ereignis/Registry statt Import, XS.
- **Kontrast der Umrissknöpfe im Dunkelmodus:** deaktiviertes ◀ der ersten Seite unterscheidet sich kaum von aktiven Pfeilen (Bootstrap-`secondary` auf dunklem Grund); gehört zu X-02/U.10.

## Status je Roadmap-Punkt
- `U.7` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.7 KI-Import glätten · 2026-11-23 · 0d96575`
