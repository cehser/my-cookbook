# Auftrag W.65: Bild beim KI-Import einer URL

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt W.65 · Basis: `main@e022670` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Der KI-Import einer Rezept-URL bringt das Rezeptfoto mit, sofern die Seite eines angibt. Der Nutzer sieht vor dem Speichern, welches Bild es ist und woher es stammt, und kann es entfernen.

Heute gibt es dort nie ein Bild. Grund ist der Sonderfall im System-Prompt („Wenn NUR eine URL übergeben wird … imageurl null“, `backend/prompts/system_prompt.md` Z. 77 ff.).

## Vorarbeit (Master, 2026-11-24)
PoC gegen `https://www.chefkoch.de/rezepte/4338851730109694/Lemon-Tree-Zitronenpasta-mit-Haehnchen.html`, je 3 Läufe, `gpt-6-luna`:
- **Eigener Abruf** (ohne Browser, User-Agent `Mozilla/5.0 (compatible; my-cookbook/1.0; …)`): HTTP 200. JSON-LD `Recipe.image` und `og:image` sind beide `…/bilder/1573289/crop-960x540/lemon-tree-zitronenpasta-mit-haehnchen.jpg`.
- **Heutiger Prompt:** 3 × `null`.
- **Gelockerter Prompt** („imageurl nur, wenn auf der geöffneten Seite wörtlich gesehen“):
  - 2 × `…/crop-640x427/…jpg`. Der Link steht wörtlich im HTML (`<img>`) und ist abrufbar.
  - 1 × `null`.

## Erst lesen
1. Backend:
   - `backend/app/routes/ai.py` (`ai_import_text`, `_extract_recipe`, `_URL_PATTERN`)
   - `backend/app/schemas/ai.py` (`AIRecipe`, `AIImportResponse`)
   - `backend/prompts/system_prompt.md` („REGELN FÜR BILDER“)
2. `backend/app/services/image_download.py`: SSRF-Schutz, `fetch_image_bytes`, `_get_pinned`, Grenzen, `adopt_linked_image_on_save`
3. Rule `.claude/rules/backend-db.md`, Absatz „Verlinkte Bilder“ (U.22, U.25)
4. Frontend:
   - `api/ai.ts`, `composables/useImportPages.ts` (Weg vom Ergebnis in den Editor)
   - `components/edit/EditImage.vue`, `components/recipe/ui/LinkedImageHint.vue`

## Auftrag
1. **Ist-Stand prüfen:** Was zeigt der Editor heute nach einem KI-Import mit gesetztem `imageurl` (z. B. HTML-Import mit `og:image`)? Vorschau sichtbar? Mit „Entfernen“? Erst beim Speichern übernommen?
   - Weicht das ab, ergänzt der Auftrag genau das, damit der Nutzer das Bild vor dem Speichern sieht und entfernen kann.
   - Ergebnis im Bericht nennen.
2. **Seite selbst abrufen**, nur beim URL-Import (`_URL_PATTERN`):
   - Abruf über den SSRF-geschützten Weg aus `image_download.py`: IP-Pinning, eigene Weiterleitungen, `trust_env=False`.
   - Dafür eine HTML-Variante mit eigener Größengrenze (Richtwert 3 MB) und `text/html`-Prüfung. Gemeinsame Teile wiederverwenden statt kopieren.
   - Läuft **parallel** zum OpenAI-Aufruf (`asyncio.gather` o. Ä.), damit der Import nicht länger dauert.
   - Scheitert der Abruf (Sperre, 4xx/5xx, Zeitlimit, kein HTML), geht es still ohne eigenes Bild weiter, mit Log-Eintrag.
3. **Bildquelle in fester Rangfolge:**
   1. JSON-LD: Eintrag `@type` `Recipe` (auch in `@graph`, auch als Liste von Typen), Feld `image` als Text, Liste oder Objekt mit `url`. Bei mehreren Bildern das erste.
   2. `og:image` (danach `twitter:image`) aus dem `<head>`.
   3. `imageurl` von OpenAI, nur wenn 1 und 2 fehlen. Liegt HTML vor, gilt der Link nur, wenn er wörtlich darin steht (Entitäten wie `&amp;` beachten); sonst verwerfen. Ohne HTML wird er übernommen.
   - Relative URLs gegen die Seiten-URL auflösen, nur `http(s)`.
   - Mehrere `Recipe`-Einträge im JSON-LD → aus JSON-LD kein Bild, weiter mit 2.
