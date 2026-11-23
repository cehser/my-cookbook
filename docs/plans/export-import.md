# Plan: Export/Import der Rezepte in der GUI

Stand: 2026-11-23 (11.1 und 11.2 umgesetzt) · Roadmap: 11.1, 11.2

## Ziel
Admins exportieren den gesamten Rezeptbestand als ZIP und spielen ihn wieder ein, z. B. zur Sicherung von Hand, für einen Umzug oder einen Neuaufbau.

## Entscheidungen (2026-11-14)
- **Berechtigung:** nur `admin`, UI in der Verwaltung, Abschnitt „Export und Import“ (`components/admin/AdminExportImport.vue` seit U.9: Gesamtexport und YAML-Import; Rezeptliste, Einzel-Export und „Speichern“ sind entfallen).
- **Umfang:** Rezepte, Tags, Bilder (Originale; nach W.28 auch Vorlagen mit `kind` und `sort_order`). Nicht enthalten: User, Favoriten, Share-Links, Site-Settings.
- **Konflikt bei gleicher `recipe_uuid`:** im Import-Dialog wählbar „Überspringen“ (Standard) oder „Überschreiben“.
- **Altlasten:** Der Einzel-Export (YAML je Rezept) bleibt, im ⋮-Menü der Rezeptansicht. Der Einzel-Import (YAML, nur in der Verwaltung, `AdminYamlImport.vue`) arbeitet seit 11.2 nach UUID: gültige `recipe_uuid`, die es auf dem Server gibt → Rückfrage „Überspringen / Überschreiben“ (PUT: Name, Inhalt, Tags; Bilder bleiben); unbekannt → Anlage mit dieser ID; fehlend, ungültig oder Nil-UUID → neue UUID. Bis dahin vergab er immer eine neue UUID (W.33). Der Button „Speichern“ (IndexedDB) ist mit U.9 entfallen.
- **Nicht-Scope:** automatisches Server-Backup.

## Entscheidungen 11.1 (Master, 2026-11-17)
- **JSON statt YAML im ZIP:** Das Backend hat seit W.18 keine YAML-Bibliothek; JSON braucht keine neue Abhängigkeit und lässt sich verlustfrei einlesen.
- **Keine Thumbnails im Export:** 11.2 erzeugt sie beim Import neu.
- **Temporäre Datei statt Streaming:** Der Bestand ist klein, `zipfile` braucht zum Schreiben `seek`.

## Ansatz
- Backend erzeugt und liest das ZIP (`zipfile`, Standardbibliothek; keine neue Abhängigkeit).
- `GET /v1/admin/export` (11.1, `app/services/export.py`): ZIP in eine temporäre Datei (`tempfile`, nicht `UPLOAD_DIR`), Auslieferung per `FileResponse`, danach gelöscht; liegengebliebene Dateien (Client-Abbruch) löscht der Start des Backends. Gelesen wird in einer eigenen Transaktion `REPEATABLE READ, READ ONLY`, also ein Stand für Rezepte, Tags und Bilder. Verschwindet eine Bilddatei bis zum Schreiben, gilt sie als fehlend. Format siehe unten.

## Exportformat, Version 1
Dateiname `my-cookbook-export-<JJJJ-MM-TT>.zip` (Datum UTC). Pfade im ZIP nur aus IDs, nie aus `filename` oder `recipe_name`. JSON UTF-8, `ZIP_DEFLATED`; Bilder unverändert, `ZIP_STORED`.

- `manifest.json`:
  - `format`: `"my-cookbook-export"`, `version`: `1`
  - `exported_at`: UTC, ISO 8601 (`2026-11-18T10:39:49Z`)
  - `app_commit`: kurzer SHA aus `COMMIT_HASH` (Image-ENV), sonst `"dev"`
  - `recipe_count`, `image_count` (exportierte Bilddateien)
  - `missing_images`: `[{recipe_id, image_id, kind}]` für Bilder, deren Datei fehlt
- `recipes/<recipe_id>.json`: `id`, `recipe_name`, `data` (JSONB unverändert), `tags` (sortiert), `created_at`, `updated_at` (ISO 8601 mit Offset), `created_by`, `updated_by` (`sub` oder `null`), `images: [{id, kind, sort_order, filename, mime_type, file}]`. Reihenfolge der Bilder: `kind`, dann `sort_order`. `file` ist der Pfad im ZIP, `null` bei fehlender Datei. `mime_type` ist der DB-Wert (immer `image/webp`, die optimierte Fassung); das Format der Datei ergibt sich aus der Endung von `file`. `filename` ist der Name beim Upload (vom Client, ungeprüft).
- **Zeiten** (seit U.20): `prep_time`, `cook_time`, `bake_time`, `total_time` in `data` sind ganze Minuten oder `null` (Migration 008). Exporte davor enthalten Freitext („45 Min.“). Das Format bleibt Version 1: Wer `data` einliest, nimmt beides an, weil `RecipeData` Text über `app/recipe_time.py` in Minuten umrechnet; nicht Umrechenbares (Spanne, „ca.“, Temperatur) wird geleert und als „Backzeit: <Text>“ an `notes` gehängt. Der Einzel-Export (YAML) schreibt ebenfalls Minuten, der YAML-Import (`initRecipe`) liest alte Dateien mit Text über `src/js/recipeTime.ts`.
- `images/<image_id>.<ext>`: das Original (`originals/<id>.<ext>`, die Endung stammt aus dem Dateinamen des Uploads; ungewöhnliche Endungen werden `.bin`), sonst die optimierte WebP-Fassung. Bei einem WebP-Upload überschreibt die Verarbeitung das Original mit der optimierten Fassung; dann gibt es nur diese.

