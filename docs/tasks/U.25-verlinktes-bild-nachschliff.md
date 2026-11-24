# Auftrag U.25: Verlinktes Bild entfernen, kein Doppelfoto

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt U.25 · Basis: `main@7eecd38` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- **Entfernen:** Bearbeiter entfernen im Editor auch ein nur verlinktes Bild (`imageurl`), etwa einen toten Link (E6, zweiter Teil).
- **Kein Doppelfoto:** Ein verlinktes Bild wird nur übernommen, solange das Rezept noch kein eigenes Foto hat. Das gilt auf allen Wegen und auch bei gleichzeitigen Anfragen.

## Erst lesen
1. `docs/tasks/U.22.bericht.md` („Offen und Folgepunkte“), Konzept `docs/plans/konzept-profil-verwaltung.md` 6.3 (E6)
2. Rule `backend-db.md`, „Verlinkte Bilder (`imageurl`) übernehmen“; Rule `frontend.md`, „Bild nur verlinkt“ und „Fotos im Entwurf“
3. Backend:
   - `services/image_download.py` (`adopt_linked_image`, `linked_image_url`)
   - `routes/recipes.py` (`adopt_recipe_image`, `_auto_download_imageurl`, `_get_first_image_id`)
   - `routes/admin_images.py` (`_external_image_filter`: „ohne Foto“ gilt dort schon)
4. Frontend:
   - `components/edit/EditImage.vue` („Entfernen“ nur bei echtem Bild)
   - `composables/useEditImages.ts` (`deleteImage`, `pictureSrc`, Entwurf)
   - `js/linkedImage.ts`

## Auftrag
1. **Regel im Backend, an einer Stelle** (`adopt_linked_image` oder ein gemeinsamer Helfer):
   - Hat das Rezept schon ein Foto (`kind` Foto), wird nicht heruntergeladen.
   - Endpunkt `POST …/image-from-url`: **409** mit Klartext-`detail` („Rezept hat schon ein Foto.“), `imageurl` bleibt.
   - Speichern (`_auto_download_imageurl`): kein Download. Die `imageurl` wird geleert, das Foto gewinnt. Damit schickt ein ↶ oder alter Entwurf keine Übernahme mehr hinterher.
   - Sammelmigration: unverändert, der Filter schließt Rezepte mit Foto schon aus.
2. **Gleichzeitigkeit:** Zwei parallele Übernahmen bzw. Übernahme plus Speichern ergeben genau ein Foto.
   - Möglicher Weg: Prüfung und Ablage unter einer Zeilensperre auf das Rezept (`SELECT … FOR UPDATE`).
   - Die Sperre darf nicht über den Download gehalten werden (bis 30 s). Deshalb besser: erst laden, dann unter der Sperre neu prüfen und bei vorhandenem Foto die eben gespeicherten Dateien und die Zeile verwerfen.
   - Den Weg begründen.
   - Beleg per DB-Test wie W.50 (`tests/db/test_admin_users.py`, dritte Verbindung hält die Sperre).
3. **Editor: verlinktes Bild entfernen:**
   - Zeigt der Editor nur das verlinkte Bild, gibt es „Entfernen“.
   - Es markiert wie bei einem Foto erst für das Speichern. Beim Speichern ist `imageurl` leer; Vorschau danach leer bzw. Platzhalter, der Hinweis „Bild nur verlinkt“ verschwindet.
   - Rückgängig, Verwerfen und der Entwurf (`draftImages`) behandeln es wie das Entfernen eines Fotos.
   - Für vorgemerkte (lokale) Rezepte gilt dasselbe ohne Server.
4. **Frontend bei 409:** `store.adoptLinkedImage` behandelt 409 wie Erfolg ohne neues Foto. Das Rezept neu laden (`loadCompleteRecipe`), damit das vorhandene Foto erscheint. Kein Fehler-Toast, höchstens ein Hinweis.
5. **Tests:**
   - Backend: 409 mit Foto, Speichern mit Foto lädt nicht und leert `imageurl`, Gleichzeitigkeit (DB) ergibt ein Foto, kein Datei-Waise
   - Frontend: „Entfernen“ beim verlinkten Bild, Speichern sendet `imageurl` leer, Rückgängig und Entwurf, 409 beim Übernehmen
6. **Doku:** beide Rules nachziehen, Konzept 6.3 (E6 Teil 2 erledigt)

## Ablage
- Backend: Regel in `services/image_download.py`; Routen nur Aufrufe und Statuscodes
- Frontend: `useEditImages`/`EditImage.vue`; `Edit.vue` wächst nicht

## Nicht in diesem Auftrag
- Verlinkte Bilder in der Rezeptansicht entfernen (nur Editor)
- Sammelmigration ändern
- Fremde Bilder ohne `imageurl`, Bildsuche

## Entscheidungen, die ich treffe
- keine. Festgelegt sind „Foto gewinnt, `imageurl` wird beim Speichern geleert“ und „409 beim Endpunkt“.

## Fallstricke
- **Editor-Schnappschuss:** Nach der Übernahme gleicht der Editor `loadedSnapshot` an (U.22). Das Entfernen des Links muss `isDirty` richtig setzen und darf beim Verwerfen keinen alten Link zurückholen, der dann gespeichert würde.
- **Bild-Cache:** Bild-URLs sind unveränderlich. Ein verworfenes Doppelfoto darf nie ausgeliefert worden sein; Dateien erst nach dem Rollback löschen (Muster Gesamtimport in `backend-db.md`).
- **Windows ARM64 und DB-Tests:** Rule `backend-tooling.md`.
- **Testreihenfolge:** zufällig, dauerhaft an (W.48).
- **U.26 läuft parallel** (`js/quantity.ts`, Ansicht und PDF), keine Überschneidung erwartet.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- „Entfernen“ für verlinkte Bilder im Editor, mit Rückgängig und Entwurf
- Übernahme nur ohne Foto (409); Speichern mit Foto leert `imageurl` ohne Download
- Gleichzeitig genau ein Foto, per DB-Test belegt
- Verifikation gemäß Projekt-CLAUDE.md (Frontend, Backend mit DB-Tests)
