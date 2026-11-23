# Roadmap my-cookbook

Stand: 2026-11-23 · Legende: `[ ]` offen · `[~]` in Arbeit · `[x]` erledigt · `~~…~~` verworfen
Aufwand: XS ≲ 30 min · S ≲ 1 h · M ≈ 2–4 h · L ≈ 1 Tag+

Erledigt (Archiv): Sprints 0–3, UX-1 bis UX-7, Sprint 9 (Design-System) → [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md)

## W — Wartung 🔜
Projektstandard, Altlasten, Qualitätssicherung und Zuverlässigkeit. Reihenfolge der offenen Punkte: W.45, W.46 und W.47 frei; W.21 nach Release von PostgreSQL 19.1 (vor dem Umzug Gesamtexport ziehen).
Erledigt (Archiv): W.1, W.2, W.3, W.4, W.5, W.6, W.7, W.8, W.9, W.10, W.11, W.12, W.13, W.14, W.15, W.16, W.17, W.18, W.19, W.20, W.22, W.23, W.25, W.26, W.27, W.28, W.29, W.30, W.31, W.32, W.33, W.34, W.35, W.36, W.37, W.38, W.40, W.41, W.42, W.43 · verworfen: W.39 → [roadmap-archiv.md](docs/roadmap-archiv.md)

- [ ] W.21 PostgreSQL 16 → 19: Dump/Restore als Skript mit Zielversion als Parameter (`scripts/pg-major-upgrade.sh`: Backup, Stopp, neues Volume an `/var/lib/postgresql` – ab 18 liegt PGDATA unter `/<major>/docker`, Restore, Gegenprüfung; altes Volume als Rückweg), CI, DB-Tests, Compose-Beispiel und Doku auf 19, Probelauf mit Kopie der Produktivdaten, Checkpoint vor dem Live-Schritt · M · Opus · nach Release von 19.1 (voraussichtlich 2027-02; PG 16 hat Support bis 2028-11) · Server ohne Git-Checkout (Skript per `scp`), vorher Backup laut README
- [~] W.45 Kleinkram nach U.15: Settings- und Favoriten-Cache je Nutzer, Admin-Tests, Hook mit `npm run typecheck`, verwaiste Kommentare · S · Opus · 2026-11-23 · [Auftrag](docs/tasks/W.45-kleinkram-nach-u15.md)
- [~] W.46 Python-Abhängigkeiten in CI auf Schwachstellen prüfen (`uv audit` bevorzugt, sonst pip-audit) · S · Opus · 2026-11-23 · [Auftrag](docs/tasks/W.46-python-audit-ci.md)
- [ ] W.47 Kleinkram nach U.8: Rollen-Cache vergleicht `sub` normalisiert (`sameUser` statt `===` in `readStoredRole`); reihenfolgeabhängige Tests (`--sequence.shuffle`: 14 in `recipeStore.spec.ts`, 1 in `useWakeLock.spec.ts`); `pending` sieht vor `/me/settings` kurz „Lesen“ (Store-Default); uv 0.13.9 in CI und Dockerfile; Rule `backend-tooling.md` auch für `ci.yml`, Hinweis auf veraltete Audit-Ausnahmen, `uv audit` in der lokalen Verifikation · S · Opus · [Bericht U.8](docs/tasks/U.8.bericht.md), [Bericht W.46](docs/tasks/W.46.bericht.md)

## U — UX-2
Bewertung und Verbesserung der Bedienung in Rezeptansicht, Bearbeitung, Profil und Verwaltung. Grundlage: [Audit](docs/plans/ux-audit.md) (61 Befunde, IDs in Klammern). Reihenfolge: U.13 (Konzept, ohne Code) sofort; U.4, U.10 und U.11 frei (U.4 nicht parallel zu U.16, beide Rezeptansicht); nach U.13 U.5 → U.6; nach W.38 U.15, danach U.8 und U.9 (U.9 nach 11.1, vor 11.2); danach U.14, U.7. Touch-Ziele (X-03) je Ansicht im jeweiligen Punkt. Offene Entscheidungen beim Zuschnitt: Schrittnummern (R-13) und Zeiten als Zahl (R-08, bei U.4), Glossar (X-06, bei U.10).
Erledigt (Archiv): U.1, U.3, U.12, U.13, U.15 → [roadmap-archiv.md](docs/roadmap-archiv.md)