Messung (lokal, Windows, Test-DB `postgres:16-alpine`): 200 Rezepte mit je Foto (1,0 MiB) und Vorlage (0,7 MiB) → 5,7 s, 341 MiB. Unter dem nginx-Timeout von 60 s bis zum ersten Byte; der Client wartet bis 15 min, weil der Timeout den Body einschließt.
## Import (11.2)
`POST /v1/admin/import?on_conflict=skip|overwrite` (nur `admin`, Multipart-Feld `file`; Service `app/services/import_zip.py`, Route in `routes/admin_export.py`) → `{created, skipped, overwritten, failed, images, errors: [{id, recipe_name, reason}]}`.

- **Upload:** Die Route liest den Body erst nach Rolle und `Content-Length` (fehlt → 411, über `MAX_IMPORT_SIZE_MB` → 413, Standard 1024, getrennt von `MAX_UPLOAD_SIZE_MB` je Bild). Starlette legt die Datei als `SpooledTemporaryFile` ab (ab 1 MiB auf der Platte); unter Linux hat sie keinen Namen im Dateisystem und verschwindet auch bei einem Absturz. Ein Aufräumen beim Start wie beim Export ist deshalb nicht nötig.
- **Prüfung:** kein ZIP, `manifest.json` fehlt oder unlesbar, `format` ≠ `my-cookbook-export`, `version` ≠ 1 → 422 mit Klartext-`detail`, nichts geändert.
- **Je Rezept eine Transaktion.** Gelesen werden nur Einträge `recipes/<uuid>.json`; andere Namen unter `recipes/` sind ein Fehler „Ungültiger Pfad im ZIP“. Die `id` im JSON muss zum Dateinamen passen. `data` läuft durch `RecipeData` und `normalize_recipe_data` (alte Text-Zeiten → Minuten); Validierungsfehler gehen mit Feld in die Fehlerliste. Tags über `services/recipe_tags.sync_tags` wie beim Speichern.
- **Bilder:** `file` muss exakt `images/<image_id>.<ext>` (ID des Bildes) sein und im ZIP liegen, sonst ist das Rezept ein Fehler (kein Zip-Slip, kein Pfad aus dem ZIP). Der Eintrag wird blockweise in `originals/<id>.import` kopiert, das Format erkennt Pillow am Inhalt (JPEG, PNG, WebP, GIF, sonst Fehler), die Endung folgt daraus; dann WebP und Thumbnail wie beim Upload (`images.store_image_stream`). `kind`, `sort_order` und `filename` aus dem Export, `file_size` = Größe des Eintrags, `uploaded_by` = importierender Admin. Einträge mit `file: null` (fehlende Datei beim Export) werden ausgelassen. Scheitert ein Bild, scheitert das Rezept; schon geschriebene Dateien werden entfernt.
- **Bild-IDs** bleiben, außer sie sind vergeben (Bild eines anderen Rezepts oder ein beim Überschreiben ersetztes Bild): dann neue UUID, damit keine Datei überschrieben wird und unveränderliche Bild-URLs (SW-Cache) nie anderen Inhalt zeigen.
- **Konflikt:** `skip` lässt das Rezept unverändert. `overwrite` ändert die vorhandene Zeile (Favoriten und Freigaben bleiben) und ersetzt Name, `data`, Tags und alle Bilder; die alten Bilddateien werden erst nach dem Commit gelöscht.
- **Nutzer und Zeiten:** `created_by`/`updated_by` aus dem Export, wenn der `sub` als Nutzer existiert, sonst (auch bei `null`) der importierende Admin. `created_at` aus dem Export, `updated_at` = Zeitpunkt des Imports.
- **Größe und Zeit:** nginx `location = /api/v1/admin/import` mit `client_max_body_size 1g`, `proxy_request_buffering off`, Timeouts 1800 s = Client-Timeout (30 min, `IMPORT_TIMEOUT_MS`, Upload über XHR mit Fortschritt). Der vorgelagerte Reverse-Proxy braucht dieselben Werte (README). Bleibt die Antwort nach dem Upload aus (504, Timeout, Verbindung weg), meldet die Oberfläche nicht „fehlgeschlagen“, sondern dass der Import womöglich weiterläuft (Liste später prüfen, nicht erneut mit „Überschreiben“ starten).
- **Grenzen gegen ZIP-Bomben:** höchstens 100 000 Einträge und entpackt 4 × `MAX_IMPORT_SIZE_MB` (sonst 422 vor dem ersten Rezept); je Bild höchstens max(50 MiB, `MAX_UPLOAD_SIZE_MB`) laut ZIP-Verzeichnis (sonst Rezeptfehler; `ZipExtFile` liefert nie mehr als `file_size`). Nil-UUID als Rezept-ID ist ein Rezeptfehler wie bei `POST /recipes`. Doppelte Namen im ZIP (Rezept oder referenziertes Bild) sind ein Rezeptfehler, das Rezept wird nicht importiert.
- **Messung** (Container lokal, Windows/Docker, `postgres:16-alpine`): 50 MiB, 74 Rezepte mit je Foto (900 × 700) und Vorlage (700 × 600), JPEG aus Rauschen, zusammen 0,68 MiB je Rezept → 19,5 s anlegen, 21,8 s überschreiben, 0,4 s überspringen; Spitzen-RSS des Prozesses 153 MB (127 MB vor dem Import).
- **Rundlauf:** Export → Import in eine leere DB ergibt dieselben Rezepte, Tags, Bild-IDs, Arten, Reihenfolgen und Dateinamen (DB-Test). `file_size` weicht bei WebP-Uploads ab, weil 11.1 dort die optimierte Fassung exportiert.
