# Auftrag W.89: Wackelnder Tag-Test, Upload nach Verwerfen

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkte W.89, W.90 · Basis: `main@e60c274` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- **W.89:** Der Test `store/localUpdates.spec.ts` › „Ausfall des Tag-PUT → vorgemerkt mit dessen Revision; später genau ein PUT mit Basis“ (12.9) ist unabhängig von der Testreihenfolge grün.
- **W.90:** Wird eine Upload-Vormerkung während eines Laufs verworfen, lädt der Lauf nichts mehr davon hoch.

## Befund
- **W.89** (Bericht W.86, Master nachgestellt): Auf `main@e60c274` mit `npx vitest run src/store/localUpdates.spec.ts --sequence.seed=1795769072441` ist der Test rot, etwa 1 von 25 Läufen. Ursache offen: geteilter Modulzustand, nicht abgewartete Promises, Timer oder Mocks, die zwischen Tests stehen bleiben.
- **W.90** (Bericht W.86): `run` in `store/imageUploads.ts` arbeitet die Seiten seiner Lesung zu Beginn ab. Seit W.86 entsteht ein verworfener Eintrag nicht neu (`removeQueuedUpload`), die übrigen Seiten der Lesung gehen aber trotzdem hoch. Verworfen wird etwa über „Meine verwerfen“, Löschen des Rezepts (`forgetRecipeImages`) oder Umzug (`moveRecipeImages`).

## Erst lesen
- Rule `.claude/rules/frontend.md`: Testreihenfolge (W.48), „Fotos nach dem Speichern“ (Upload-Lauf seit W.86, `afterUploads`)
- Berichte `docs/tasks/W.86.bericht.md` (Folgepunkte), `docs/tasks/W.82.bericht.md` (Muster eines wackligen Tests: Ursache statt Wiederholung)
- Code: `store/localUpdates.spec.ts`, `store/imageUploads.ts`, `js/draftImages.ts`, `js/idbUpdate.ts`

## Auftrag
1. **W.89:** Ursache des Reihenfolge-Fehlers finden und beheben, nicht mit Wiederholungen kaschieren. Mit dem Seed oben belegen (vorher rot, nachher grün), dazu die Datei mindestens 30 Mal mit wechselnden Seeds grün. Die anderen Tests im selben `describe` auf dasselbe Muster prüfen.
2. **W.90:** Vor jedem Upload-Schritt prüfen, ob der Schritt noch vorgemerkt ist: Foto mit derselben `photoId`, Seite mit derselben Kennung. Ist er weg, überspringen; ist der Eintrag ganz weg, das Rezept im Lauf beenden.
   - Die Prüfung nur lesend und ohne Blob-Daten, wenn möglich. Sonst die Kosten nennen.
   - Ein Rest bleibt: Ein Upload, der bei der Prüfung schon läuft, geht noch hoch. Im Bericht nennen.
   - Spec mit Gegenprobe: während des Uploads des Fotos verworfen → keine weitere Seite hochgeladen; einzelne Seite entfernt → nur diese übersprungen.
3. **Doku:** Rule `frontend.md`, Absatz „Fotos nach dem Speichern“.

## Nicht in diesem Auftrag
- Andere wacklige Tests außerhalb von `localUpdates.spec.ts`. Fundstellen nennen.
- Serverseitiges Aufräumen bereits hochgeladener Bilder

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **W.87** läuft parallel und ändert `store/localUpdates.spec.ts` (+15 Zeilen, anderer Block). Ist W.87 vorher gemergt, `main` hereinholen.
- **Transaktionen** wie in W.86: Änderungen per `updateOrDelete`, synchron in der Änderungsfunktion.
- **Testreihenfolge** ist zufällig (W.48). Der Modulzustand `tail` bzw. `waiting` in `imageUploads.ts` wird zwischen Tests geteilt.

## Checkpoints
- keine

## Abnahme
- W.89: Ursache benannt, Seed `1795769072441` grün, mindestens 30 Läufe mit wechselnden Seeds grün
- W.90: verworfene Teile werden nicht mehr hochgeladen; Spec mit Gegenprobe
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
