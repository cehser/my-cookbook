# Bericht U.22: „Bild übernehmen“ für Bearbeiter

> Branch `U.22-bild-uebernehmen` · Basis `becd309` (HEAD-Start `c2dad67`, dazwischen nur `docs(roadmap)`) · Stand siehe letzter Commit · 2026-11-24 · Dauer: 08:08 – 09:02 (54 min, davon Warten an Checkpoints 0 min) · Status: fertig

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
- (dieser Bericht)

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
  - `backend/app/services/images.py` 240 → ~420 Zeilen. Der Download-Block ist abgegrenzt (Abschnittskommentar). Ein eigenes Modul `services/image_download.py` wäre sauberer, der Auftrag nannte aber `images.py` als Ablage.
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
- keine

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
`- [x] U.22 „Bild übernehmen“ für Bearbeiter (Hinweis, Endpunkt mit SSRF-Schutz, Ursache User-Agent/Content-Type; E6) · 2026-11-24 · b6aecba`
