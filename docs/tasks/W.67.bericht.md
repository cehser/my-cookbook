# Bericht W.67: Feinschliff Anzeige (Trennpunkt, Toast-Position, KI-Bildhinweis, dazu W.70)

> Branch `W.67-feinschliff-anzeige` · Basis `de2361d` (HEAD bei Start `9f9548a`, nur `docs(roadmap)` dazwischen) · Stand siehe letzter Commit · 2026-11-24 · Dauer: 15:30 – 15:50 (20 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
- **W.67:** Der Trennpunkt „ · “ hängt an der Zeit davor. Bricht die Infozeile um, steht er am Ende der oberen Zeile, die Folgezeile beginnt mit einer Zeit. Im PDF gilt dasselbe über geschützte Leerzeichen vor dem Punkt.
- **W.68:** Toasts liegen über Bottom Nav und FAB (375 px, 390 px, Desktop) und bleiben dabei unten rechts.
- **W.69:** Text- und HTML-Import liefern `image_source: "ai"`, wenn der Bild-Link der KI wörtlich in der Eingabe steht und absolut `http(s)` ist, sonst wird er verworfen. Der Editor zeigt dann „Bild von der KI gefunden“.
- **W.70 (Nachtrag des Masters):** Der Service Worker beantwortet Navigationen unter `/api/` nicht mehr mit `index.html`. Ein Bild-Link im neuen Tab zeigt jetzt das Bild statt einer leeren Seite.

## Commits
- `48d2fcd` feat(ai): Bild-Link der KI auch beim Text- und HTML-Import prüfen
- `d291913` feat(frontend): KI-Bildhinweis auch beim Text- und HTML-Import
- `714b8f2` fix(frontend): Trennpunkt der Infozeile nie am Zeilenanfang
- `06b7adf` fix(frontend): PDF bricht nicht vor dem Trennpunkt um
- `a087eff` fix(pwa): SPA-Rückfall des Service Workers nicht für /api/
- `1bb4759` fix(frontend): Toasts über Bottom Nav und FAB
- `7056e96` test(frontend): Shot-Szenario ki-import-text-bild und Screenshots W.67
- `4afb198` docs(frontend): Rules zu Trennpunkt, Toast-Lage und KI-Bild bei Text/HTML
- dazu dieser Bericht

## Verifikation
- Frontend: `npm run lint:check` ✓, `npm run typecheck` ✓, `npm test` → 91 Dateien, 1256 Tests grün (Seed 1795531732654, 12,6 s), `npm run build` ✓, `npm audit --audit-level=high` → Exit 0
- Backend (x86_64-CPython laut `backend-tooling.md`; das ARM-Python scheiterte am Bau von `cryptography`): `uv sync --frozen` ✓, `uv audit --frozen --preview-features audit-command` → keine Funde, `ruff check` ✓, `ruff format --check` ✓, `uv run pytest` → 361 passed, 84 skipped (DB-Tests ohne `DB_HOST`) in 4,50 s
- Container nicht gebaut: keine Änderung an Abhängigkeiten, Dockerfile oder Migrationen
- **W.70, Beleg vorher:** Im erzeugten `dist/sw.js` stand `registerRoute(new NavigationRoute(createHandlerBoundToURL("index.html")))` ohne Denylist. Damit bekam jede Navigation `index.html`, auch `/api/v1/images/<id>`. **Nachher:** `new NavigationRoute(createHandlerBoundToURL("index.html"),{denylist:[/^\/api\//]})`. Eine nicht passende Navigation fällt auf die übrigen Routen durch (Bilder CacheFirst `recipe-images`) bzw. aufs Netz. Am Gerät mit installiertem SW nicht geprüft (der Shot-Harness blockiert Service Worker).
- **W.67, PDF:** pdfmake 0.3 bricht über `linebreak` (UAX #14) um. Geprüft mit `LineBreaker`: `"a  ·  b"` erlaubt einen Umbruch vor dem Punkt (Position 3), `"a  ·  b"` nur danach.
- **Sichtprüfung** (`docs/plans/W.67/`, nur hell, nur nötige Geräte):
  - `vorher/iphone-se-hell-rezept-alle-zeiten.png`: Folgezeile beginnt mit „· Kochen“. `nachher/…`: „Vorbereitung 20 Min. ·“ am Zeilenende, Folgezeile „Kochen 15 Min. · Backen 45 Min.“
  - `vorher/iphone-se-hell-ki-import-entwurf.png`: Toast über Bottom Nav und FAB. `nachher/iphone-se-…`, `nachher/iphone-…` (390 px), `nachher/desktop-…`: Toast über dem FAB, Nav frei. Desktop vorher siehe `docs/plans/W.66/desktop-hell-ki-import-entwurf.png` (nicht dupliziert).
  - `nachher/iphone-hell-ki-import-text-bild.png`: Text-Import, Vorschau mit „Bild von der KI gefunden“. Ohne Vorher-Shot: Vorher lieferte das Backend `null`, der Editor zeigte den Hinweis dann nie; ein Szenario nur dafür wäre ein Duplikat ohne Aussage.
- Prüfzeit: ~1 min; größter Posten: Frontend-Verifikation samt Build (48 s)
- Tests: Backend +10 / −1 (ein Test „Text-Import ohne Herkunft“ ersetzt durch 9 Parameterfälle, dazu „nie eine Ausnahme“); Frontend +15 (Text/HTML-Herkunft 2, Infozeile 1, PDF-Trenner 1, SW-Denylist 8, Toast App 1, Toast Home 2), keiner entfernt. Suite vorher nicht gemessen; nachher Backend 4,5 s, Frontend 12,6 s. Langsamste Backend-Tests: `test_truncated_gif_is_not_image` 0,90 s, `test_process_image_sizes_and_format[…JPEG…]` 0,23 s; neue Tests alle unter 0,12 s.
- Prüfskripte: nur Scratchpad (Linebreak-Prüfung, Umschreib-Skripte); Screenshots wiederholbar über die Szenarien `rezept-alle-zeiten`, `ki-import-entwurf` (`SHOTS_DEVICES=iphone-se,iphone,desktop`), `ki-import-text-bild`

## Struktur und Doku
- Neue Module: `frontend/src/composables/useToastClearance.ts` (bewusst nicht in `useToast.ts`: 17 Specs mocken `@/composables/useToast` nur mit `useToast`, ein weiterer Export dort hätte jede dieser Mocks brechen lassen), `frontend/src/js/swNavigation.ts` (Denylist für `vite.config.js` und testbar, nach dem Muster `assetCacheGuard.ts`)
- `backend/app/services/page_image.py`: neue Funktion `ai_image_in_input`, nutzt `link_in_html` und `_absolute` wieder (keine Kopie)
- Rules nachgetragen: `frontend.md` (Rezeptinhalt/Trennpunkt inkl. PDF, Toast-Lage, Service Worker/SPA-Rückfall), `ai-import.md` (Bild beim Text- und HTML-Import)

## Mitgenommen
- nichts

## Rückfragen
- keine. W.70 kam als Nachricht des Masters (PO-Freigabe 2026-11-24) und ist hier umgesetzt.

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **Desktop hat eine Bottom Nav.** Der Auftrag nimmt an, auf dem Desktop gebe es keine (Punkt 5). Tatsächlich zeigt `App.vue` sie in jedem Modus „browsing“, unabhängig von der Breite (Beleg: `docs/plans/W.66/desktop-hell-ki-import-entwurf.png`, dort verdeckt der Toast Nav und FAB). Die Regel „mit Bottom Nav darüber“ gilt deshalb auch am Desktop, der Toast bleibt dabei unten rechts. Ohne Nav (Editor u. a.) bleibt alles wie vorher.
- **W.68 über `body`-Klassen statt einer Klasse am Toast-Container:** Den Container rendert bootstrap-vue-next selbst, mit `bottom-0 end-0 p-3` (Bootstrap-Utilities, alle `!important`) und ohne eigene Klasse oder Attribute pro Position. Ohne `!important` anheben lässt er sich nur über `margin-bottom`. Die Variable `--toast-clearance` kommt aus `body.toasts-clear-nav` bzw. `body.toasts-clear-fab`. Die Toasts selbst sind unverändert.
- **W.69, HTML:** JSON-LD und `og:image` im eingefügten HTML werden nicht ausgewertet. Der Auftrag verlangt nur die Prüfung des KI-Links („dieselbe Prüfung wie beim URL-Import: Link wörtlich im HTML, auflösen, nur http(s)“); die Rangfolge der Seitenangaben bräuchte für relative Links eine Seiten-URL, die fehlt. Text und HTML werden gleich geprüft (`link_in_html`; Entitäten-Auflösung schadet bei reinem Text nicht), eine HTML-Erkennung war deshalb nicht nötig.
- **W.69, Frontend:** Die Herkunft war schon generisch, nur ein Test war nötig. Kleine Änderung trotzdem: `pageUrl` bleibt bei `ai` leer. Sonst wäre der ganze eingefügte Text bzw. das HTML als „Seiten-URL“ in die Vorlage für Editor und Entwurf gewandert.
- **W.67, PDF:** Mitgezogen auch für Tag- und Fußzeile (gleicher Trenner, gleiches Problem; ein Konstantenpaar `SEP`/`SEP_TIGHT`).

## Nachgetragen in Specs/Plänen
- `docs/plans/W.67/vorher/`, `docs/plans/W.67/nachher/`: Screenshots

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **FAB und Safe Area (unbestätigt, abgeleitet):** `.fab-container` steht bei `bottom: Nav-Höhe + space-4` ohne `env(safe-area-inset-bottom)`, die Bottom Nav ist um die Safe Area höher. Auf iPhones mit Home-Indikator (34 px) läge das FAB dann teils auf der Nav. Die Shots emulieren keine Safe Area. Am Gerät prüfen, ggf. Aufwand XS.
- **W.70 am Gerät prüfen:** installierte PWA, Bild über ⋮ bzw. Link im neuen Tab öffnen. Erst nach dem SW-Update wirksam (beim ersten Start nach dem Deploy liefert noch der alte SW).

## Status je Roadmap-Punkt
- `W.67` fertig
- `W.68` fertig
- `W.69` fertig
- `W.70` fertig (am Gerät nicht geprüft, siehe Folgepunkte)

## Vorschlag Roadmap-Zeilen
`- [x] W.67 Trennpunkt nie am Zeilenanfang · 2026-11-24 · <sha des Berichts-Commits>`
`- [x] W.68 Toasts über Bottom Nav und FAB · 2026-11-24 · <sha des Berichts-Commits>`
`- [x] W.69 KI-Bildhinweis bei Text- und HTML-Import · 2026-11-24 · <sha des Berichts-Commits>`
`- [x] W.70 SW-Rückfall nicht für /api/ · 2026-11-24 · <sha des Berichts-Commits>`
