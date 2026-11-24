# Auftrag W.67: Feinschliff Anzeige (Trennpunkt, Toast-Position, KI-Bildhinweis)

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkte W.67, W.68, W.69, W.70 · Basis: `main@de2361d` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Drei kleine Darstellungsfehler aus den Berichten W.63, W.65 und W.66 werden behoben:
- **W.67:** In der Infozeile steht der Trennpunkt „ · “ nie am Anfang einer Zeile.
- **W.68:** Toasts verdecken auf dem iPhone weder Bottom Nav noch FAB.
- **W.69:** Der Hinweis „Bild von der KI gefunden“ erscheint auch beim Text- und HTML-Import, nicht nur beim URL-Import.

## Erst lesen
1. **W.67:**
   - `components/recipe/display/RecipeInfoLine.vue` (Zeitgruppe, `.info-sep`, Kommentar Z. ~102)
   - Shot-Szenario `rezept-alle-zeiten`
   - Bericht `docs/tasks/W.63.bericht.md`
2. **W.68:**
   - `composables/useToast.ts` (`position: "bottom-end"`, Bootstrap-Vue `useToast`)
   - `App.vue` (`BottomNav`, `has-bottom-nav`, `--z-bottom-nav`)
   - Seiten mit FAB (`HomeView`)
   - `TransferNotice.vue` und `ImportNotice.vue` als Nutzer
3. **W.69:**
   - `backend/app/routes/ai.py` (`_import_url`, `image_source` nur beim URL-Weg)
   - `backend/app/services/page_image.py`
   - `frontend/src/js/linkedImage.ts`, `components/edit/EditImage.vue` (Hinweis)
   - Bericht `docs/tasks/W.65.bericht.md`
4. Rules `.claude/rules/frontend.md`, `.claude/rules/ai-import.md`, `.claude/rules/screenshots.md`

## Auftrag
### W.67 Trennpunkt
1. **Punkt am Zeilenende:** Der Trennpunkt hängt am vorherigen Eintrag, nicht am folgenden. Bricht die Zeile um, steht er also am Ende der oberen Zeile, die neue Zeile beginnt mit einer Zeit. Umsetzung z. B. Eintrag samt nachfolgendem „ · “ in einem `nowrap`-Block, Umbruchmöglichkeit nur nach dem Punkt.
2. **Unverändert:** Screenreader-Text (verborgenes Komma) und Darstellung ohne Umbruch.
3. **PDF prüfen:** Gibt es dort dasselbe Problem (`recipePdf.ts`), gleich mitziehen; sonst im Bericht vermerken.

### W.68 Toast-Position
4. **Platzierung:**
   - Mit Bottom Nav (`route.meta.mode === "browsing"`) liegen Toasts oberhalb der Bottom Nav, samt `safe-area-inset-bottom`.
   - Mit FAB liegen sie oberhalb des FAB oder seitlich so versetzt, dass sie ihn nicht verdecken. Ohne beides bleibt es wie heute.
   - Lösung über CSS-Variable bzw. Klasse am Toast-Container. Die Toasts selbst ändern sich nicht.
5. **Breiten:** 375 px, 390 px, Desktop. Auf dem Desktop bleibt es unten rechts. (Korrektur Master nach Bericht: Die Bottom Nav gibt es im Modus „browsing“ bei jeder Breite, die Regel gilt also auch am Desktop.)

### W.69 KI-Bildhinweis bei Text und HTML
6. **Backend:**
   - Beim Text- und HTML-Import mit `imageurl` von der KI gilt `image_source: "ai"`.
   - Beim HTML-Import liegt das HTML vor. Dort gilt dieselbe Prüfung wie beim URL-Import: Link wörtlich im HTML, auflösen, nur http(s), sonst verwerfen. Dafür die Funktionen aus `page_image.py` wiederverwenden. Die Seiten-URL für relative Links ist hier unbekannt; relative Links verwerfen.
   - Beim reinen Text-Import (kein HTML): Link nur übernehmen, wenn er im Text wörtlich steht, sonst verwerfen.
   - Bildimport (Fotos): unverändert, `image_source: null`.
7. **Frontend:** Der Hinweis erscheint wie beim URL-Import. Gibt es dazu keinen eigenen Code, reicht ein Test.

### Gemeinsam
8. **Tests:**
   - W.67: Infozeile mit vier Zeiten; das Element nach einem Umbruchpunkt ist eine Zeit, kein Trenner (Struktur-Test). Dazu der Shot.
   - W.68: Klasse bzw. Variable gesetzt mit und ohne Bottom Nav; Shot eines Toasts auf Home bei 375 px.
   - W.69: Text-Import mit Link im Text → `ai`; Link nicht im Text → verworfen; HTML mit relativem Link → verworfen; HTML mit absolutem Link im HTML → `ai`.
9. **Screenshots:** vorher/nachher für alle drei (`docs/plans/W.67/`), nur die nötigen Geräte, keine Duplikate.
10. **Doku:** Rules nachziehen.

## Nachtrag W.70 (Master, 2026-11-24, per Nachricht zugestellt)
- Bild-URL `/api/v1/images/<id>` im neuen Tab zeigt eine leere Seite: Der von `vite-plugin-pwa` (`generateSW`) erzeugte Service Worker beantwortet Navigationen mit `index.html` (SPA-Rückfall), auch unter `/api/`. In `frontend/vite.config.js` unter `workbox` `navigateFallbackDenylist: [/^\/api\//]` setzen. Vorher prüfen, ob der Rückfall wirklich greift (erzeugtes `dist/sw.js` bzw. Workbox-Doku), im Bericht belegen. Test bzw. Prüfung der erzeugten Konfiguration, Rule `frontend.md` (Service Worker) ergänzen.

## Nicht in diesem Auftrag
- Toast-Gestaltung oder -Texte
- Eigener Seitenabruf beim HTML-Import

## Entscheidungen, die ich treffe
- keine. Alle drei Punkte sind entschieden (PO 2026-11-24).

## Fallstricke
- **W.67:** Ein `nowrap` über die ganze Zeitgruppe wäre falsch. Dann bräche bei 375 px gar nichts mehr um, und es gäbe horizontalen Überlauf. Nur Eintrag plus Trenner zusammenhalten.
- **W.68:** Bootstrap-Vue rendert den Toast-Container selbst (`position: "bottom-end"`). Erst prüfen, wie sich der Container stylen lässt (Klasse, Teleport-Ziel, globale CSS-Regel), ohne `!important`-Kaskaden. Die Bottom Nav gibt es nur im Modus „browsing“, also z. B. nicht im Editor.
- **W.69:** Beim Text-Import darf kein Bildlink durchgehen, der nicht im Text steht. Die KI könnte einen aus der Erinnerung liefern.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Kein Zeilenanfang mit „·“ (Shot bei 375 px mit vier Zeiten)
- Toasts verdecken auf dem iPhone weder Bottom Nav noch FAB (Shot)
- `image_source: "ai"` bei Text- und HTML-Import nur für geprüfte Links; Hinweis sichtbar
- Verifikation gemäß Projekt-CLAUDE.md (Frontend und Backend)