4. **Prompt:**
   - Sonderfall „nur URL“ lockern: Bild nur, wenn auf der geöffneten Seite wörtlich gesehen (`og:image`, `twitter:image`, JSON-LD `image` oder `<img>` im Rezeptbereich); nie raten.
   - Der Rest der Bildregeln bleibt.
5. **Herkunft:**
   - `AIImportResponse` erhält `image_source: "jsonld" | "og" | "ai" | null`.
   - Das Frontend zeigt an der Vorschau einen Hinweis:
     - bei `jsonld`/`og`: „Bild aus den Seitenangaben von <host>“
     - bei `ai`: „Bild von der KI gefunden“
   - Der Hinweis gilt nur, bis gespeichert oder das Bild entfernt bzw. ersetzt wird; er wird nicht im Rezept gespeichert.
   - Texte im Ton des Glossars; den Hinweis knapp halten.
6. **Logging:** Bildquelle und Abrufergebnis (Status, Dauer) auf `info` bzw. `warning`, ohne Seiteninhalt.

## Tests
Ohne Netz und ohne OpenAI, mit gespeicherten bzw. gekürzten HTML-Beispielen unter `backend/tests/fixtures/`:
- Chefkoch-Ausschnitt mit JSON-LD → `jsonld`
- nur `og:image` → `og`
- JSON-LD mit `@graph`, mit `image` als Objekt bzw. Liste
- mehrere `Recipe`-Einträge → kein JSON-LD-Bild
- relative URL
- Abruf scheitert (Mock) → `ai` bzw. `null`
- OpenAI-Link nicht im HTML → verworfen
- OpenAI-Link im HTML (mit `&amp;`) → `ai`
- **SSRF:** Seiten-URL auf private Adresse → kein Abruf, Import läuft trotzdem; Weiterleitung auf eine private Adresse ebenso
- Größengrenze und Nicht-HTML
- **Frontend:** Hinweis je Quelle; verschwindet nach „Entfernen“ bzw. Ersetzen; ohne `image_source` kein Hinweis

## Nicht in diesem Auftrag
- Rezepttext aus JSON-LD statt Websuche (Option B, nur bei Bedarf)
- Bild beim Bild- bzw. Screenshot-Import
- Herkunft dauerhaft am Rezept speichern

## Entscheidungen, die ich treffe
- keine. Rangfolge, Prüfung des OpenAI-Links und Herkunftshinweis sind entschieden (PO 2026-11-24).

## Fallstricke
- **Seiteninhalt ist nicht vertrauenswürdig.** Nur parsen, nie ausführen. Das JSON-LD tolerant lesen: kaputte Blöcke überspringen, keine Ausnahme bis zum Nutzer.
- **SSRF:** Die Seiten-URL kommt vom Nutzer. Derselbe Schutz wie beim Bild, und auch Weiterleitungen werden geprüft. Kein zweiter, ungeschützter HTTP-Client.
- **Zeitbudget:** Der OpenAI-Aufruf hat 120 s, nginx liefert nach 150 s einen 504. Der Seitenabruf darf das Gesamtbudget nicht verlängern: eigenes Zeitlimit (Richtwert 10 s), parallel zum OpenAI-Aufruf.
- **Bot-Schutz:** Manche Seiten liefern eine Challenge-Seite mit 200. Ohne JSON-LD oder `og:image` greift dann einfach die nächste Stufe.
- **Bestehendes Verhalten:** Der Text-Import (kein reiner Link) und der HTML-Import ändern sich nicht. Beim HTML-Import liefert OpenAI das Bild wie bisher.
- **Proxy:** Ausgehende Abrufe ohne Proxy (`trust_env=False`, Deploy-Hinweis aus U.22).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- URL-Import der Chefkoch-Seite liefert das JSON-LD-Bild mit Hinweis „Seitenangaben“. Belegt mit einem einzelnen echten Lauf lokal (Schlüssel aus der Umgebung bzw. `.env`, nicht ausgeben) und Screenshot des Editors.
- Rangfolge und Verwerfen des OpenAI-Links durch Tests belegt
- Abruffehler brechen den Import nie ab
- Verifikation gemäß Projekt-CLAUDE.md (Frontend und Backend)
