# Roadmap my-cookbook

Stand: 2026-11-23 · Legende: `[ ]` offen · `[~]` in Arbeit · `[x]` erledigt · `~~…~~` verworfen
Aufwand: XS ≲ 30 min · S ≲ 1 h · M ≈ 2–4 h · L ≈ 1 Tag+

Erledigt (Archiv): Sprints 0–3, UX-1 bis UX-7, Sprint 9 (Design-System) → [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md)

## W — Wartung 🔜
Projektstandard, Altlasten, Qualitätssicherung und Zuverlässigkeit. Reihenfolge der offenen Punkte: W.50–W.53 frei; W.21 nach Release von PostgreSQL 19.1 (vor dem Umzug Gesamtexport ziehen).
Erledigt (Archiv): W.1, W.2, W.3, W.4, W.5, W.6, W.7, W.8, W.9, W.10, W.11, W.12, W.13, W.14, W.15, W.16, W.17, W.18, W.19, W.20, W.22, W.23, W.25, W.26, W.27, W.28, W.29, W.30, W.31, W.32, W.33, W.34, W.35, W.36, W.37, W.38, W.40, W.41, W.42, W.43, W.45, W.46, W.47, W.48, W.49 · verworfen: W.39 → [roadmap-archiv.md](docs/roadmap-archiv.md)

- [ ] W.21 PostgreSQL 16 → 19: Dump/Restore als Skript mit Zielversion als Parameter (`scripts/pg-major-upgrade.sh`: Backup, Stopp, neues Volume an `/var/lib/postgresql` – ab 18 liegt PGDATA unter `/<major>/docker`, Restore, Gegenprüfung; altes Volume als Rückweg), CI, DB-Tests, Compose-Beispiel und Doku auf 19, Probelauf mit Kopie der Produktivdaten, Checkpoint vor dem Live-Schritt · M · Opus · nach Release von 19.1 (voraussichtlich 2027-02; PG 16 hat Support bis 2028-11) · Server ohne Git-Checkout (Skript per `scp`), vorher Backup laut README
- [~] W.50 Letzter Admin kann sich nicht aussperren (409, mit Sperre) · S (mit W.52, W.53) · Opus · 2026-11-24 · [Auftrag](docs/tasks/W.50-admin-schutz-und-aufraeumen.md)
- [ ] W.51 `name: my-cookbook` in `docker-compose.yml.example`, damit Volumes nicht am Ordnernamen hängen (Umzug am Server 2026-11-23) · XS · Sonnet
- [~] W.52 Ungenutztes `setRecipePicture`/`recipe_pictures` entfernen · XS · Opus · 2026-11-24 · [Auftrag](docs/tasks/W.50-admin-schutz-und-aufraeumen.md)
- [~] W.53 Verwaiste Entwurfsfotos und Upload-Vormerkungen beim Start aufräumen · S · Opus · 2026-11-24 · [Auftrag](docs/tasks/W.50-admin-schutz-und-aufraeumen.md)

## U — UX-2
Bewertung und Verbesserung der Bedienung in Rezeptansicht, Bearbeitung, Profil und Verwaltung. Grundlage: [Audit](docs/plans/ux-audit.md) (61 Befunde, IDs in Klammern), Editor nach [Konzept](docs/plans/konzept-editor.md) (D1–D15 entschieden 2026-11-23). Reihenfolge: U.22–U.24 frei. Touch-Ziele (X-03) je Ansicht im jeweiligen Punkt.
Erledigt (Archiv): U.1, U.3, U.4, U.5, U.6, U.7, U.8, U.9, U.10, U.11, U.12, U.13, U.14, U.15, U.16, U.17, U.18, U.19, U.20, U.21 → [roadmap-archiv.md](docs/roadmap-archiv.md)

