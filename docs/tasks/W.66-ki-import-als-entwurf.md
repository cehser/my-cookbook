# Auftrag W.66: KI-Import bei geschlossenem Dialog als Entwurf mit Toast

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt W.66 · Basis: `main@b796d6a` (parallel zu W.65, PO 2026-11-24) · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Wer den KI-Import-Dialog während der Erkennung schließt, erfährt sofort, ob der Import geklappt hat. Das Ergebnis geht nicht mehr verloren:
- Ein erfolgreicher Import liegt sofort als neuer Entwurf in Home unter „Entwürfe“, und ein Toast meldet ihn mit „Öffnen“.
- Ein Fehler erscheint als Toast.

Heute bleibt das Ergebnis nur im Speicher (`useImportPages`). Sichtbar wird es erst beim erneuten Öffnen des Dialogs, und nach einem Neuladen ist es weg. Gestaltung Option A, PO 2026-11-24.

## Erst lesen
1. Frontend, Import:
   - `composables/useImportPages.ts` (Modulzustand, `recognize`, `result`, `error`)
   - `components/features/AIRecipeImport.vue` (`watch(result)` → `openInEditor` bei offenem Dialog; Ergebnisanzeige beim Wiederöffnen)
   - `components/features/ImportStatus.vue` (Hinweis „Der Dialog darf geschlossen werden.“)
   - `composables/useRecipeImport.ts` (`openInEditor`)
2. Frontend, neue Rezepte und Entwürfe:
   - `composables/useNewRecipe.ts` (`stageNewRecipe`, Vorlage nur im Speicher)
   - `composables/useDraft.ts`, `composables/useDraftIndex.ts` (Format, Schlüssel je `sub`, `isNew`)
   - `js/draftImages` bzw. `store/draftImages` (Vorlagen-Blobs zum Entwurf)
3. `views/HomeView.vue` (Sektion „Entwürfe“), `composables/useToast.ts`
4. Rule `.claude/rules/frontend.md`: „Entwurf“, „Aufräumen beim Start“, Glossar in `docs/plans/konzept-editor.md`

## Auftrag
1. **Offen oder geschlossen:**
   - Endet die Erkennung bei offenem Dialog, bleibt alles wie heute: direkt in den Editor.
   - Ist der Dialog geschlossen oder die Startseite verlassen, gilt das Folgende.
   - Den Zustand „Dialog offen“ dort erfassen, wo das Ende der Erkennung bekannt ist, ohne Kopplung an die Komponente über Mount-Zustände, die beim Routenwechsel verloren gehen.
2. **Entwurf schreiben:**
   - Das erkannte Rezept wird als neuer Entwurf gespeichert, im selben Format und unter demselben Schlüssel, den der Editor für ein neues Rezept schreibt. Es erscheint also in Home unter „Entwürfe“ und öffnet über den vorhandenen Link im Editor mit „Verlassen fragt“.
   - Beim Foto-Weg gehen die Seiten als Vorlage mit, über denselben Speicher wie Entwurfsfotos.
   - Keine zweite Entwurfslogik: Den Schreibweg des Editors herauslösen bzw. wiederverwenden.
3. **Toast:**
   - Erfolg: „Rezept erkannt: <Titel>“ mit Aktion „Öffnen“, die zum Entwurf im Editor führt.
   - Fehler: Meldung wie heute im Dialog (`aiErrorMessage`), ohne Aktion bzw. mit „Erneut versuchen“, falls das ohne Umbau geht.
   - Abbruch durch den Nutzer: kein Toast.
4. **Aufräumen:**
   - Danach Ergebnis und Eingabe im Importzustand leeren (wie `openInEditor`), damit der Dialog beim Wiederöffnen nicht dasselbe Rezept noch einmal anbietet.
   - Die Rohantwort für Admins bleibt wie heute stehen.
5. **Hinweistext** in `ImportStatus.vue`: „Das kann bis zu zwei Minuten dauern. Du kannst den Dialog schließen, das Rezept erscheint dann unter Entwürfe.“ Sinngemäß; Glossar beachten.
6. **Ohne Sitzung bzw. `sub`:**
   - Kann kein Entwurf geschrieben werden (Lesefehler, kein `sub`), bleibt das Ergebnis wie heute im Dialog.
   - Der Toast weist dann darauf hin, z. B. „Rezept erkannt, im KI-Import öffnen“.
7. **Doku:** Rule `frontend.md` (KI-Import, Entwurf) und Konzept bzw. Glossar, falls dort beschrieben.

## Tests
- Dialog offen → Editor wie heute, kein Entwurf vor dem Editor, kein Toast
- Dialog geschlossen:
  - Entwurf liegt vor (Index zeigt ihn, Titel stimmt)
  - Toast mit „Öffnen“ führt zum Editor mit dem Rezept
  - Importzustand geleert
- Foto-Weg geschlossen → Vorlagen-Blobs am Entwurf
- Fehler bei geschlossenem Dialog → Toast mit Meldung, kein Entwurf
- Abbruch → nichts
- Neuladen nach dem Ergebnis (Modulzustand weg) → Entwurf weiter da
- Entwurf nicht schreibbar → Ergebnis bleibt im Dialog, Toast mit Hinweis

Screenshots, Szenario je nach Ablauf `home` bzw. `ki-import`:
- Toast nach Import bei geschlossenem Dialog
- Home mit dem neuen Entwurf
- je bei 390 px und Desktop

## Nicht in diesem Auftrag
- Import serverseitig fortsetzen, wenn die App geschlossen wird (Job-Warteschlange)
- Benachrichtigung per Push
- Bild beim URL-Import (W.65)

## Entscheidungen, die ich treffe
- keine. Option A ist entschieden.

## Fallstricke
- **`stageNewRecipe` legt nur im Speicher bereit.** Den Entwurf schreibt heute erst der Editor beim Öffnen. Der neue Weg muss das dauerhaft Gespeicherte erzeugen, das der Editor beim Öffnen eines Entwurfs erwartet: Inhalt, `isNew`, Vorlagen. Beim späteren Öffnen über Home darf es weder einen doppelten Eintrag noch einen Verlust der Vorlagen geben.
- **Entwürfe je `sub`** (Rule): Nur für den angemeldeten Nutzer schreiben, `sub` vorher auflösen.
- **Aufräumen beim Start** (`idbCleanup`): Vorlagen eines neuen Entwurfs dürfen nicht als verwaist gelten.
- **Toast-Aktion bei gewechselter Route:** Der Toast liegt global, die Aktion navigiert per Router; nicht an die Startseite gebunden.
- **W.65 läuft parallel** und ändert Backend-Import, Ergebnisschema (`image_source`) und den Hinweis an der Bildvorschau; ggf. auch `useImportPages`. Änderungen dort klein halten. Kommt es zum Konflikt, holt der Umsetzer nach dem Merge von W.65 `main` herein (Master meldet sich). W.65 (`image_source`, Hinweis an der Vorschau) geändert. Der Herkunftshinweis gilt nur bis zum Speichern; im Entwurf mitnehmen, nur wenn das ohne neues Feld am `Recipe` geht, sonst weglassen und im Bericht nennen.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Bei geschlossenem Dialog: Entwurf in Home und Toast mit „Öffnen“; Fehler als Toast; Ergebnis übersteht Neuladen
- Bei offenem Dialog unverändert
- Tests wie oben, Screenshots im Bericht
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
