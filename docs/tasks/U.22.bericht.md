# Bericht U.22: „Bild übernehmen“ für Bearbeiter

> Branch `U.22-bild-uebernehmen` · Basis `becd309` (HEAD-Start `c2dad67`, dazwischen nur `docs(roadmap)`) · Stand siehe letzter Commit · 2026-11-24 · Dauer: 08:08 – 09:02 (54 min), Nacharbeit 1: 09:06 – 09:24 (18 min), Nacharbeit 2: 09:24 – 09:29 (5 min); Warten an Checkpoints 0 min · Status: fertig

## Ergebnis
Hat ein Rezept nur ein verlinktes Bild (`imageurl` mit `http…`, kein eigenes Foto), sehen Bearbeiter den Hinweis „Bild nur verlinkt“ mit „Bild übernehmen“. Er steht in der Rezeptansicht unter der Zubereitung und im Editor unter dem Bild. Der neue Endpunkt `POST /v1/recipes/{id}/image-from-url` lädt das Bild herunter, legt es als Foto ab (neue ID) und leert `imageurl`. Ansicht, Liste und Detail-Cache zeigen danach das Foto, dazu kommt ein Toast. Bei einem Fehler erscheint eine Meldung mit dem Grund vom Server, der Link bleibt. Leser und vorgemerkte Rezepte sehen nichts, offline ist der Knopf gesperrt. Der Download ist für alle drei Wege gemeinsam (Endpunkt, Speichern, Sammelmigration) und gegen SSRF geschützt.

**Ursache des Download-Fehlers:**
- **Befund:** Geprüft am 2026-11-24 mit öffentlichen og:image-URLs von chefkoch.de, lecker.de, kitchenstories.com, hellofresh.de, bbcgoodfood.com, gutekueche.at, allrecipes.com, seriouseats.com und simplyrecipes.com, nur lesend, Skripte im Scratchpad. Mit dem httpx-Standard-User-Agent („python-httpx/0.28.1“) antworteten die CDNs von allrecipes, seriouseats und simplyrecipes (Dotdash Meredith) mit **HTTP 460**. Mit eigenem User-Agent lieferten sie das Bild, die übrigen Seiten lieferten in beiden Fällen.
- **Zweite Ursache im Code:** Der Downloader lehnte jedes Bild ab, dessen `Content-Type` nicht genau `image/jpeg|png|webp|gif` war (z. B. `image/jpg`, `application/octet-stream`). Das Format bestimmt jetzt Pillow am Inhalt.
- **Gegenprobe:** Mit dem neuen Downloader liefen alle fünf Bild-URLs live durch, darunter allrecipes und seriouseats; `http://localhost:8000/` wurde abgelehnt.
- **Unbestätigt:** Ob im Betrieb weitere Ursachen wirken (ausgehendes Netz des Containers, ungültige Links aus der KI), war ohne Live-Zugriff nicht prüfbar. Der Grund steht jetzt im Log (`app.routes.recipes`) bzw. als Klartext in der Antwort.

## Commits
- `b0ae9c9` feat(images): Bild übernehmen je Rezept, Download mit SSRF-Schutz
- `a5d16e0` feat(frontend): Hinweis „Bild nur verlinkt“ mit „Bild übernehmen“
- `8088759` test(frontend): Screenshot-Szenarien für verlinkte Bilder
- `b6aecba` docs(images): Download-Regeln, SSRF-Schutz und E6 nachgetragen
- `fe27550` docs(roadmap): Bericht U.22
- `2c26177` refactor(images): Download-Block nach services/image_download.py (Nacharbeit 1)
- `4d6dc22` fix(images): Download robuster gegen Fehler, NAT64 und IPv6-lose Netze (Nacharbeit 1)
- `5375323` fix(images): Pixelgrenze 50 Mio. für alle Bilder (Nacharbeit 1)
- `51aa3de` docs(images): Rule zu Download-Modul, NAT64, Adressfolge und Pixelgrenze (Nacharbeit 1)
- `1e00085` docs: Bericht U.22 um Nacharbeit 1 ergänzt
- `15ee252` Merge branch 'main' into U.22-bild-uebernehmen (Nacharbeit 2)
- (Bericht-Nachtrag Runde 2, `docs:`)

## Verifikation
- Frontend:
  - `npm run lint:check` → grün (13,7 s)
  - `npm run typecheck` → grün (10,0 s)
  - `npm test` → 82 Dateien, 1034 Tests grün (8,4 s, Seed 1795507180215)
  - `npm run build` → grün (4,8 s)
  - `npm audit --audit-level=high` → Exit 0
