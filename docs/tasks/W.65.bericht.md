# Bericht W.65: Bild beim KI-Import einer URL

> Branch `W.65-bild-url-import` · Basis `e022670` · Stand siehe letzter Commit · 2026-11-24 · Dauer: 14:19 – 14:43 und Nacharbeit 1 14:49 – 14:58 (33 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Der URL-Import ruft die Seite parallel zum OpenAI-Aufruf selbst ab. Das geht über denselben SSRF-geschützten Abruf wie der Bild-Download. Das Bild kommt in fester Rangfolge aus JSON-LD `Recipe.image`, dann `og:image`/`twitter:image`, dann aus der `imageurl` der KI; den KI-Link gibt es mit HTML nur, wenn er wörtlich darin steht. Abruffehler brechen den Import nie ab. Die Antwort trägt `image_source`, der Editor zeigt an der Vorschau „Bild aus den Seitenangaben von <host>“ bzw. „Bild von der KI gefunden“, bis gespeichert, entfernt oder ersetzt wird.

**Ist-Stand (Auftrag 1):** Schon vor W.65 zeigte der Editor nach einem KI-Import mit `imageurl` die Vorschau (`own_picture_src` fällt auf `imageurl` zurück), bot „Entfernen“ (`deleteImage`, leert den Link beim Speichern über `dropLinkForSave`), und übernommen wurde erst beim Speichern (`adopt_linked_image_on_save` im POST). Dort war nichts nachzurüsten; neu ist nur der Herkunftshinweis.

## Commits
- `7c1ab14` feat(ai): Rezeptbild beim URL-Import aus den Seitenangaben
- `d779902` feat(frontend): Herkunft des Bilds beim KI-Import per URL zeigen
- `76c11bc` test(frontend): Shot-Szenario für den Bildhinweis beim URL-Import
- `af6cfce` docs(ai): Rules zum Bild beim URL-Import und zum gemeinsamen Abruf
- `792b50e` docs(roadmap): Abschlussbericht W.65
- Nacharbeit 1: `4787b7e`, `80046fd`, `7f5a2e4`, `b2c671e` (siehe „Nacharbeit“), dazu diese Ergänzung des Berichts

## Verifikation
- Backend: `uv sync --frozen` ✓, `uv audit --frozen --preview-features audit-command` → keine Funde, `ruff check` ✓, `ruff format --check` ✓, `uv run pytest` → 344 passed, 84 skipped (DB-Tests ohne `DB_HOST`) in 5,19 s
- Frontend: `npm run lint:check` ✓, `npm run typecheck` ✓, `npm test` → 86 Dateien, 1171 Tests grün (Seed 1795527689660, 21,5 s), `npm run build` ✓, `npm audit --audit-level=high` → Exit 0
- Container nicht gebaut: keine Änderung an Abhängigkeiten, Dockerfile oder Migrationen
- **Echter Seitenabruf** (ohne OpenAI) über `fetch_page_html` gegen die Chefkoch-Seite des Auftrags: HTTP 200, 416 kB, Ergebnis `crop-960x540/…jpg` aus `jsonld` (nach dem Fix für `@id`-Verweise, siehe Abweichungen)
- **Echter OpenAI-Lauf (Quelle: Master, 2026-11-24):** Code dieses Worktrees, `_import_url`, `gpt-6-luna`, Chefkoch-URL des Auftrags → `image_source: jsonld`, `imageurl` `https://img.chefkoch-cdn.de/rezepte/4338851730109694/bilder/1573289/crop-960x540/lemon-tree-zitronenpasta-mit-haehnchen.jpg`, Titel erkannt, 18 Zutaten. Mein eigener Versuch war vom Auto-Mode-Klassifikator abgelehnt worden; ich habe ihn nicht wiederholt und die `.env` nicht gelesen.
- **Nach Nacharbeit 1:** Backend `uv sync --frozen` ✓, `uv audit` ohne Funde, `ruff check`/`format --check` ✓, `pytest` → 352 passed, 84 skipped in 3,13 s. Frontend `lint:check`, `typecheck`, `build` ✓, `npm test` → 1171/1171 (Seed 1795528573012, 10,3 s), `npm audit --audit-level=high` Exit 0.
- Sichtprüfung: Shot-Szenario `ki-import-url-bild` (Mock-API mit der Backend-Antwort für Chefkoch, Bild live vom Chefkoch-CDN): `docs/plans/W.65/iphone-hell-ki-import-url-bild.png`, `…-dunkel-…`. Zu sehen: Vorschau, „Entfernen“, Hinweis „Bild aus den Seitenangaben von chefkoch.de“.
- Prüfzeit: ~2 min; größter Posten: Frontend-Suite samt Build (108 s)
- Tests: Backend +38 (−0), Frontend +15 (−0); Suite vorher nicht gemessen, nachher Backend 5,2 s, Frontend 21,5 s; langsamste Backend-Tests: `test_process_image_sizes_and_format[…JPEG…]` 0,20 s, `test_truncated_gif_is_not_image` 0,20 s; der langsamste neue `test_import_url_uses_web_search` 0,13 s
- Prüfskripte: Abruf- und Live-Skript nur im Scratchpad; der Screenshot ist als Szenario wiederholbar

## Struktur und Doku
- Neues Modul `backend/app/services/page_image.py` (Parsen mit `html.parser`/`json`, ohne neue Abhängigkeit). `image_download.py` hat jetzt einen gemeinsamen Kern `_fetch` für Bild und Seite statt einer Kopie; `_read_limited` nimmt Grenze und Text als Parameter.
- Die Test-Fixtures `resolve`/`serve` liegen jetzt in `tests/conftest.py` statt in `test_image_download.py`, damit die Routentests denselben SSRF-Weg ohne Netz prüfen. `test_ai.py` sperrt per autouse jeden echten Seitenabruf; ohne das hätte `test_import_url_uses_web_search` jetzt `example.com` angefragt.
- Rules nachgetragen: `ai-import.md` (neuer Punkt „Bild beim URL-Import“), `backend-db.md` („Gemeinsamer Abruf“), `screenshots.md` (Schritt `fill`)

## Mitgenommen
- Harness-Schritt `{ fill, text }` in `scripts/shots` (`76c11bc`), nötig für das Abnahme-Szenario · XS

## Rückfragen
- keine

## Nacharbeit
- Runde 1, Befund 1 (Ausnahme aus fremdem JSON-LD bis zum Nutzer): `json` wirft bei `'['*100000` `RecursionError`. Dieser Block wird jetzt übersprungen; `image`-Listen werden nur eine Ebene tief gelesen, ohne Rekursion. Jeder andere Fehler beim Lesen der Seite ergibt in `choose_image` `(None, None)`, auch ohne Rückfall auf den KI-Link. Die Route fängt zusätzlich ab (kein Bild statt 500). Tests: tief verschachteltes JSON-LD (Parser und Route mit 200), verschachtelte Listen, Parserfehler ohne KI-Link → `4787b7e`, `80046fd`
- Runde 1, Befund 2 (Event-Loop blockiert): `choose_image` läuft per `asyncio.to_thread`. Ein Test belegt, dass es ohne laufenden Event-Loop aufgerufen wird, also im Worker-Thread → `80046fd`
- Runde 1, Befund 3 (KI-Link nicht aufgelöst): Der Link wird so im HTML gesucht, wie die KI ihn liefert, dann per `_absolute` gegen die Seite aufgelöst; nur `http(s)`, sonst verworfen, auch ohne HTML. Tests: relativ mit und ohne HTML; `data:`, `javascript:` und `ftp:` werden verworfen → `4787b7e`
- Runde 1, Befund 4 (wirkungsloser Test): Der Test prüft jetzt Seiten-URL, Quelle `og` und das Feld `imageOrigin` im gesendeten Rezept. Gegenprobe mit der Herkunft ins Rezept kopiert: rot, danach zurückgenommen → `7f5a2e4`
- Runde 1, Befund 5 (Zugangsdaten im Log): `_host` nutzt `hostname` (ohne `user:pass@` und Port, ungültige URL → `?`). Test mit `https://nutzer:geheim@…`: weder „nutzer“ noch „geheim“ im Log → `80046fd`
- Runde 1, Befund 6 (Abnahme-Lauf): Der Lauf des Masters steht unter „Verifikation“; der Satz „steht aus“ ist aus `ai-import.md` entfernt, die Härtung dort nachgetragen → `b2c671e`
- Runde 1, optional: `@id` wird nur noch auf Knoten aufgelöst, die kein `Recipe` sind (Test: Verweis aufs eigene Rezept → `og`). Das Log nennt die Größe in „Zeichen“ statt „kB“ → `4787b7e`, `80046fd`
- Tests Nacharbeit: Backend +8 (344 → 352), Frontend ±0 (ein Test verschärft)

## Abweichungen vom Auftrag
- **JSON-LD mit `@id`-Verweis:** Bei Chefkoch ist `Recipe.image` nur `{"@id": "…#primaryimage"}`, die URL steht am `ImageObject` im `@graph`. Ohne Auflösung landete Chefkoch auf `og` statt `jsonld` (live geprüft). Ich löse `@id` innerhalb der JSON-LD-Blöcke der Seite auf. Das ist korrektes Lesen von „Objekt mit `url`“, keine fachliche Änderung. Ebenso akzeptiert: `contentUrl` statt `url`, Typen wie `schema:Recipe`, Meta `og:image:url`/`og:image:secure_url`/`twitter:image:src`.
- `image_source` liefert nur der URL-Import. Text- und HTML-Import bleiben wie vorher (`null`), auch wenn die KI ein Bild setzt (siehe Folgepunkt).
- Abnahme „ein einzelner echter Lauf lokal“ hat der Master gemacht, nicht der Umsetzer (siehe Verifikation).

## Nachgetragen in Specs/Plänen
- `docs/plans/W.65/`: Screenshots hell/dunkel

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- Hinweis „Bild von der KI gefunden“ auch beim Text- bzw. HTML-Import (`image_source: "ai"`, wenn die KI ein Bild setzt)? Fachliche Entscheidung, Aufwand XS.
- Die Klartexte von `ImageDownloadError` sprechen auch beim Seitenabruf vom „Bild“. Sie landen dort nur im Log (geloggt werden `kind` und `status`, nicht der Text), Nutzer sehen sie nicht. Bei Bedarf neutral formulieren, Aufwand XS.

## Status je Roadmap-Punkt
- `W.65` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.65 Bild beim KI-Import einer URL · 2026-11-24 · <sha des Berichts-Commits>`