- [~] U.22 „Bild übernehmen“ für Bearbeiter (Hinweis „Bild nur verlinkt“, Endpunkt je Rezept mit SSRF-Schutz, Ursache des Download-Fehlers; E6) · S · Opus · 2026-11-24 · [Auftrag](docs/tasks/U.22-bild-uebernehmen.md)
- [~] U.23 PDF-Export auch in geteilten Rezepten · XS–S (mit U.24) · Opus · 2026-11-24 · [Auftrag](docs/tasks/U.23-pdf-geteilt-und-raender.md)
- [~] U.24 Ränder der Eingabefelder ≥ 3:1 · XS–S · Opus · 2026-11-24 · [Auftrag](docs/tasks/U.23-pdf-geteilt-und-raender.md)


## 5 — Einkaufsliste-Export
Zutaten eines Rezepts als Einkaufsliste per Clipboard und Native Share. Plan: [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md#sprint-5-einkaufsliste-export-1-2-tage--quick-win)

- [ ] 5.1 Einkaufsliste-Export · M · Opus · wartet auf die offizielle pon-API ([developers.pon.app](https://developers.pon.app/de/), Stand 2026-11-15: „Bald verfügbar“, keine Funktionen oder Termin genannt); Zuschnitt erst mit veröffentlichter API

## 6 — Koch-Notizen
Persönliche Notizen am Rezept, auch per Spracheingabe. Plan: [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md#sprint-6-koch-notizen--spracheingabe-4-5-tage)

- [ ] 6.1 Koch-Notizen + Spracheingabe · L · Opus

## 7 — Rezept anlegen
Ein Anlegeweg, angelegt wird erst beim Speichern; der Wizard aus [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md#sprint-7-rezept-erstellungs-wizard-1-woche) entfällt (D13). Plan: [Konzept Editor](docs/plans/konzept-editor.md) 6.1, 8.2

Erledigt (Archiv): 7.1 → [roadmap-archiv.md](docs/roadmap-archiv.md)

## 10 — PDF-Export
Einzelne Rezepte als PDF mit festem Layout aus der App teilen. Ansatz (2026-11-23): PDF im Browser mit pdfmake (nachgeladen, offline), kein Druck-CSS, keine Erzeugung auf dem Server.

Erledigt (Archiv): 10.1 → [roadmap-archiv.md](docs/roadmap-archiv.md)

## 11 — Export/Import
Admins exportieren den Rezeptbestand samt Bildern als ZIP und spielen ihn wieder ein. Plan: [export-import.md](docs/plans/export-import.md)
Erledigt (Archiv): 11.1, 11.2 → [roadmap-archiv.md](docs/roadmap-archiv.md)


## 12 — Offline-Bearbeitung
Rezepte auch ohne Netz anlegen und bearbeiten, Synchronisation beim Wiederverbinden. Zuletzt, nach allen anderen Abschnitten; setzt W.11 voraus.

- [ ] 12.1 Konzept: Änderungs-Warteschlange, Konflikte (bisher nur `updated_at`), IDs vom Client (Backend vergibt heute die ID), Bilder offline, Token-Ablauf offline; Ergebnis als Plan mit Umsetzungspunkten · M · Opus

## Später
- [ ] S.1 Rezept-Tracking serverseitig: „Zuletzt geöffnet“ je User, „Beliebt“ über alle → [IDEAS.md](docs/IDEAS.md#1-rezept-tracking-beliebt--zuletzt-geöffnet)
- [ ] S.2 Home zum Dashboard ausbauen („Beliebt“, „Zuletzt hinzugefügt“) → [IDEAS.md](docs/IDEAS.md#2-dashboard-statt-galerie)
- [ ] S.3 `root_path` über nginx ablösen (`proxy_pass` ohne `/api`, `uvicorn --root-path /api`, Warnungsfilter in `main.py` entfernen), erst wenn FastAPI den Parameter entfernt · S · Sonnet · [Bericht W.20](docs/tasks/W.20.bericht.md)
