# Bericht U.10: Design-Tokens, Kontraste und Glossar

> Branch `U.10-tokens-und-glossar` · Basis `707838c` · Stand siehe letzter Commit · 2026-11-23 · Dauer: 23:06 – 23:33, Nacharbeit 23:39 – 23:52 (40 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Bootstrap liest seine Farben jetzt zentral aus den Design-Tokens (`src/assets/bootstrap-theme.css`, eingebunden nach `bootstrap.css`). Damit kommt Bootstrap-Blau nicht mehr vor, auch nicht bei Knöpfen, Reitern, Fokusringen und der Formular-Auswahl. Alle Token-Paare sind nachgerechnet: Text liegt hell und dunkel bei ≥ 4,5:1, Ränder bei ≥ 3:1. Tag-Badges, Kartenplatzhalter und Manifest-Farben laufen über Tokens. Die Texte folgen dem Glossar, auch die Backend-Meldungen, die das Frontend zeigt. Ein Test hält die ersetzten Begriffe fern, und das Glossar steht in den Guidelines.

## Commits
- `208b9ab` fix(frontend): Bootstrap zentral auf Design-Tokens, Kontraste angehoben
- `d8fd6dc` fix(frontend): Komponentenfarben und Tag-Badges aus Tokens
- `a6d2602` fix(frontend): Platzhalter ohne Bild gedämpft aus Tokens
- `7183705` fix(pwa): theme_color und background_color auf die Chrome-Farbe
- `03667af` chore(frontend): ungenutzte Quick-Actions-Regeln entfernen
- `02dead5` fix(backend): Meldungen nach dem Glossar
- `db246d0` test(frontend): Test gegen ersetzte Begriffe in src
- `ff4e1d9` fix(frontend): Begriffe nach dem Glossar, Anker #links
- `a02e3bb` docs(frontend): Glossar, Farben und Kontraste in den Guidelines
- `6712218` Merge branch 'main' into U.10-tokens-und-glossar (nur `docs(roadmap)` 7.1)
- `79ef519` docs(frontend): Screenshots U.10 vorher und nachher
- `2ae0e36` docs: Bericht U.10
- Nacharbeit 1: `1f07a95`, `2ef0423`, `552cf8a`, `ca6f10e`, `759bee0`, `622bfc9` (siehe „Nacharbeit“)

## Verifikation
- `npm run lint:check` → grün (18 s)
- `npm run typecheck` → grün (15 s)
- `npm test` → 77 Dateien, 961 Tests bestanden, 11,1 s (Seed `1795473041046`)
- `npm run build` → grün (7 s)
- Backend (`uv sync --frozen --python cpython-3.14-windows-x86_64-none`, wegen der ARM-Falle aus `backend-tooling.md`) `&& uv audit --frozen --preview-features audit-command && uv run ruff check && uv run ruff format --check && uv run pytest` → keine Schwachstellen, Ruff grün, 247 bestanden, 45 übersprungen (DB), 2,8 s. Kein Container-Build: keine Abhängigkeiten, kein Dockerfile und keine Migration geändert.
- Negativprobe des Glossar-Tests: eine temporäre Datei mit „Share-Link Units“ lässt zwei Fälle scheitern, die Fundstelle wird genannt.
- Sichtprüfung: `npm run shots`, iPhone hell und dunkel, vorher (`docs/plans/u10-tokens/vorher/`) und nachher (`docs/plans/u10-tokens/nachher/`). Szenarien: `home-karten`, `rezept-notizen-auf` (Tag), `edit-oben`, `ki-import-seiten`, `ki-import-ergebnis`, Verwaltung `verwaltung-freigaben` (vorher) bzw. `verwaltung-links` (nachher). Dunkel per Ausschnitt geprüft: Auf Primär und Gefahr steht dunkle Schrift, das deaktivierte ◀▶ ist deutlich blasser als das aktive.
- Prüfzeit: ~3 min; größter Posten: Shots (je 2 Bilder pro Szenario, mit Build)
- Tests: +6 / −0 (`glossary.spec.ts` 5, `RecipeCard.spec.ts` 1). Angepasst wurden 5 Specs: Administration, ProfileView, ai, useRecipeHelper, AdminAi (nur ein Kommentar). Suite vorher nicht gemessen, nachher 11,1 s. Langsamstes Backend: `test_process_image_sizes_and_format[size0-JPEG…]` 0,48 s. Vitest gibt keine Einzelzeiten aus.
- Prüfskripte: Die Kontrastrechnung (WCAG-Formel, Alpha gegen den Grund gemischt) liegt nur im Scratchpad. Die Werte stehen in `docs/DEVELOPMENT-GUIDELINES.md` 6.5.

### Kontrasttabelle (Endwerte)
| Paar | hell | dunkel |
|---|---|---|
| Text / Fläche, erhöhte Fläche | 13,40 / 14,72 | 13,84 / 12,12 |
| Grau `text-muted` (#675e57 / #a69c95) / Fläche, erhöht | 5,63 / 6,18 | 6,38 / 5,58 |
| Grau / `primary-subtle`, `divider` | 5,30 / 5,24 | 4,78 / 5,06 |
| Primär als Text (#5a6c32 / #8fa85c) / Fläche, erhöht | 5,15 / 5,65 | 6,47 / 5,66 |
| Tag: Primär / `primary-subtle` | 4,85 | 4,85 |
| Schrift auf Primär, normal / Hover (hell Weiß, dunkel #1e1b18) | 5,79 / 7,52 | 6,47 / 8,15 |
| Chrome-Text / Chrome | 10,66 | 14,39 |
| Chrome-muted Alpha 0,7 (inaktive Tabs) / Chrome | 6,13 (vorher 3,97) | 7,48 (vorher 3,78) |
| Gefahr als Text (#c0392b / #e8776b) / Fläche, erhöht | 4,83 / 5,31 | 5,94 / 5,21 (vorher 3,15) |
| Schrift auf Gefahr | 5,44 | 5,94 |
| Hinweis `warning-text` / `warning-bg` | 7,28 | 8,22 |
| Text auf neutralem Knopf | 11,89 | 9,46 |
| Rand Umrissknopf (Grau) / erhöhte Fläche | 6,18 | 5,58 |
| Platzhalter-Symbol / Platzhalter-Fläche | 5,00 | 5,58 |
| deaktiviert (Grau, Deckkraft 0,65) / erhöhte Fläche | 2,88 | 3,23 |
| Stern und ⋮ ohne Bild (Text / Platzhalter, Nacharbeit) | 11,89 | 12,12 |
| Hinweis-Schrift (`text-warning`, „Läuft ab“) / erhöhte Fläche | 7,80 | 9,32 |
| Erfolg / `success-bg`, erhöhte Fläche | 5,32 / 6,15 | 7,69 / 8,47 |
| Favorit / Fläche, erhöhte Fläche, Platzhalter | 3,91 / 4,29 / 3,47 | 10,64 / 9,32 / 9,32 |
| Favorit hell (#ffc107) / Chrome | 7,41 | 11,35 |
| Fokusring (Alpha 0,8) / Fläche, erhöhte Fläche | 3,45 / 3,68 (vorher 1,62) | 4,62 / 4,17 (vorher 2,34) |

Deaktivierte Elemente sind von WCAG 1.4.3 ausgenommen. Grau auf einem deaktivierten neutralen Knopf liegt dunkel bei 4,36; das betrifft nur diesen Zustand.

### Glossar: Fundstellen
- `views/Administration.vue`: Abschnitt „Freigaben“/`#freigaben` → „Geteilte Links“/`#links`, dazu Spec und Shot-Szenario
- `views/ProfileView.vue`: Untertitel „Nutzer, KI, Freigaben, Wartung“ → „Nutzer, KI, Links, Wartung“, dazu Spec und Shot-Szenario `profil.ts`. Der Zähler springt weiter nach `#nutzer`, keine Änderung nötig.
- `components/admin/AdminShares.vue`: „Freigaben konnten nicht geladen werden.“, „Lade Freigaben…“, „Keine aktiven Freigaben.“ → Links
- `views/SharedRecipe.vue`: „Dieser Share-Link ist abgelaufen.“ → „Dieser Link ist abgelaufen.“
- `api/ai.ts`: „(Rolle Editor nötig)“ → „(Rolle „Bearbeiten“ nötig)“; Kommentar „AI-Import“ → „KI-Import“. Ebenso der Kommentar in `js/imageResize.ts`, ein Kommentar in `js/appendFeedback.ts` (Share-Link) und einer in `AdminAi.spec.ts`.
- `composables/useRecipeHelper.ts`: fehlende Ergibt-Einheit „Units“ → „Portionen“ (samt Spec)
- `views/HomeView.vue`: „Ein Administrator muss …“ → „Jemand mit der Rolle „Verwalten“ muss …“
- `views/Recipe.vue`: „… wartet auf Freigabe durch einen Admin.“ → „… wartet auf Freigabe.“
- `components/admin/AdminUsers.vue`: „nur ein anderer Admin“ → „nur jemand anderes mit der Rolle „Verwalten““; Abbrechen → „Rolle behalten“
- Rückfragen mit Verb statt „Abbrechen“: `AdminZipImport.vue` „Nicht importieren“, `AdminMaintenance.vue` „Nicht jetzt“ bzw. „Nicht bereinigen“
- Backend (`detail`): `routes/ai.py` „AI-Antwort“ → „KI-Antwort“; `routes/shares.py` und `routes/admin.py` „Share-Link nicht gefunden/abgelaufen“ → „Link …“, „User“ → „Nutzer“; `auth/dependencies.py` Rollenmeldungen → „Rolle Bearbeiten oder Verwalten erforderlich“, „Rolle Verwalten erforderlich“, Wartehinweis → „Dein Account wartet auf Freigabe.“; `routes/recipes.py` „(Admins: alle)“ → „(Rolle Verwalten: alle)“
- Ohne Änderung geprüft: Rollen (`roleLabel`, U.8), Editor-Begriffe (U.5/U.19), Zeiten Std./Min. (`formatRecipeTime`, auch PDF über `infoTimes`), Teilen-Sheet (schon „Link“), PDF-Texte (Portionen über `usePortions`). „Minuten“ steht nur noch in Fließtexten („Kann einige Minuten dauern“, Eingabehinweis), nicht in Zeitangaben. „Abbrechen“ bleibt für laufende Vorgänge (Erkennung) und als Vorgabe von `AppActionSheet`/`SectionNameSheet` (Formular-Sheet).

## Struktur und Doku
- Neu: `src/assets/bootstrap-theme.css` mit 252 Zeilen und der gesamten Bootstrap-Abbildung. Die `--bs-*`-Überschreibungen sind aus `App.vue` dorthin gezogen; `App.vue` hält nur noch die Tokens. Neu ist außerdem `src/glossary.spec.ts`.
- Berührte Aussagen: nachgetragen in `docs/DEVELOPMENT-GUIDELINES.md` (6.5 Farben und Kontraste, 6.6 Begriffe) und `.claude/rules/frontend.md` (Verweis, Anker `#links`, Kartenplatzhalter).

## Mitgenommen
- `03667af` ungenutzte `.quick-actions`-Regeln aus `recipe-layout.css` entfernt (enthielten feste Farben) · XS

## Rückfragen
- keine

## Nacharbeit
- **Runde 1** (23:39 – 23:52):
  1. Weißer Stern und ⋮ auf hellem Platzhalter (1,27:1) → `2ef0423`: Ist kein Bild da, trägt die Karte die Klasse `.no-image`; Stern und ⋮ stehen dann in `--color-text` ohne Schatten (11,89 hell / 12,12 dunkel), Hover in `--color-neutral-hover`. Neuer Test in `RecipeCard.spec.ts`, Shot `home-karten`.
  2. `text-warning` war Bootstrap-Gelb:
     - → `1f07a95`: `--bs-warning`/`--bs-warning-rgb` zeigen jetzt auf `--color-warning-text`, damit ist `.text-warning` Hinweis-Schrift.
     - → `2ef0423`: „Läuft ab“ im Teilen-Sheet über `.share-expiring` in `--color-warning-text` (7,80 / 9,32).
     - Der gefüllte Stern nutzt eigene Tokens:
       - `favorite-icon` in `--color-favorite`: Bernstein #a86b12 hell (3,91 Fläche, 3,47 Platzhalter), #f0c674 dunkel.
       - Auf Chrome und Bildern zusätzlich `favorite-on-dark` in `--color-favorite-bright` #ffc107 (7,41 / 11,35 auf Chrome).
       - Betrifft Karte, Rezeptkopf und Favoriten.
     - Der Entwurfsstift auf der Karte nutzt `--color-warning-text` statt `--bs-warning`. Ein Test prüft die Stern-Klassen mit und ohne Bild.
  3. → `1f07a95`:
     - `alert-success` auf die neuen Tokens `--color-success` (#3d6b2a / #a3cf8a) und `--color-success-bg` (5,32 / 7,69). Damit ist auch „verfügbar“ in der Verwaltung ≥ 4,5:1 (vorher #27ae60).
     - `--color-info` entfernt.
     - `bootstrap-theme.css`: Alle `--bs-*`, die einem Token entsprechen, zeigen per `var()` darauf, in einem Block für beide Themes. Hex bleibt nur für `*-rgb`-Tripel und Werte ohne Token (`--bs-tertiary-color`, `--bs-border-color-translucent`). `--bs-secondary-bg` setze ich nur dunkel, hell bleibt Bootstrap (Fläche deaktivierter Felder).
  4. Fokusring → `1f07a95`:
     - `--color-focus-ring` mit Alpha 0,8: 3,45 Fläche / 3,68 erhöhte Fläche hell, 4,62 / 4,17 dunkel.
     - `.btn` nutzt ihn jetzt auch (`--bs-btn-focus-box-shadow`, vorher Bootstrap-Alpha 0,5).
  5. → `552cf8a`: „Bitte den Betreiber kontaktieren.“ statt „Server-Admin“.
  6. → `ca6f10e`: `apple-mobile-web-app-status-bar-style` von `default` auf `black`, dazu `<meta name="theme-color">` hell #3b3531 und dunkel #161311 per `media`. Begründung:
     - `default` ergibt eine helle Leiste über der dunklen Kopfzeile.
     - `black` macht die Leiste schwarz mit weißer Schrift. Der Inhalt beginnt laut Apple-Doku darunter, `padding-top: env(safe-area-inset-top)` schadet also nicht.
     - `black-translucent` legt den Inhalt unter die Leiste. Der Safe-Area-Streifen zeigt dann die helle `body`-Fläche, also weiße Schrift auf hellem Grund. Das ginge nur mit einem eigenen farbigen Streifen.
     - Laut WebKit-Bug 260508 übernehmen bereits installierte PWAs eine Änderung erst nach erneutem Hinzufügen zum Home-Bildschirm (unbestätigt für die aktuelle iOS-Version, nicht am Gerät geprüft).
     - `theme-color` per `media` folgt dem System, nicht der Darstellungswahl im Profil.
  - Doku → `759bee0`: Kontrasttabelle und Regeln in `DEVELOPMENT-GUIDELINES.md` 6.5 ergänzt.
  - Shots → `622bfc9`: `nachher/` neu, dazu `rezept-teilen-sheet`.
  - Verifikation nach der Nacharbeit:
    - Frontend: lint, typecheck und build grün, Tests 77 Dateien und 962 grün in 10,0 s (Seed `1795474172429`).
    - Backend: audit ohne Funde, Ruff grün, pytest 247 grün und 45 übersprungen.

## Abweichungen vom Auftrag
- **Primärgrün hell selbst abgedunkelt** (#6b7f3b → #5a6c32, Hover #4b5a29), statt wie im Audit ein eigenes `--color-primary-text` einzuführen. Grund: Weiß auf dem alten Grün erreicht nur 4,45:1, und die Beschriftung von Primärknöpfen ist Text. Ein einziges Token erfüllt beide Rollen. Der Farbton bleibt gleich, sichtbar ist der Unterschied nur in der Helligkeit (siehe Shots). Wer am alten Ton festhalten will, braucht zwei Tokens und muss Knöpfe dunkler setzen als Text.
- **Grau** #675e57 (hell) und #a69c95 (dunkel) statt #6e655e aus dem Audit: Nur so erreichen alle Flächen, auf denen Grau steht (auch `surface-dim`, `primary-subtle`), 4,5:1.
- **`apple-mobile-web-app-status-bar-style`:** In der Nacharbeit von `default` auf `black` umgestellt (siehe „Nacharbeit“). Am Gerät nicht geprüft (Audit Abschnitt 11, Punkt 10).
- Die Kartenplatzhalter verwenden keine `placeholder-image.png` mehr. Die Datei hängt nur noch am ungenutzten `recipePictureSrc`.
- Commit-Reihenfolge: `db246d0` (Glossar-Test) steht vor `ff4e1d9` (Texte). Auf `db246d0` allein scheitert der Test; ab `ff4e1d9` ist er grün.

## Nachgetragen in Specs/Plänen
- nichts (Glossar und Kontraste stehen in den Guidelines, siehe oben)

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Ränder von Eingabefeldern** (`--color-border` #e0dbd5 auf erhöhter Fläche: 1,34:1; dunkel ähnlich) erreichen die 3:1 für Bedienelemente nach WCAG 1.4.11 nicht. Bootstrap liegt dort ebenso. Das zu ändern verändert das Erscheinungsbild aller Formulare; das ist eine fachliche Entscheidung. Vorschlag: eigenes Token `--color-border-strong` für Formularränder · XS–S
- **Mengen in `--color-text` mit Gewicht 600** (Vorschlag aus X-01): nicht umgesetzt, weil es nicht im Auftrag steht. Das Grau erreicht jetzt 5,6:1 · XS
- **`placeholder-image.png` und `recipePictureSrc`/`picture_src`** in `useRecipeHelper` sind ungenutzt und können entfallen · XS
- **Am Gerät prüfen:** Statusleiste und Splash mit `theme_color` #3b3531 (iOS, Android)
- **„Rezept importieren“** im KI-Ergebnis bleibt bis 7.1 (A-02: ein Verb). Nicht geändert.
- Nicht auf Tokens umgestellt sind die Rohantwort im KI-Import (`bg-dark text-light`, nur für Admins) und `alert-danger` (semantische Bootstrap-Farbe mit eigenem Dunkelwert).
- `--color-warning` (#e67e22) erreicht als Randfarbe neben dem HACCP-Hinweis auf heller Fläche nur 2,53:1. Der Rand ist Schmuck, den Hinweis tragen Fläche und Text; trotzdem bei Gelegenheit nachdunkeln · XS

## Status je Roadmap-Punkt
- `U.10` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.10 Design-Tokens, Kontraste und Glossar · 2026-11-23 · <Merge-SHA>`
