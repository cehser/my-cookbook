# Auftrag W.85: `changeEntry` ohne `write` darf nichts ändern

> Erstellt 2026-11-26 vom Master · Roadmap: `ROADMAP.md` Punkt W.85 · Basis: `main@0746c52` · Aufwand: XS · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
`changeEntry` in `frontend/src/store/pendingUpdates.ts` hält, was sein Kommentar verspricht: „ohne `write` (oder ohne Eintrag) wird nichts geschrieben“.

## Befund (Bericht W.82, Master am Code nachvollzogen)
- `change()` gibt `outcome.next ?? old` an `idb-keyval` `update()` zurück. `update()` schreibt immer, auch den alten Wert.
- `changeEntry` reicht `fn` den Eintrag **aus `entriesOf(old)`**. Ändert `fn` ihn an Ort und Stelle und liefert kein `write`, landet die Änderung trotzdem in der IndexedDB, sofern `entriesOf` dieselben Objekte zurückgibt. Das prüfen.
- Heute harmlos: Kein Aufrufer ändert ohne `write`. Die Gegenprobe aus W.77 blieb deshalb grün. Die Falle bleibt für künftige Aufrufer.

## Auftrag
1. **Verhalten an den Kommentar angleichen:** Ohne `write` (oder ohne Eintrag) bleibt der gespeicherte Stand unverändert, auch wenn `fn` den übergebenen Eintrag verändert hat.
   - Zum Beispiel: `fn` bekommt eine Kopie (`structuredClone` bzw. `deepCopyJSON`), geschrieben wird nur mit `write`.
   - Oder `change` gibt ohne `next` ausdrücklich den unveränderten Altwert zurück, der vor `fn` gesichert wurde.
   - Die Lösung wählen und begründen. Kosten beachten: Der Eintrag enthält ganze Rezepte, also nur den einen Eintrag kopieren, nicht die Liste.
2. **Gleiches Muster prüfen** in `change()` selbst, in `pendingCreates.ts` (`updatePendingCreates`), `pendingDeletes.ts` und `pendingFavorites.ts`: Kann eine Änderung an Ort und Stelle ohne `next` gespeichert werden? Fundstellen nennen. Nur beheben, wo es ebenso klein ist; sonst als Folgepunkt.
3. **Spec** in `pendingUpdates.spec.ts`: `changeEntry` mit einer `fn`, die den Eintrag ändert und kein `write` liefert → gespeicherter Stand unverändert. Ohne die Behebung muss der Test rot sein. Der IDB-Mock muss dafür das Verhalten von `update()` nachbilden (schreibt den Rückgabewert); prüfen.
4. **Doku:** Kommentar von `changeEntry` und `change` passend zum Verhalten; Rule `frontend.md`, Absatz „Änderungen vormerken“, nur wenn nötig.

## Nicht in diesem Auftrag
- Änderungen am Ablauf der Übertragung

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- Die Änderungsfunktion bleibt synchron, `update()`-Transaktion wie bisher (W.55).
- Bestehende Assertions bleiben unverändert und grün.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- Ohne `write` ändert `changeEntry` nichts in der IndexedDB; Spec mit Gegenprobe
- Fundstellen gleichen Musters genannt
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
