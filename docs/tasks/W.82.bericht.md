# Bericht W.82: Testlücken, Rezept beginnt oben, Toast-Farben

> Branch `W.82-tests-scroll-farben` · Basis `2df3a41` (HEAD vorher `e2c9b78`, nur `docs(roadmap)`) · Stand `<sha Bericht>` · 2026-11-26 · Dauer: 20:04 – 20:46 (42 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Die beiden Testlücken aus W.77 sind mit Specs und roter Gegenprobe geschlossen. Die Ursache des wackeligen `Edit.spec.ts` war ein Produktfehler in `useDraft`: Ein 2-s-Timer von `watchDebounced` überlebte den Abbau des Editors und schrieb später einen Entwurf in einen anderen Test. Er ist behoben, `Edit.spec.ts` lief danach 30 Mal mit wechselnden Seeds grün. Die Rezeptansicht scrollt beim Öffnen ausdrücklich nach oben. Toasts nutzen die Farb-Tokens: Hinweise neutral (auch „Rezept gelöscht.“, vorher türkis), Erfolg und Warnung gedämpft, Fehler rot.

## Commits
- `040005c` fix(frontend): Entwurf nach dem Abbau des Editors nicht mehr verzögert schreiben
- `2edf0be` test(frontend): changeId vor dem PUT persistiert (prepareSend)
- `26d475c` test(frontend): showCachedData übernimmt nur ohne verbindliche Daten
- `d74fc58` feat(frontend): Toast-Farben aus den Tokens statt Bootstrap-Varianten
- `ce0fc2b` fix(frontend): Rezeptansicht beginnt beim Öffnen oben
- `4d45513` test(frontend): Shots für Toast-Farben und Rezept beginnt oben
- `4016d60` docs(frontend): Toast-Farben, Rezept beginnt oben, verwaiste Timer
- `e616c95` fix(frontend): Abschnitts-Beobachter wiederholt nicht endlos (Mitnahme)
- (dieser Bericht)

## Verifikation
- `npm run lint:check` → 0 Fehler, 0 Warnungen (25 s)
- `npm run typecheck` → grün (18 s)
- `npm test` → Seed 1795722143608: 96 Dateien, 1459/1459 grün, Vitest `Duration` 11,37 s
- `npm run build` → grün (71 s mit npm-Start; Vite „built in 2.56s“ ist nur der letzte Schritt)
- **Wackeliger Test, Ursache:**
  - Vorher: 16 Läufe von `Edit.spec.ts`, 2 rot. Einmal ohne Seed-Ausgabe, einmal Seed 1528614173: „Abschnitte (U.19) › alter Entwurf: … Zeitpunkt bleibt“ mit `savedAt` = aktuelle Uhrzeit statt `2026-11-16T08:00:00Z`. Es war also ein dritter betroffener Test (12.6: „Verwerfen … Rückgängig“, W.77: „Kopfleiste … auch bei Konflikt“). Gemeinsam ist allen der Entwurf unter `draft:r1`.
  - Ursache: Der Test „Als Entwurf behalten scheitert (setItem)“ ändert das Rezept. Damit startet der 2-s-Timer von `watchDebounced`. Beim Abbau scheitert das Schreiben (gestubbtes `setItem`), danach stellt `afterEach` `localStorage` wieder her. `stop()` beendet nur den Watcher, nicht den Timer (VueUse 14.4, `debounceFilter` ohne Aufräumen beim Abbau, im Quelltext geprüft). 2 s später schreibt der Timer `draft:r1` mit neuem Zeitpunkt in den Test, der dann gerade läuft. Ob ein Test getroffen wird, hängt von Laufzeit und Reihenfolge ab. Deshalb ist der Fehler mit demselben Seed nicht reproduzierbar.
  - Beleg vor der Korrektur: Der neue Spec in `useDraft.spec.ts` ist rot (`expected '{"savedAt":"2026-11-17T13:20:02.000Z"…' to be null`), danach grün.
  - Nachher: 30 Läufe `Edit.spec.ts` mit wechselnden Zufalls-Seeds, 30/30 grün. Die ersten 15 liefen parallel zu 8 vollen Suiten (alle 8 grün, Last).
  - Zwei `render()` in einem Test (Verdacht aus W.77) sind nicht die Ursache. Die erste Instanz bleibt bis `afterEach` gemountet, das ist harmlos.
- **Gegenproben** (Fehler eingebaut, danach zurückgesetzt, Arbeitsbaum sauber):
  - `prepareSend` schreibt nicht mehr vor dem PUT, sondern danach → der neue Test ist rot (`expected [ [] ] to deeply equal [ Array(1) ]`). Im ganzen `src/store` zusätzlich 10 rot. Hinweis: Mit `write: undefined` allein bleibt alles grün, siehe Befund unten.
  - `showCachedData` ohne `dataSource !== "none"` → 2 rot (`api`, `cache`)
  - `RecipeDisplay` alter Stand → rot (20 statt 10 Abfragen: zwei parallele Schleifen)
  - `Recipe.vue` ohne Scroll beim Mount → Spec rot. **Im Harness (Chromium) begann das Rezept trotzdem oben**, auch mit einem vorgemerkten, sofort vollständigen Rezept (Scratchpad-Shot). Die Beobachtung aus W.71 ließ sich hier also nicht nachstellen. Vermutlich rendert die Ansicht beim Mount zuerst kurz (Ladezustand), und der Browser klemmt die Position auf 0. Die Korrektur macht das Verhalten davon unabhängig. Am iPhone ist es nicht geprüft.
- **Kontraste** (WCAG-Formel, Skript im Scratchpad; wo es überlappt, gleich der bestehenden Tabelle), hell / dunkel:
  - Hinweis: Text / Fläche 14,72 / 12,12, Rand / Seite 3,68 / 4,19, Fortschritt 5,65 / 5,66
  - Erfolg: Text, Rand, Fortschritt 5,32 / 7,69
  - Warnung: 7,28 / 8,22
  - Fehler: Text / Rot 5,44 / 5,94
  - Kreuz: mindestens 5,44 (auf Rot hell)
  - Knopf „Rückgängig“: 11,89 / 9,46
- **Sichtprüfung:** Shots unter `docs/plans/w82/`:
  - `{iphone,desktop}-{hell,dunkel}-toast-{hinweis,erfolg,warnung,fehler}.png`: alle vier Arten. Im Dunkelmodus ist das Kreuz weiß, auf Rot dunkel.
  - `{iphone,desktop}-hell-home-rezept-oben.png`: Startseite ganz unten → „Zwiebelkuchen“ beginnt oben.
  - `…-home-rezept-zurueck.png`: Zurück → Startseite wieder an der gemerkten Stelle (unverändert W.79).
- Prüfzeit: ~2,5 min (Lint 25 s, Typecheck 18 s, Tests 14 s, Build 71 s); größter Posten: Build. Dazu Wiederholungsläufe ~12 min im Hintergrund.
- Tests: +8 / −0. Die Suite vorher wurde nicht gemessen (W.71: 12,95 s), nachher 11,37 s. Langsamste: `useToast` „zeigt die Meldung an und blendet sie nach 5 s aus“ 0,34 s, `useToast` „Stapel (W.80)“ 0,26 s, `useToast` „Hover hält den Countdown an …“ 0,18 s.
- Prüfskripte: Shots wiederholbar in `frontend/scripts/shots/scenarios/toast.ts` und `home.ts` (`home-rezept-oben`, `home-rezept-zurueck`). Wiederholungsschleife (`loop.ps1`) und Kontrastrechnung (`contrast.mjs`) nur im Scratchpad.

## Struktur und Doku
- Neu: `scripts/shots/scenarios/toast.ts` (~75 Zeilen). Im Harness gibt es einen neuen Schritt `{ waitFor }` (`types.ts`, `run.ts`). `recipeStore.spec.ts` ist um ~50 Zeilen gewachsen (wie beauftragt nicht aufgeteilt). Keine bewussten Duplikate.
- Nachgetragen:
  - `.claude/rules/frontend.md`: Toast-Farben, „Rezept beginnt oben“, `useDraft` nach dem Abbau, Timer als typische Ursache wackeliger Tests
  - `.claude/rules/screenshots.md`: `waitFor`, Thema `toast`
  - `docs/DEVELOPMENT-GUIDELINES.md` 6.5: Toasts in der Bootstrap-Abbildung, fünf Zeilen in der Kontrasttabelle

## Mitgenommen
- `e616c95` `RecipeDisplay.observeStepSections`: Ohne Schrittabschnitte wiederholte sich die Suche alle 100 ms endlos, auch nach dem Abbau. Jeder Rezeptwechsel startete eine weitere Schleife daneben, die dann auch Elemente einer anderen Seite hätte beobachten können. Jetzt läuft höchstens ein Timer, beim Abbau wird er gelöscht. Test mit Gegenprobe. Es ist dasselbe Muster wie die Ursache von W.82 · XS

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Neue Tokens: keine. Toasts nutzen vorhandene Paare (`surface-raised`/`text`, `success-bg`/`success`, `warning-bg`/`warning-text`, `danger`/`text-on-danger`).
- Toasts tragen keine `variant` mehr, sondern eigene Klassen (`toastClass`), statt die Varianten auf `text-bg-*` abzubilden. Grund: Bootstrap setzt `text-bg-*` mit `!important` und `color: #000`. Eine Abbildung hätte Gegen-`!important` und RGB-Tripel je Theme gebraucht. Der Typ `ToastVariant` erlaubt nur noch `info`, `success`, `warning` und `danger`. Kein Aufrufer nutzte etwas anderes. Die Vorgabe ist jetzt `info` statt `primary`.

## Nachgetragen in Specs/Plänen
- nichts (Shots unter `docs/plans/w82/`)

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **`changeEntry` ohne `write` schreibt trotzdem** (`store/pendingUpdates.ts`, `change`): `update()` von idb-keyval schreibt immer, `change` liefert dann `old` zurück. Eine Änderung an Ort und Stelle wird also auch ohne `write` gespeichert. Der Doc-Kommentar sagt das Gegenteil. Heute ist das harmlos, weil `prepareSend` ohne `write` nichts ändert. Es erklärt aber, warum die Gegenprobe in W.77 grün blieb. Vorschlag: Doku korrigieren oder ohne `write` die unveränderte Kopie zurückgeben · XS
- **Am iPhone prüfen (PO):** Rezept aus der gescrollten Startseite öffnen, es beginnt oben. Danach Zurück, ohne Sprung und ohne Animation.

## Status je Roadmap-Punkt
- `W.82` fertig
- `W.83` fertig (Gerät nicht geprüft, siehe oben)
- `W.84` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.82 Testlücken prepareSend/showCachedData, Edit.spec stabil (Ursache: Entwurfs-Timer nach Abbau) · 2026-11-26 · 040005c`
`- [x] W.83 Rezeptansicht beginnt oben · 2026-11-26 · ce0fc2b`
`- [x] W.84 Toast-Farben aus Tokens · 2026-11-26 · d74fc58`