- Backend:
  - `uv sync --frozen` (x86_64-CPython, Rule `backend-tooling.md`) → ok
  - `uv audit --frozen --preview-features audit-command` → keine Funde
  - `ruff check` → grün, `ruff format --check` → 75 Dateien formatiert
  - `uv run pytest` → 283 bestanden, 53 übersprungen (2,20 s)
  - `uv run pytest -m db` gegen `postgres:16-alpine` (`-p 127.0.0.1::5432`, danach entfernt) → 53 bestanden (13,46 s)
- Container-Build: nicht nötig (keine Abhängigkeit, kein Dockerfile, keine Migration)
- Live-Probe des Downloaders: siehe Ergebnis, nur lesend, nur öffentliche Bild-URLs
- Sichtprüfung: `npm run shots`, iPhone hell und dunkel, Bilder in `docs/plans/u22-bild-uebernehmen/`:
  - `rezept-bild-verlinkt`: Hinweis unter der Zubereitung, Knopf 44 px.
  - `rezept-bild-verlinkt-fehler`: Toast „Bild nicht übernommen: Bild nicht erreichbar (HTTP 404).“, der Hinweis bleibt.
  - `rezept-bild-verlinkt-leser`: kein Hinweis.
  - `edit-bild-verlinkt`: Hinweis unter dem Bild, Status „Gespeichert“; dunkel lesbar.
  - Das Bild selbst ist in den Shots kaputt, weil `bilder.example` nicht auflöst. Das ist beabsichtigt.
- Prüfzeit: ~2 min; größter Posten: DB-Tests und Lint
- Tests: Backend +44 (`test_image_download.py` neu mit 33, `test_auth.py` +3 für die neue Route, `tests/db/test_admin_images.py` 1 → 9); Frontend +24 (`LinkedImageHint.spec.ts` neu mit 8, `Recipe.spec` +7, `Edit.spec` +7, `recipeStore.spec` +2). Suite vorher (aus den Zählungen): 247 Smoke- und 45 DB-Tests, 1010 Frontend-Tests; nachher 2,2 s / 13,5 s / 8,4 s. Langsamste: `test_process_image_sizes_and_format[size0…]` 0,33 s; DB `test_roundtrip_export_import` 1,00 s, aus diesem Auftrag `test_count_external_images` 0,68 s.
- Prüfskripte:
  - wiederholbar als Shots-Szenarien (`rezept.ts`, `editor.ts`)
  - Live-Probe nur im Scratchpad (`probe.py`, `live.py`)

## Struktur und Doku
- Gewachsene Dateien:
  - Download seit Nacharbeit 1 in `services/image_download.py` (neu, 210 Zeilen); `images.py` 240 → 164 Zeilen (nur Ablage, mit Pixelgrenze).
  - `views/Edit.vue` +30 Zeilen.
