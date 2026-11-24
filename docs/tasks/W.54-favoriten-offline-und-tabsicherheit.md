# Auftrag W.54: Favoriten offline, Vormerkungen tabsicher

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkte W.54, W.55 · Basis: `main@3535d93` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- **W.54:** Ein offline (oder bei Ausfall) gesetzter bzw. entfernter Stern geht nicht mehr verloren. Er wird vorgemerkt und mit Netz übertragen. Bis dahin überschreibt der Listenabruf ihn nicht.
- **W.55:** Die Vormerkungen `pendingCreates` und `pendingDeletes` verlieren keine Einträge mehr, wenn zwei Tabs gleichzeitig schreiben. Die Übertragung läuft nur in einem Tab zur Zeit.

## Erst lesen
1. `docs/plans/konzept-offline-bearbeitung.md`:
   - 1.2 (Befunde Favoriten und Mehrere Tabs)
   - 3.1, Absatz „Mehrere Tabs“ (O13: `update()`, Lock `my-cookbook-transfer` mit `ifAvailable`)
   - 5 (Folgepunkte)
2. Rule `.claude/rules/frontend.md`: „Vormerkung“, „Löschen mit Rückgängig“, „Rechte … Cache je Nutzer“ (Favoriten je `sub`), „Aufräumen beim Start“
3. Code:
   - `store/recipeStore.ts` (`addFavorite`, `removeFavorite`, `loadFavorites`, `transferPending`)
   - `js/offlineCache.ts` (`readFavorites`/`writeFavorites`, `sameUser`)
   - `api/favorites.ts`
   - `store/pendingCreates.ts`, `store/pendingDeletes.ts` (`locked`-Ketten, `stillOpen`, `settle`)
   - `auth/session.ts` (Muster `navigator.locks` samt Fake in `session.spec.ts`)

## Auftrag
### W.54 Favoriten offline
1. **Vormerkung:**
   - Je Rezept der zuletzt gewünschte Zustand (`add`/`remove`), je Nutzer (`sub`, `sameUser`) in der IndexedDB.
   - Schreiben über `update()` (wie W.55).
   - Fremde Nutzer bleiben unberührt.
2. **Stern:**
   - Er setzt den Zustand sofort wie heute.
   - Ohne Sitzung, offline oder bei Ausfall (alles außer 4xx) bleibt er vorgemerkt.
   - Bei Erfolg entfällt der Eintrag.
   - 4xx verwirft den Eintrag; 404 heißt: Rezept weg.
3. **Übertragung:** in `transferPending`, nach Löschungen und Anlagen, unter demselben Lock. Ein Favorit eines noch vorgemerkten (nicht angelegten) Rezepts wartet, bis es angelegt ist.
4. **Laden:** `loadFavorites` überlagert die Serverliste mit den offenen Vormerkungen, sowohl beim API- als auch beim Cache-Pfad. Der offline gesetzte Stern bleibt also sichtbar, bis er übertragen ist.
5. **Logout:** Die Vormerkung bleibt beim `sub`, wie bei den anderen Vormerkungen. Eine Rückfrage beim Abmelden kommt erst mit 12.9.
6. **Aufräumen:** Vormerkungen zu Rezepten, die der Server nicht kennt (Listenabruf aus der API), entfallen im bestehenden `idbCleanup`.

### W.55 Tabsicher
7. **Schreiben:** `pendingCreates` und `pendingDeletes` lesen, ändern und schreiben jeweils in einer IDB-readwrite-Transaktion (`idb-keyval` `update()`, Änderungsfunktion synchron). Die `locked`-Ketten bleiben nur, wo sie mehr schützen als den Lese-Schreib-Zyklus, z. B. `stillOpen` vor dem POST. Begründen, was entfällt und was bleibt.
8. **Übertragung unter Lock:** `store.transferPending` läuft ganz (fällige Löschungen, Anlagen, Favoriten, Uploads) unter `navigator.locks` `my-cookbook-transfer`, exklusiv, `ifAvailable: true`. Ein wartender Tab überspringt den Lauf. Ohne `navigator.locks` (happy-dom, alte Browser) wie heute. Den Lock so bauen, dass 12.5 ihn weiterverwendet.
9. **Invarianten unverändert:** Single-Flight, `settle`, `foreign`, Ersteller-Abgleich, Fristen, `held`. Die bestehenden Specs bleiben grün.

### Gemeinsam
10. **Tests:**
    - Favoriten:
      - offline setzen → vorgemerkt, sichtbar nach Neuladen, übertragen mit Netz
      - entfernen offline
      - add/remove hintereinander → nur der letzte Zustand
      - 4xx verwirft
      - fremder `sub` unsichtbar
      - Favorit eines vorgemerkten Rezepts wartet
    - Tabsicherheit:
      - zweiter Tab per `vi.resetModules` schreibt gleichzeitig in `pendingCreates`/`pendingDeletes` → kein Eintrag verloren
      - Lock-Fake: zweiter Tab überspringt den Lauf
      - ohne Locks läuft der Lauf wie heute
11. **Doku:**
    - Rule `frontend.md`: Absätze „Vormerkung“, „Löschen mit Rückgängig“ und ein neuer Absatz „Favoriten“
    - Plan 12: 1.2 und 5 als erledigt markieren; in 3.1 vermerken, dass der Lock aus W.55 stammt

## Ablage
- Favoriten-Vormerkung als eigenes Modul `store/pendingFavorites.ts`; `recipeStore.ts` hält nur Aufrufe
- Lock als kleiner Helfer, z. B. `store/transferLock.ts`

## Nicht in diesem Auftrag
- `pendingUpdates` und Offline-Bearbeitung (12.x)
- Abmelde-Rückfrage (12.9)
- Backend-Änderungen (der Favoriten-Endpunkt ist idempotent)

## Entscheidungen, die ich treffe
- keine. Festgelegt sind eine eigene Vormerkung (nicht „Differenz beim nächsten Laden“) und „letzter Zustand gewinnt“.

## Fallstricke
- **`update()` verlangt eine synchrone Änderungsfunktion.** Ein `await` dazwischen beendet die Transaktion (TransactionInactiveError). Alles Asynchrone (Sitzung, `sub`) vorher auflösen.
- **Lese- und Schreibfehler der Vormerkung werden geworfen** (Rule „Vormerkung“). Das muss mit `update()` so bleiben, nie still schlucken.
- **Fake-IndexedDB in Specs:** Prüfen, ob die vorhandenen Mocks von `idb-keyval` `update()` abdecken. Sonst den Mock ergänzen, aber nicht die echte Transaktionssemantik vortäuschen. Die Tabsicherheit über zwei Modulinstanzen mit gemeinsamem Speicher testen.
- **WebKit:** Ob `update()` über Tabs hinweg in Safari sicher ist, ist unbestätigt (Plan 12, 12.10). Im Bericht nennen, nicht am Gerät prüfen.
- **Testreihenfolge:** zufällig, dauerhaft an (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Offline gesetzte bzw. entfernte Favoriten bleiben erhalten und werden übertragen; Tests wie oben
- Gleichzeitiges Schreiben zweier Tabs verliert keine Vormerkung; Übertragung nur in einem Tab
- Bestehende Specs grün, Invarianten unverändert
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
