# Roadmap my-cookbook

Stand: 2026-11-23 · Legende: `[ ]` offen · `[~]` in Arbeit · `[x]` erledigt · `~~…~~` verworfen
Aufwand: XS ≲ 30 min · S ≲ 1 h · M ≈ 2–4 h · L ≈ 1 Tag+

Erledigt (Archiv): Sprints 0–3, UX-1 bis UX-7, Sprint 9 (Design-System) → [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md)

## W — Wartung 🔜
Projektstandard, Altlasten, Qualitätssicherung und Zuverlässigkeit. Reihenfolge der offenen Punkte: W.48 frei; W.21 nach Release von PostgreSQL 19.1 (vor dem Umzug Gesamtexport ziehen).
Erledigt (Archiv): W.1, W.2, W.3, W.4, W.5, W.6, W.7, W.8, W.9, W.10, W.11, W.12, W.13, W.14, W.15, W.16, W.17, W.18, W.19, W.20, W.22, W.23, W.25, W.26, W.27, W.28, W.29, W.30, W.31, W.32, W.33, W.34, W.35, W.36, W.37, W.38, W.40, W.41, W.42, W.43, W.45, W.46, W.47 · verworfen: W.39 → [roadmap-archiv.md](docs/roadmap-archiv.md)

- [ ] W.21 PostgreSQL 16 → 19: Dump/Restore als Skript mit Zielversion als Parameter (`scripts/pg-major-upgrade.sh`: Backup, Stopp, neues Volume an `/var/lib/postgresql` – ab 18 liegt PGDATA unter `/<major>/docker`, Restore, Gegenprüfung; altes Volume als Rückweg), CI, DB-Tests, Compose-Beispiel und Doku auf 19, Probelauf mit Kopie der Produktivdaten, Checkpoint vor dem Live-Schritt · M · Opus · nach Release von 19.1 (voraussichtlich 2027-02; PG 16 hat Support bis 2028-11) · Server ohne Git-Checkout (Skript per `scp`), vorher Backup laut README
- [ ] W.48 Vitest dauerhaft in zufälliger Reihenfolge (`sequence.shuffle`, Seed im Log, reproduzierbar per `--sequence.seed`), übrige Specs mit nur `vi.clearAllMocks` prüfen; Test für Rolle aus dem Cache beim Start (`roleKnown` über Hydration) · XS–S · Opus · [Bericht W.47](docs/tasks/W.47.bericht.md)

## U — UX-2
Bewertung und Verbesserung der Bedienung in Rezeptansicht, Bearbeitung, Profil und Verwaltung. Grundlage: [Audit](docs/plans/ux-audit.md) (61 Befunde, IDs in Klammern), Editor nach [Konzept](docs/plans/konzept-editor.md) (D1–D15 entschieden 2026-11-23). Reihenfolge: Editor U.5 → U.6 → U.19, danach 7.1; U.4 frei (nicht parallel zu U.16, beide Rezeptansicht; U.17 bündelbar), danach U.20 (vor 10.1); U.9 frei (nach 11.1, vor 11.2); U.10 frei; danach U.14, U.7. Touch-Ziele (X-03) je Ansicht im jeweiligen Punkt. Offene Entscheidung beim Zuschnitt: Glossar (X-06, bei U.10).
Erledigt (Archiv): U.1, U.3, U.8, U.11, U.12, U.13, U.15 → [roadmap-archiv.md](docs/roadmap-archiv.md)