- Neue Module: `components/recipe/ui/LinkedImageHint.vue`, `js/linkedImage.ts`.
- Keine Duplikate: Speichern, Migration und Endpunkt nutzen `adopt_linked_image`; die Ablage nutzt `store_image_stream` aus dem Gesamtimport.
- Nachgetragen:
  - Rule `backend-db.md`: Download-Regeln, SSRF, User-Agent, Tests
  - Rule `frontend.md`: Hinweis, Store, Editor-Abgleich
  - README: API-Tabelle
  - Konzept 6.3: E6 vollständig samt Ursache

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- **Runde 1** (09:06 – 09:24 laut `date`), Befunde der Prüfung:
  1. **Ausnahmen brachen Speichern und Sammelmigration ab** → `4d6dc22`
     - a) Ungültige `Location` (`http://[::1`, `//[zz]/x`): Die `join` steht jetzt im Prüfpfad (`_checked_url(current, location)`, `InvalidURL` → `not_allowed`).
       - Befund beim Nachstellen: httpx 0.28 baut das Ziel schon in `send()` und meldete `RemoteProtocolError` („Invalid URL in location header“). Das war ein `HTTPError` und ergab 502, keinen 500.
       - Jetzt wird es `not_allowed`, der Endpunkt antwortet 422.
     - b) Bildverarbeitung: Jede Ausnahme außer `MemoryError` wird `not_image`.
       - Speichern (`_auto_download_imageurl`) und `migrate-images` fangen zuletzt `Exception` (Log, Link bleibt), wie vor U.22.
     - Tests:
       - Weiterleitung auf ungültige Location: Downloader (3 Fälle); Endpunkt 422 und Speichern 201 mit Link über den echten Downloadpfad mit `MockTransport`
       - unerwartete Ausnahme: PUT 200 mit Link, Migration läuft weiter
       - `EOFError`, `SyntaxError`, `struct.error` aus der Ablage → `not_image`
       - abgeschnittenes GIF (echter Pillow-Fehler) ohne Restdateien
  2. **SSRF über eingebettete IPv4** → `4d6dc22`: NAT64 `64:ff9b::/96`, IPv4-kompatibel `::/96` und 6to4 werden nach der eingebetteten IPv4 geprüft; `64:ff9b:1::/48` und `fec0::/10` sind gesperrt. NAT64 auf eine öffentliche IPv4 bleibt erlaubt (IPv6-only-Netze). Tests: 9 neue interne Adressen, 1 erlaubter NAT64-Fall.
  3. **Nur die erste Adresse** → `4d6dc22`: Alle geprüften Adressen werden der Reihe nach versucht (`ConnectError`/`ConnectTimeout` → nächste), Host-Header und SNI bleiben. Tests: AAAA scheitert und IPv4 gelingt; alle scheitern → `unreachable`.
  4. **Dekompression** → `4d6dc22`: `Accept-Encoding: identity`, im Test am Request geprüft.
  5. **Pixelgrenze** → `5375323`
     - `images.MAX_PIXELS` = 50 Mio., `PIL.Image.MAX_IMAGE_PIXELS` auf denselben Wert. `_check_pixels` prüft direkt nach dem Öffnen, vor dem Entpacken, in `process_image` (Upload, Import, Download) und in der Formatprobe von `store_image_stream`.
     - Begründung: 48-MP-Handyfotos passen (8064 × 6048 ≈ 48,8 Mio.), entpackt als RGB ≈ 150 MB. Pillows Vorgabe ließ bis 178 Mio. (≈ 0,5 GB) durch; die Warnzone ab 89 Mio. ist jetzt abgelehnt.
     - Tests: Grenze explizit; 8000 × 7000 (56 Mio., 1-Bit-PNG) abgelehnt über `process_image` und `store_image_stream`; Grenze ±1 mit kleiner `MAX_PIXELS`.
  6. **Struktur** → `2c26177`: Der Download-Block liegt jetzt in `services/image_download.py`, `images.py` behält die Ablage. Imports und Tests sind nachgezogen, keine Verhaltensänderung.
  - Doku: Rule `backend-db.md` (Modul, Rückfall, NAT64, Adressfolge, `identity`, Pixelgrenze) → `51aa3de`.
  - Commits: Befunde 1–4 liegen in denselben Funktionen und gehen deshalb als ein Commit mit Aufzählung; Befund 5 und 6 einzeln.
  - Verifikation wiederholt:
    - Backend:
      - `uv sync --frozen` ok, `uv audit` ohne Funde
      - `ruff check` grün, `ruff format --check` → 76 Dateien formatiert
      - `pytest` 304 bestanden, 56 übersprungen (4,89 s)
      - `pytest -m db` gegen `postgres:16-alpine` 56 bestanden (24,23 s), Container danach entfernt
    - Frontend (unverändert):
      - `lint:check` grün (79,3 s), `typecheck` grün (10,8 s), `build` grün (49,6 s); die Laufzeiten lagen unter Last höher als in Runde 0
      - `npm test` 82 Dateien, 1034 Tests grün (Seed 1795508451659)
      - `npm audit --audit-level=high` Exit 0
    - Live-Gegenprobe (nur lesend): dieselben 5 Bild-URLs ok, die Weiterleitung von chefkoch ok, `localhost` abgelehnt.
  - Tests Runde 1:
    - Backend +24 (`test_image_download.py` 33 → 51, `test_image_processing.py` +3, `db/test_admin_images.py` 9 → 12)
    - Langsamste neue: `test_over_pixel_limit_rejected_before_decoding` 0,22 s, `test_truncated_gif_is_not_image` 0,15 s
  - `main` nicht hereingeholt (laut Vorgabe).