- [ ] U.4 Rezeptinhalt vollständig: Notizen/Verarbeitung/HACCP (R-03), Info-Bereich statt ⓘ (R-04), Zeiten-Anzeige (R-08), unbekanntes Rezept (R-09), Schrittnummern (R-13), ohne Bild (R-14) · S–M · Opus · nach U.3
- [ ] U.5 Editor: Verlassen mit Rückfrage (E-01), Kopfleiste (E-02), Mengen (E-04), Abschnitt löschen (E-06), Begriffe (E-07), Tag-Feld (E-08), E-09–E-11 · M · Opus · nach U.13
- [ ] U.6 Editor mobil: Zielgrößen und Zeilenhöhe (E-03), Zutatzeile (E-05), 16-px-Eingaben (X-07) · M · Opus · nach U.5
- [ ] U.7 KI-Import glätten: Fortschritt (A-03), Seitenreihenfolge (A-04); A-02 nur abgestimmt mit 7.1 · S · Opus
- [~] U.8 Profil nach [Konzept](docs/plans/konzept-profil-verwaltung.md) 3.1: Name, E-Mail (`/me`), Rolle deutsch, Zähler wartender Nutzer · S · Opus · 2026-11-23 · [Auftrag](docs/tasks/U.8-profil.md)
- [ ] U.9 Verwaltung nach [Konzept](docs/plans/konzept-profil-verwaltung.md) 3.2/4, Zuschnitt in 6.3 (V-02–V-07, E4–E6, E9) · S–M · Opus · nach U.15
- [ ] U.10 Design-Tokens und Begriffe: Kontraste (X-01), Bootstrap-Farben (X-02), Glossar (X-06), `theme_color` (X-10), Platzhalter dunkel (H-07) · S–M · Opus · nach W.15
- [~] U.11 Gemeinsame Dialog- und Sheet-Komponente (X-04), Bestätigung statt `confirm()` (X-08) · M · Opus · 2026-11-23 · [Auftrag](docs/tasks/U.11-dialog-und-sheet.md)
- [ ] U.14 Karten, Tags und Semantik: Tag-Bedienung in der Übersicht touch-tauglich (Abgleich PO), Demo-Rezept (H-04), Kartenmenü/FAB (H-05), Karten barrierefrei (H-06), Seitenstruktur (X-09), Teilen-Sheet (R-12), Kopfmenü (R-15) · S–M · Opus · nach U.11
- [ ] U.16 Wake Lock in geteilten Rezepten (`SharedRecipe.vue`, `useWakeLock` aus U.3); Entscheidung beim Zuschnitt: immer an oder eigener Schalter · XS–S · Opus · [Bericht U.3](docs/tasks/U.3.bericht.md)
- [ ] U.17 Dunkelmodus: Bildfläche im Rezeptkopf ohne Bild bleibt hellgrau (sichtbar in `docs/plans/w40-screenshot-harness/iphone-dunkel-rezept-*.png`) · XS · Opus
- [ ] U.18 Löschen mit Rückgängig statt Rückfrage: Rezept sofort ausblenden, Toast „Rezept gelöscht · Rückgängig“ (5 s), DELETE verzögert mit Vormerkung nach `pendingCreates`-Muster (X-08) · M · Opus · nach U.11 · [Bericht U.11](docs/tasks/U.11.bericht.md)

## 5 — Einkaufsliste-Export
Zutaten eines Rezepts als Einkaufsliste per Clipboard und Native Share. Plan: [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md#sprint-5-einkaufsliste-export-1-2-tage--quick-win)

- [ ] 5.1 Einkaufsliste-Export · M · Opus · wartet auf die offizielle pon-API ([developers.pon.app](https://developers.pon.app/de/), Stand 2026-11-15: „Bald verfügbar“, keine Funktionen oder Termin genannt); Zuschnitt erst mit veröffentlichter API

## 6 — Koch-Notizen
Persönliche Notizen am Rezept, auch per Spracheingabe. Plan: [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md#sprint-6-koch-notizen--spracheingabe-4-5-tage)

- [ ] 6.1 Koch-Notizen + Spracheingabe · L · Opus

## 7 — Rezept-Wizard
Geführte Rezepterstellung in vier Schritten. Plan: [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md#sprint-7-rezept-erstellungs-wizard-1-woche)

- [ ] 7.1 Rezept-Erstellungs-Wizard · L · Opus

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
