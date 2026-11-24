# Bericht U.23: PDF in geteilten Rezepten, Ränder der Eingabefelder

> Branch `U.23-pdf-geteilt-und-raender` · Basis `de3d734` (HEAD-Start `becd309`, nur `docs(roadmap)`) · Stand siehe letzter Commit · 2026-11-24 · Dauer: 07:53 – 08:40 (47 min, davon Warten an Checkpoints 0 min; ~28 min davon ein einmalig hängender Build, siehe Verifikation) · Status: fertig

## Ergebnis
Im geteilten Rezept (`/s/:token`, ohne Anmeldung) steht rechts in der Kopfzeile ein Knopf „PDF“ (Name „Als PDF teilen“). Er öffnet dasselbe `RecipePdfSheet` wie die Rezeptansicht: Erst erzeugen, dann „Teilen“ als eigener Tipp oder Download. Die Portionen kommen aus der Ansicht, das Bild über die öffentliche Bild-URL. Store und Sitzung braucht der Ablauf nicht. Alle Eingabefelder (`.form-control`, `.form-select`, `.form-check-input`) haben jetzt zentral einen Rand aus dem neuen Token `--color-border-strong`, mit ≥ 3:1 gegen jede Fläche, hell und dunkel.

## Commits
- `b4475ff` feat(frontend): geteiltes Rezept als PDF teilen
- `687184a` fix(frontend): Ränder der Eingabefelder mit 3:1
- `d0e10d2` docs(frontend): Kontraste der Feldränder und PDF im geteilten Rezept
- `ab6924e` docs(frontend): Screenshots U.23/U.24 und Shot-Szenarien
- Bericht (dieser Commit)

## Verifikation
- `npm run lint:check` → grün (19 s)
- `npm run typecheck` → grün (14 s)
- `npm test` → 81 Dateien, 1014 Tests grün, 22,5 s (Seed `1795504114245`). Die Warnungen „Failed to resolve component: router-link“ gab es schon vorher (siehe Bericht 10.1).
- `npm run build` → grün. Im Verifikationslauf dauerte er 1704 s, ein erneuter Lauf direkt danach 5,8 s. Die Ursache des Hängers ist nicht untersucht und war nicht reproduzierbar.
- Die gezielten Specs (`SharedRecipe.spec.ts`, `RecipePdfSheet.spec.ts`) liefen dreimal mit wechselndem Seed, jedes Mal grün.
- Sichtprüfung: `npm run shots`, iPhone hell und dunkel, unter `docs/plans/u24-feldraender/`:
  - `geteilt-pdf`: Knopf „PDF“ neben „Geteiltes Rezept“, ohne Sitzung (Seed `user: null`). Weil die Harness den Service Worker blockiert, zeigt die Aufnahme auch, dass `/s/:token` ohne SW lädt.
  - `suche`: Ruhezustand von Suchfeld und Auswahlfeldern.
  - `suche-fokus`: Primär-Rand plus Fokusring, klar vom Ruhezustand unterscheidbar.
  - `ki-import-text`: Textfeld im Sheet.
  - `edit-zeilen-zutaten`: Titel, Ergibt, Schalter, Zutatzeilen.
  - `edit-weitere-angaben-offen`: alle Felder unter „Weitere Angaben“.
  - `verwaltung-links`: „Max. Laufzeit“, darunter die Konfliktauswahl.
- Nicht geprüft: echter PDF-Export im Browser aus `/s/:token`. Sheet, Renderer und Bildpfad sind dieselben wie in 10.1, dort im Browser geprüft. Den roten Fehlerrand habe ich nur nachgerechnet, nicht fotografiert; kein Szenario hat ein ungültiges Feld.
- Prüfzeit: ~1,5 min ohne den Build-Hänger; größter Posten: Tests.
- Tests: +4 / −0 in `SharedRecipe.spec.ts` (Knopf; Erzeugung ohne Pinia mit genau zwei Abrufen ohne `Authorization`, mit Bild; Bild 404 → PDF ohne Bild mit Hinweis; Teilen als eigener Tipp). Suite vorher nicht gemessen, nachher 22,5 s. Vitest gibt keine Einzelzeiten aus.
- Prüfskripte: Die Kontrastrechnung liegt nur im Scratchpad, die Werte stehen in `docs/DEVELOPMENT-GUIDELINES.md` 6.5.