- **Runde 2** (09:24 – 09:29 laut `date`): `main` mit W.50/W.52/W.53 per `git merge main` hereingeholt → `15ee252`
  - Konflikt nur in `.claude/rules/frontend.md`: Beide Inhalte sind erhalten.
    - Punkt „Bild nur verlinkt“ (U.22)
    - Punkt „Verwaltung“ in der Fassung von `main` (W.50: 409 für den letzten Admin, `apiDetail`)
    - Diff gegen `main` in der Rule: nur die eine U.22-Zeile
  - Die übrigen Dateien (`recipeStore.ts`, `recipeStore.spec.ts`, `Edit.spec.ts`, Shots `rezept.ts`, Rule `backend-db.md`) hat git automatisch zusammengeführt.
  - Altsystem geprüft: Mein Code (`adoptLinkedImage` in `recipeStore.ts`, die Specs, `LinkedImageHint`, `Edit.vue`, `EditImage.vue`) nutzt weder `setRecipePicture` noch `recipe_pictures` noch `fileStorage.ts`. Treffer gibt es nur noch in `store/idbCleanup.ts` und dessen Spec aus `main` (Löschen des Altbestands).
  - Verifikation nach dem Merge:
    - Frontend:
      - `lint:check` grün (14,0 s), `typecheck` grün (10,0 s), `build` grün (4,9 s)
      - `npm test` 83 Dateien, 1049 Tests grün (11,0 s, Seed 1795508809567)
      - `npm audit --audit-level=high` Exit 0
    - Backend:
      - `uv sync --frozen` ok, `uv audit` ohne Funde
      - `ruff check` grün, `ruff format --check` → 77 Dateien formatiert
      - `pytest` 304 bestanden, 60 übersprungen (2,03 s)
      - `pytest -m db` gegen `postgres:16-alpine` 60 bestanden (17,98 s), Container danach entfernt
  - Tests Runde 2: keine eigenen. Der Zuwachs (Frontend 1034 → 1049, DB 56 → 60) stammt aus `main`.

## Abweichungen vom Auftrag
- **Statuscodes:** 422 für „kein verlinktes Bild“, internes Ziel, kein Bild und „zu groß“; 502 für „nicht erreichbar“ (Gegenstelle). Der Auftrag nannte nur 422 für den fehlenden Link.
- **Kein ⋮-Eintrag:** Der Knopf steckt im Hinweis selbst, das ist eine Stelle je Ansicht. Der Zuschnitt in der Roadmap sagte „Editor oder ⋮-Menü“.
- **Proxy:** `trust_env=False`, damit die IP-Prüfung greift. Ein Betrieb hinter einem ausgehenden Proxy könnte dann gar nicht mehr herunterladen; laut README gibt es so einen Betrieb nicht. Steht in der Rule.
- **Zeitlimit:**
  - 15 s je Anfrage und 30 s insgesamt. Uploads haben kein eigenes Zeitlimit, „wie bei Uploads“ gilt daher für die Größe.
  - Der Client wartet 45 s auf den Endpunkt.
- **Schon ein Foto vorhanden:** Hat das Rezept schon ein Foto und noch eine `imageurl`, übernimmt der Endpunkt sie trotzdem als weiteres Foto. Die Oberfläche bietet das nicht an.

## Nachgetragen in Specs/Plänen
- `docs/plans/konzept-profil-verwaltung.md` 6.3: „E6 vollständig mit U.22“, Abweichung, Ursache
- `docs/plans/u22-bild-uebernehmen/`: Screenshots

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **„Entfernen“ im Editor bei nur verlinktem Bild** (S, Bestand vor U.22):
  - Heute löscht „Entfernen“ nur gespeicherte Fotos, die `imageurl` bleibt, und das Bild erscheint nach dem Speichern wieder.
  - E6 (zweiter Teil) verlangt, dass Bearbeiter tote Links entfernen können.
  - Vorschlag: „Entfernen“ leert bei nur verlinktem Bild `imageurl`.
- **Rückgängig nach der Übernahme** (XS–S): ↶ kann im Editor die alte `imageurl` zurückholen. Ein Speichern lüde das Bild dann erneut, es entstünde ein zweites Foto. Vorschlag: Das Speichern lädt nur, wenn noch kein Foto da ist (Filter wie `_external_image_filter`).
- **Gleichzeitige Übernahme** zweier Tabs bzw. Geräte erzeugt zwei Fotos, es gibt keine Zeilensperre. Selten; der Folgepunkt darüber (nur laden, wenn noch kein Foto da ist) fängt es mit ab.
- **Betrieb prüfen** (XS, Nutzer): nach dem Deploy die Wartungsanzahl bzw. das Log `Bild-Link von Rezept … nicht übernommen` sichten, um weitere Ursachen zu finden.

## Status je Roadmap-Punkt
- `U.22` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.22 „Bild übernehmen“ für Bearbeiter (Hinweis, Endpunkt mit SSRF-Schutz, Ursache User-Agent/Content-Type; E6) · 2026-11-24 · 51aa3de`
