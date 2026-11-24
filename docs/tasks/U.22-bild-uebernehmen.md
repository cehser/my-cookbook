# Auftrag U.22: „Bild übernehmen“ für Bearbeiter

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt U.22 · Basis: `main@becd309` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Hat ein Rezept nur ein verlinktes Bild (`data.imageurl` auf einer fremden Seite, kein gespeichertes Foto), sieht ein Bearbeiter den Hinweis „Bild nur verlinkt“. Mit „Bild übernehmen“ lädt der Server das Bild herunter und speichert es als eigenes Foto. Danach hängt das Rezept nicht mehr an der fremden Seite.

Heute geht das nur gesammelt für Admins in der Wartung (`migrate-images`, U.9). Der Download beim Speichern (`_auto_download_imageurl`) scheitert laut Konzept 6.3 auch bei neuen Importen.

## Erst lesen
1. `docs/plans/konzept-profil-verwaltung.md` 6.3, „Zuschnitt laut Roadmap“, Teil E6
2. `docs/tasks/U.9.bericht.md` (externe Bilder, Zählung, `_external_image_filter`)
3. Backend:
   - `routes/admin_images.py` (`migrate_image_urls`, `_external_image_filter`)
   - `routes/recipes.py` (`_auto_download_imageurl`)
   - `services/images.py` (`download_and_store_image`)
   - Rechte (`require_editor`, Rule `backend-db.md`)
4. Frontend:
   - Rezeptansicht (`Recipe.vue`, ⋮-Menü über `AppMenu`, `own_picture_src`)
   - Editor (`EditImage.vue`, `useEditImages` aus 7.1)
   - Bild-Cache-Regeln (Rule `frontend.md`)

## Auftrag
1. **Fehlerursache erst klären:** Warum scheitert `download_and_store_image` bei neuen Importen? Typische Gründe sind fehlender bzw. geblockter User-Agent, Weiterleitungen, `Content-Type` oder Größe. Mit 2–3 typischen Rezeptseiten testen, öffentliche Bild-URLs, nur lesend. Die Ursache beheben, soweit es im Downloader liegt. Befund im Bericht.
2. **Endpunkt** `POST /v1/recipes/{id}/image-from-url` (Bearbeitungsrecht wie `PUT /recipes/{id}`):
   - lädt `data.imageurl` herunter und speichert es als Foto (`kind` Foto)
   - leert danach `imageurl`, wie bei der Sammelmigration
   - Antwort: das aktualisierte Rezept bzw. die Bild-ID
   - Fehler mit Klartext-`detail`: nicht erreichbar, kein Bild, zu groß
   - Gemeinsamer Code mit `migrate_image_urls`, keine Kopie.
3. **Sicherheit beim Download (SSRF):**
   - nur `http(s)`
   - keine Ziele in privaten, Loopback- oder Link-Local-Netzen, auch nicht nach einer Weiterleitung
   - Zeitlimit und Größenlimit wie bei Uploads
   - Gilt für den neuen Endpunkt und für die bestehenden Download-Pfade.
4. **Frontend:**
   - In der Rezeptansicht (für Bearbeiter) und im Editor erscheint der Hinweis „Bild nur verlinkt“ mit dem Knopf „Bild übernehmen“, solange kein eigenes Foto da ist und `imageurl` gesetzt ist.
   - Nach Erfolg zeigen Ansicht und Liste das neue Foto, mit Toast.
   - Bei Fehler: Meldung, `imageurl` bleibt.
   - Leser sehen den Hinweis nicht, die Leseansicht bleibt ruhig.
   - Offline ist der Knopf deaktiviert, mit Hinweis.
5. **Tests:**
   - Backend: Erfolg mit gemocktem Download, Recht (403 für `readonly`), kein `imageurl` (422), Download-Fehler, SSRF-Ziele (privat, Loopback, Weiterleitung dorthin) werden abgelehnt
   - Frontend: Sichtbarkeit nach Rolle und Zustand, Erfolg, Fehler, offline
6. **Doku:** Rule `backend-db.md` (Download-Regeln, SSRF), Konzept 6.3: E6 vollständig

## Ablage
- Backend: Download-Logik in `services/images.py` (gemeinsam), Route in `routes/recipes.py` oder `routes/images.py`
- Frontend: Hinweis als kleine Komponente unter `components/recipe/ui/`, im Editor in `EditImage.vue`

## Nicht in diesem Auftrag
- Sammelmigration in der Wartung ändern (außer dem gemeinsamen Code)
- Bildsuche, fremde Bilder ohne `imageurl`

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **SSRF** ist der eigentliche Risikopunkt: Bisher löste nur ein Admin Downloads aus, ab jetzt jeder Bearbeiter. Die Prüfung auf private Ziele muss nach dem Auflösen des Hostnamens und nach jeder Weiterleitung greifen (DNS-Rebinding beachten: aufgelöste IP prüfen und genau diese verbinden, oder Weiterleitungen selbst verfolgen).
- **Bild-Cache:** Bild-URLs sind unveränderlich (CacheFirst); ein neues Foto bekommt eine neue ID, nichts überschreiben.
- **U.23 läuft parallel** (`SharedRecipe.vue`, Token-CSS). Keine Überschneidung erwartet. W.50 räumt `recipe_pictures` im Store weg; hier nichts davon nutzen.
- **Windows ARM64 und DB-Tests:** Rule `backend-tooling.md`.
- **Testreihenfolge:** zufällig, dauerhaft an (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Ursache des Download-Fehlers benannt und, wo möglich, behoben
- Endpunkt mit Rechten, Fehlertexten und SSRF-Schutz, getestet
- Hinweis und „Bild übernehmen“ für Bearbeiter in Ansicht und Editor
- Verifikation gemäß Projekt-CLAUDE.md (Frontend, Backend mit DB-Tests)