- [~] U.4 Rezeptinhalt vollständig: Notizen/Verarbeitung/HACCP (R-03), Infozeile (R-04), Zeiten ohne doppeltes „Min“ (R-08), unbekanntes Rezept (R-09), `getStepNumber` entfernen (R-13), ohne Bild (R-14) · M (mit U.17) · Opus · 2026-11-23 · [Auftrag](docs/tasks/U.4-rezeptinhalt-vollstaendig.md)
- [~] U.5 Editor: Rahmen und Kopf (Kopfleiste, Verlassen-Sheet, Entwurf-Banner, Seitenreihenfolge, Ergibt-Parser, Tags, Bild; D7–D12) · M · Opus · 2026-11-23 · [Auftrag](docs/tasks/U.5-editor-rahmen-und-kopf.md)
- [ ] U.6 Editor: Zeilen nach [Konzept](docs/plans/konzept-editor.md) 4.2: Zutatzeile Menge | Einheit | Name (D5), ⋯-Menü mit Rückgängig, Griffe nur breit (D6), Mengen-Parser (D7), Schrittzeile, Schrittnummern je Abschnitt (R-13), leere Zeilen verwerfen; E-03, E-04, E-05, E-11, E-14, E-15, X-07 · M · Opus · nach U.5
- [~] U.7 KI-Import glätten: `AppSheet`, Statuszeile und Abbrechen (A-03), Seitenreihenfolge (A-04), Texte (A-02 ohne Ablauf) · S–M · Opus · 2026-11-23 · [Auftrag](docs/tasks/U.7-ki-import-glaetten.md)
- [~] U.9 Verwaltung als gegliederte Seite (Nutzer, Freigaben, Export/Import, KI-Import, Wartung; V-02–V-07, E4–E6 Wartungsteil, E9) · M · Opus · 2026-11-23 · [Auftrag](docs/tasks/U.9-verwaltung.md)
- [ ] U.10 Design-Tokens und Begriffe: Kontraste (X-01), Bootstrap-Farben (X-02), Glossar (X-06, inkl. Editor-Begriffe Speichern/Schließen/Entwurf/Verwerfen/Abschnitt/Weitere Angaben/Ergibt und „Std.“/„Min.“), `theme_color` (X-10), Platzhalter dunkel (H-07) · S–M · Opus · nach W.15
- [ ] U.14 Karten, Tags und Semantik: Tag-Bedienung an der Karte mit `TagPicker` aus U.5 (Inline-Tag-Editor entfällt), Demo-Rezept (H-04), Kartenmenü/FAB mit `AppMenu` (H-05), Karten barrierefrei (H-06), Seitenstruktur (X-09), Teilen-Sheet (R-12), Kopfmenü (R-15) · S–M · Opus · nach U.5
- [ ] U.16 Wake Lock in geteilten Rezepten (`SharedRecipe.vue`, `useWakeLock` aus U.3); Entscheidung beim Zuschnitt: immer an oder eigener Schalter · XS–S · Opus · [Bericht U.3](docs/tasks/U.3.bericht.md)
- [~] U.17 Dunkelmodus: Bildfläche ohne Bild (mit R-14 in U.4) · XS · Opus · 2026-11-23 · [Auftrag](docs/tasks/U.4-rezeptinhalt-vollstaendig.md)
- [ ] U.18 Löschen mit Rückgängig statt Rückfrage: Rezept sofort ausblenden, Toast „Rezept gelöscht · Rückgängig“ (5 s), DELETE verzögert mit Vormerkung nach `pendingCreates`-Muster (X-08) · M · Opus · nach U.11 · [Bericht U.11](docs/tasks/U.11.bericht.md)
- [ ] U.19 Editor: Abschnitte nur bei Bedarf nach [Konzept](docs/plans/konzept-editor.md) 4.1 (D2 B): Aufteilen-Sheet, Abschnittsmenü, Löschen mit Wahl und Rückgängig (D4), eindeutige Namen und Normalisierung (D3, Regeln 1–3, verwaiste vorne D15); E-06, E-12, E-13 · M · Opus · nach U.6
- [ ] U.20 Zeiten als Minuten (R-08): `prep_time`/`cook_time`/`total_time`/`bake_time` als Zahl, Datenmigration des Freitext-Bestands, KI-Prompt, Editor, Anzeige ab 60 Min. als „1 Std. 30 Min.“ (gemeinsame Funktion), YAML/ZIP alt lesbar; Checkpoints nach Erkundung (Umgang mit nicht umrechenbaren Angaben) und vor Migration (Probelauf auf Dump-Kopie) · M–L · Opus · Start manuell · nach U.4, vor 10.1