### Kontraste `--color-border-strong`
| Paar | hell `#857b73` | dunkel `#857c74` |
|---|---|---|
| / Fläche (`surface`) | 3,68 | 4,19 |
| / erhöhte Fläche (Sheets, Karten) | 4,04 | 3,67 |
| / `surface-dim` (Body ab 1248 px, dann auch Feldfläche) | 3,26 | 3,67 |
| / `primary-subtle` | 3,46 | 3,14 |
| Fehlerrand Bootstrap (#dc3545 / #ea868f) / Fläche, erhöhte Fläche | 4,02 / 4,42 | 6,78 / 5,94 |
| Unterschied Ruhe ↔ Fokus (Primär) / ↔ Fehler (Rot) | 1,40 / 1,09 | 1,54 / 1,62 |

Fokus und Fehler unterscheiden sich vom Ruhezustand durch den Farbton, beim Fokus zusätzlich durch den 4-px-Ring und beim Fehler durch Symbol und Text. Durch die Helligkeit unterscheiden sie sich nicht. Der Token liegt bewusst heller als `text-muted` (#675e57, 5,63:1), damit Formulare nicht schwer wirken. Er erreicht 3:1 auch auf der dunkelsten Fläche.

## Struktur und Doku
- Keine neuen Module. Keine bewussten Duplikate: Sheet und `useRecipePdf` sind unverändert wiederverwendet, `useRecipePdf` brauchte keine Anpassung, weil es weder Store noch Sitzung nutzt.
- Nachgetragen:
  - `docs/DEVELOPMENT-GUIDELINES.md` 6.5: zwei Tabellenzeilen und die Regel zu Feldrändern.
  - `.claude/rules/frontend.md`: Absatz PDF-Export, um das geteilte Rezept ergänzt.

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- **Knopf zeigt „PDF“ statt „Als PDF teilen“.** Der zugängliche Name ist „Als PDF teilen“ (`aria-label` und `title`, enthält den sichtbaren Text, WCAG 2.5.3). Die volle Beschriftung passt bei 390 px nicht neben „Kochbuch“ und „Geteiltes Rezept“ in die Kopfzeile.
- **Ort Kopfzeile statt Fußzeile:** Sie ist ohne Scrollen erreichbar und liegt an der Stelle des ⋮ der Rezeptansicht. In der Fußzeile stünde der Knopf erst hinter dem Rezept, bei langen Rezepten weit unten.
- **Zwei Komponenten-Overrides entfernt** statt etwas zu ergänzen, beide nach Muster „zentral“:
  - Die Suche hatte `border: 2px solid var(--color-border)` und `:focus { box-shadow: none }`. Jetzt setzt sie nur noch `border-width: 2px`; Farbe und Fokusring kommen zentral. Sonst läge der Fokus nur als Grau→Grün-Wechsel bei 1,40:1 vor.
  - Die Verwaltungs-Auswahl hatte `border-color: var(--color-border)`.
- Neue Shot-Szenarien `suche`, `suche-fokus`, `ki-import-text`, `geteilt-pdf`: Für Suche, KI-Text und das geteilte Rezept gab es keine.

## Nachgetragen in Specs/Plänen
- `docs/plans/u24-feldraender/`: Screenshots

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Weitere Ränder mit `--color-border`** an Bedienelementen, die keine Eingabefelder sind (außerhalb des Auftrags „nur Eingaben“, 1,22–1,34:1). Aufwand XS–S, fachlich zu entscheiden wie U.24:
  - gestrichelter „+ Tag“ und „+ Abschnitt“ (`EditTags`, `SectionList`, `SectionCard`)
  - `admin-btn` in der Verwaltung
  - Chips im `TagPicker`
  - Portionen-Pill in `MobileIngredientsBar`
- **Portionenfeld** (`PortionControl.vue`): Feld ohne Rand, erkennbar nur an der Fläche `surface-raised` auf `divider`. Nicht nachgerechnet. Aufwand XS.
- **Fehlerrand aus Token:** `.is-invalid` nutzt noch Bootstrap-Rot (#dc3545 / #ea868f) statt `--color-danger`. Kontrast reicht, nur die Farbe weicht ab. Bewusst nicht geändert („weitere Farbänderungen“ ausgeschlossen). Aufwand XS.
- Schalter (`form-switch`) aus: Der Knopf bleibt Bootstrap-Grau mit 25 % Deckkraft, nur der Rand erreicht jetzt 3:1. Aufwand XS, falls gewünscht.
- Gerätetest: PDF aus einem geteilten Link am iPhone ohne Anmeldung (wie 10.1, manuell).

## Status je Roadmap-Punkt
- `U.23` fertig
- `U.24` fertig

## Vorschlag Roadmap-Zeilen
`- [x] U.23 PDF in geteilten Rezepten · 2026-11-24 · <Merge-SHA>`
`- [x] U.24 Ränder der Eingabefelder ≥ 3:1 · 2026-11-24 · <Merge-SHA>`
