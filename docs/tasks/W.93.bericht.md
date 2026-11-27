# Bericht W.93: Modulweite Single-Flights in Specs entschärfen

> Branch `W.93-single-flights` · Basis `e6c10d7` (`main@ec98def` + Auftrag) · Stand `9dd47f2` · 2026-11-27 · Dauer: 11:44 – 12:06 (22 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
- Ein Test kann sich nicht mehr an den Lauf eines früheren Tests hängen. Dafür greifen zwei Mechanismen ineinander:
  - **(a) Läufe am Store:** `loadAll` und `transferPending` halten ihre Single-Flights jetzt je Store-Instanz (`WeakMap`) statt je Modul.
  - **(b) Läufe auf Modulebene:** Läufe unterhalb des Stores gelten je Tab und bleiben im Modul. Sie setzen sich nach jedem Test zentral zurück (`setupFiles`).
- Neuer Helfer `createFlight` (`js/singleFlight.ts`): Er ersetzt drei handgeschriebene Kopien des Musters „Single-Flight mit Nachlauf“ sowie drei Kopien von `x ??= …finally(x = null)`. Für (b) meldet er sich selbst an.
- Ein Wächter in `js/testReset.spec.ts` lässt Module scheitern, die auf Modulebene Lauf-Zustand halten, aber kein Zurücksetzen anmelden. Ein neues Single-Flight kann die Falle damit nicht unbemerkt wieder öffnen.
- Das Produktionsverhalten ist unverändert: Nachlauf je Tab, Web Lock und `ran`/`skipped`/`offline` bleiben. Im Build entfällt die Anmeldung, weil `onTestReset` nur bei `MODE === "test"` etwas tut.

## Bestandsaufnahme
Modulweite Zustände, die laufende Promises oder Läufe halten (`src/store`, `src/js`, `src/composables`, dazu `src/auth`):

| Fundstelle | Wirkt über Testgrenzen? | Lösung |
|---|---|---|
| `recipeStore.ts` `loadAllInFlight`/`loadAllRerun`, `transferInFlight`/`transferRerun` | ja, an den Store gebunden: Der Nachlauf lief mit dem alten Store (W.89) | (a) je Store über `flightsOf` (`WeakMap` → `createFlight`) |
| `createTransfer.ts` `transferInFlight` | ja: Der Lauf des neuen Stores (über `runTransfer`) bekam Ergebnis und `onCreated` des alten | `createFlight`, zurückgesetzt |
| `imageUploads.ts` `tail`/`waiting` | ja: `waiting` des alten Laufs (alte `onPhoto`) wurde geteilt, `tail` reihte hinter einen hängenden Lauf | `onTestReset`; `waiting` räumt nur den eigenen Platz |
| `queuedPhotos.ts` `inFlight`/`rerun` (+ `shown`, `notedDuringRead`) | ja: Ein Aufruf bekam den Lauf mit dem `apply` des alten Stores | `createFlight` mit Nachlauf, `resetQueuedPhotos` angemeldet |
| `pendingFavorites.ts` `sending` (Reihe `inOrder`) | ja: Ein hängender Versand blockiert die Reihe | `resetPendingFavorites` angemeldet |
| `auth/session.ts` `renewInFlight`, `callbackRun` | möglich (nicht store-gebunden); `session.spec` nutzt `vi.resetModules` | Erneuerung über `createFlight`, `callbackRun` per `onTestReset` |
| `usePendingUsers.ts` `running` (+ `fetched`, Scope) | möglich, nicht store-gebunden | `createFlight`, `resetPendingUsers` angemeldet |
| `toastStack.ts` `count`/`generation` | ja: Ein nie geschlossener Toast lässt `toastsVisible` im nächsten Test wahr | `resetToastStack` angemeldet |
| `scheduledDeletes.ts` Timer, `pendingDeletes.ts` `held`, `pendingCreates.ts` `removing`/`transferring`, `listSync.ts`, `idbCleanup.ts`, `swUpdate.ts`, `storageQuota.ts` | Merker bzw. Timer, kein Lauf, dem sich ein Aufruf anschließt | unverändert, eigene Resets in den jeweiligen Specs |

## Lösung und Begründung
- **(a) für store-gebundene Läufe.** Das ist der strukturelle Fix. Er gilt auch innerhalb eines Tests mit zwei Pinias und bei `vi.resetModules`, ohne Hilfe von außen. In Produktion gibt es einen Store je Tab, das Verhalten ist also identisch.
- **(b) für Läufe je Tab auf Modulebene.** Die Läufe in `createTransfer`, `imageUploads` usw. sollen tabweit genau einmal laufen, weil sie dieselbe IndexedDB bearbeiten. Je Store wäre fachlich falsch. Deshalb werden sie nach jedem Test zurückgesetzt:
  - `src/test/setup.ts` importiert nur `js/testReset.ts`. Das Modul hat keine Importe und keine Seiteneffekte.
  - Es wartet nicht auf laufende Läufe. Mit Fake-Timern hinge ein solches `afterEach` sonst.
- **Kombination nötig:** (a) allein behebt den W.89-Fall (Gegenprobe unten). Ohne (b) hinge sich aber der Lauf des neuen Stores eine Ebene tiefer an `createTransfer` bzw. `imageUploads` des alten.
- **Auffallen:** `createFlight` meldet sich selbst an. Handgeschriebener Lauf-Zustand fällt dem Wächter auf, wenn auf Modulebene ein `let` mit `Promise` im Typ oder Startwert steht oder eine Sammlung von Promises gehalten wird, ohne dass das Modul `onTestReset` aufruft. Gegenprobe: Ohne `onTestReset` in `imageUploads.ts` scheitert der Wächter mit `['../store/imageUploads.ts']`.
- **Alte Läufe stören neue nicht:** Jeder Lauf von `createFlight` hält seinen Nachlauf-Merker selbst, und nur der aktuelle räumt `current`. Ebenso räumt in `imageUploads` nur der eigene Platz `waiting`.

## Commits
- `adc5a5b` test(frontend): Helfer createFlight und Zurücksetzen nach jedem Test
- `9eb3af6` refactor(frontend): Single-Flights von loadAll und transferPending je Store
- `8e48b40` refactor(frontend): Läufe auf Modulebene in Specs je Test zurücksetzen
- `9dd47f2` docs(frontend): Regel für Single-Flights und Zurücksetzen in Specs
- Bericht

## Verifikation
- **W.89 nachgestellt** (Fix `1c58251` im Spec temporär zurückgenommen), `npx vitest run src/store/localUpdates.spec.ts --sequence.seed=1795769072441`:
  - Basis `e6c10d7`: 3 von 3 Läufen rot (`Ausfall des Tag-PUT …` → `expected 'changed' to be null`)
  - mit Lösung: 3 von 3 grün (37 Tests)
  - nur (a), `setupFiles` auskommentiert: 2 von 2 grün
- **Gegenproben der neuen Specs:**
  - `recipeStore.spec` „Single-Flights je Store (W.93)“ gegen den alten `recipeStore.ts`: beide Tests laufen in den Timeout
  - Wächter ohne `onTestReset` in `imageUploads.ts`: rot (siehe oben)
- **Ganze Suite mit 10 wechselnden Seeds:** alle grün, je 1575 Tests. Seeds: 1795777198564, 1795777219156, 1795777243615, 1795777288692, 1795777315781, 1795777326746, 1795777337985, 1795777348492, 1795777359232, 1795777370099. Dazu ein Lauf vor den Commits (Seed 1795776987378).
- **Frontend-Verifikation** auf `9dd47f2`:
  - `npm run lint:check` → grün (18 s)
  - `npm run typecheck` → grün (12 s)
  - `npm test` → 105 Dateien, 1575 Tests grün (Seed 1795777428808, 9,4 s)
  - `npm run build` → grün (44 s)
- Sichtprüfung: keine (keine Oberflächenänderung)
- Prüfzeit: ~8 min; größter Posten: die Seed-Serie (~3,5 min)
- **Tests:** +11 / −0 (`singleFlight.spec.ts` 5, `testReset.spec.ts` 4, `recipeStore.spec.ts` 2).
  - Suite vorher 1564 Tests (Bericht W.89, 16,9 s), nachher 1575 Tests, 9,3–42,8 s je nach Last; ohne parallele Last 9,4 s.
  - Langsamste Tests: `index.spec.ts` › „Eintrag der Startseite manual …“ 0,28 s; `useToast.spec.ts` › „Stapel (W.80) …“ 0,27 s.
- Prüfskripte: nur Scratchpad (Seed-Schleife per PowerShell, Rücknahme-Patch)

## Struktur und Doku
- **Neue Module:**
  - `js/singleFlight.ts` (~70 Zeilen): `createFlight`
  - `js/testReset.ts` (~20 Zeilen): `onTestReset`, `runTestResets`
  - `src/test/setup.ts`
- **Kleiner geworden:** `recipeStore.ts` (−9 Zeilen), `queuedPhotos.ts`. Keine Duplikate, drei Kopien des Musters weniger.
- **Rule `frontend.md`, „Testreihenfolge“:** W.89-Absatz aktualisiert, Regel für neue Single-Flights, Wächter, Grenzen (kein Warten; `let` ohne Typ fällt nicht auf; `vi.resetModules`).
- Der Abschnitt „Store-Module“ („`recipeStore.ts` hält … Single-Flights“) stimmt noch.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **Bestandsaufnahme über `src/auth`** erweitert (`session.ts`: Erneuerung, Callback). Dort liegt dasselbe Muster.
- **Produktionscode umgebaut, Verhalten gleich:** Die Single-Flights in `createTransfer`, `queuedPhotos`, `session` und `usePendingUsers` laufen jetzt über `createFlight`. Zwei Kleinigkeiten weichen ab:
  - Der Lauf gilt schon vor dem ersten synchronen Schritt als aktiv. Vorher wurde die Variable erst nach dem synchronen Teil gesetzt.
  - `queuedPhotos` leert `notedDuringRead` nur noch zu Beginn jedes Durchgangs, nicht zusätzlich am Ende. Ein Eintrag wird nur innerhalb eines Durchgangs gelesen.
- **Zentraler Reset auch für Bestehendes:** `resetPendingUsers` und `resetToastStack` laufen jetzt nach jedem Test in allen Specs, nicht nur in ihren eigenen. Alle Specs bleiben grün, auch `App.spec` (W.91 ändert sie parallel, ich habe sie nicht angefasst).

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Alte Läufe laufen weiter:** Das Zurücksetzen verhindert nur das Anhängen. Ein nicht abgewarteter Lauf kann im nächsten Test noch Mocks aufrufen, etwa Aufrufzähler von `recipeApi.update`. Das ist eine andere Fehlerklasse, mir ist derzeit kein Fall bekannt. Die Stellen aus dem Befund (`localUpdates.spec.ts` um Z. 433, 547, 1005) können sich nicht mehr anhängen; umgebaut habe ich sie nicht (laut Auftrag nur das Nötige).
- **Grenzen des Wächters:** Ein `let` ohne Typ, das einen Lauf hält, erkennt er nicht, ebenso wenig Modulzustand in `.vue`-Dateien (dort gibt es nur `<script setup>`, also Zustand je Instanz). Die Rule nennt beides.

## Status je Roadmap-Punkt
- `W.93` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.93 Modulweite Single-Flights in Specs entschärfen (Flights je Store, Reset je Test, Wächter) · 2026-11-27 · 9eb3af6`