## 5 — Einkaufsliste-Export
Zutaten eines Rezepts als Einkaufsliste per Clipboard und Native Share. Plan: [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md#sprint-5-einkaufsliste-export-1-2-tage--quick-win)

- [ ] 5.1 Einkaufsliste-Export · M · Opus · wartet auf die offizielle pon-API ([developers.pon.app](https://developers.pon.app/de/), Stand 2026-11-15: „Bald verfügbar“, keine Funktionen oder Termin genannt); Zuschnitt erst mit veröffentlichter API

## 6 — Koch-Notizen
Persönliche Notizen am Rezept, auch per Spracheingabe. Plan: [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md#sprint-6-koch-notizen--spracheingabe-4-5-tage)

- [ ] 6.1 Koch-Notizen + Spracheingabe · L · Opus

## 7 — Rezept anlegen
Ein Anlegeweg, angelegt wird erst beim Speichern; der Wizard aus [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md#sprint-7-rezept-erstellungs-wizard-1-woche) entfällt (D13). Plan: [Konzept Editor](docs/plans/konzept-editor.md) 6.1, 8.2

- [ ] 7.1 Anlegen erst beim Speichern, ein Anlegeweg (H-03, A-02, Duplizieren als Entwurf; Speichern erst mit Zutat oder Schritt) · M · Opus · nach U.19

## 10 — PDF-Export
Rezepte als PDF exportieren (Drucken, Weitergeben). Ansatz offen: Print-CSS im Browser oder serverseitige Erzeugung.

- [ ] 10.1 PDF-Export der Rezepte · M · Opus

## 11 — Export/Import
Admins exportieren den Rezeptbestand samt Bildern als ZIP und spielen ihn wieder ein. Plan: [export-import.md](docs/plans/export-import.md)
Erledigt (Archiv): 11.1 → [roadmap-archiv.md](docs/roadmap-archiv.md)

- [ ] 11.2 Import aus ZIP mit Konfliktwahl, Einzel-Import (YAML) auf UUID-Logik; Ort: Verwaltung „Export und Import“ ([Konzept](docs/plans/konzept-profil-verwaltung.md) 6.4), ersetzt den YAML-Import aus U.15; IndexedDB-„Speichern“ entfernt U.9 ; nginx: eigene `location` für den Import mit großem `client_max_body_size` (heute 10M für `/api/`) und längeren Timeouts, Gesamtexport ist schnell mehrere hundert MiB (Bericht 11.1) · M · Opus · nach U.9

## 12 — Offline-Bearbeitung
Rezepte auch ohne Netz anlegen und bearbeiten, Synchronisation beim Wiederverbinden. Zuletzt, nach allen anderen Abschnitten; setzt W.11 voraus.

- [ ] 12.1 Konzept: Änderungs-Warteschlange, Konflikte (bisher nur `updated_at`), IDs vom Client (Backend vergibt heute die ID), Bilder offline, Token-Ablauf offline; Ergebnis als Plan mit Umsetzungspunkten · M · Opus

## Später
- [ ] S.1 Rezept-Tracking serverseitig: „Zuletzt geöffnet“ je User, „Beliebt“ über alle → [IDEAS.md](docs/IDEAS.md#1-rezept-tracking-beliebt--zuletzt-geöffnet)
- [ ] S.2 Home zum Dashboard ausbauen („Beliebt“, „Zuletzt hinzugefügt“) → [IDEAS.md](docs/IDEAS.md#2-dashboard-statt-galerie)
- [ ] S.3 `root_path` über nginx ablösen (`proxy_pass` ohne `/api`, `uvicorn --root-path /api`, Warnungsfilter in `main.py` entfernen), erst wenn FastAPI den Parameter entfernt · S · Sonnet · [Bericht W.20](docs/tasks/W.20.bericht.md)
