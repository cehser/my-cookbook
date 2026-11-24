# Roadmap my-cookbook

Stand: 2026-11-23 · Legende: `[ ]` offen · `[~]` in Arbeit · `[x]` erledigt · `~~…~~` verworfen
Aufwand: XS ≲ 30 min · S ≲ 1 h · M ≈ 2–4 h · L ≈ 1 Tag+

Erledigt (Archiv): Sprints 0–3, UX-1 bis UX-7, Sprint 9 (Design-System) → [ui-roadmap-2025-26.md](docs/plans/ui-roadmap-2025-26.md)

## W — Wartung 🔜
Projektstandard, Altlasten, Qualitätssicherung und Zuverlässigkeit. Reihenfolge der offenen Punkte: W.67 + W.68 + W.69 + W.70 in Arbeit; W.56 + W.59, W.58; W.21 nach Release von PostgreSQL 19.1 (vor dem Umzug Gesamtexport ziehen).
Erledigt (Archiv): W.1, W.2, W.3, W.4, W.5, W.6, W.7, W.8, W.9, W.10, W.11, W.12, W.13, W.14, W.15, W.16, W.17, W.18, W.19, W.20, W.22, W.23, W.25, W.26, W.27, W.28, W.29, W.30, W.31, W.32, W.33, W.34, W.35, W.36, W.37, W.38, W.40, W.41, W.42, W.43, W.45, W.46, W.47, W.48, W.49, W.50, W.52, W.53 · verworfen: W.39, W.51 → [roadmap-archiv.md](docs/roadmap-archiv.md)

- [ ] W.21 PostgreSQL 16 → 19: Dump/Restore als Skript mit Zielversion als Parameter (`scripts/pg-major-upgrade.sh`: Backup, Stopp, neues Volume an `/var/lib/postgresql` – ab 18 liegt PGDATA unter `/<major>/docker`, Restore, Gegenprüfung; altes Volume als Rückweg), CI, DB-Tests, Compose-Beispiel und Doku auf 19, Probelauf mit Kopie der Produktivdaten, Checkpoint vor dem Live-Schritt · M · Opus · nach Release von 19.1 (voraussichtlich 2027-02; PG 16 hat Support bis 2028-11) · Server ohne Git-Checkout (Skript per `scp`), vorher Backup laut README
- [ ] W.56 `RecipeData.drop_derived_fields` verwirft auch `first_image_id`, `lastUpdated`, `created_by` aus `data` (ändert, was alte PWA-Stände speichern; Bestand prüfen) · XS · Opus · Bericht 12.2
- [ ] W.58 Sammelmigration `migrate-images` mit Commit je Rezept (ein Fehler bricht nicht den ganzen Lauf ab, Fortschritt bleibt) · S · Opus · Bericht U.25
- [ ] W.59 Foto-Upload nimmt die Rezeptsperre (Wettlauf Upload gegen Übernahme verlinkter Bilder) · XS–S · Opus · Bericht U.25
- [~] W.67 Infozeile: Trennpunkt „ · “ nie am Zeilenanfang (am vorherigen Eintrag festhalten, z. B. geschütztes Leerzeichen bzw. `white-space: nowrap` je Eintrag samt Punkt); Shot `rezept-alle-zeiten` bei 375 px · S (mit W.68, W.69) · Opus · Bericht W.63 · 2026-11-24 · [Auftrag](docs/tasks/W.67-feinschliff-anzeige.md)
- [~] W.68 Toasts auf dem iPhone über Bottom Nav und FAB statt darauf (alle Toasts) · XS · Opus · Bericht W.66 · 2026-11-24 · [Auftrag](docs/tasks/W.67-feinschliff-anzeige.md)
- [~] W.69 Hinweis „Bild von der KI gefunden“ auch bei Text- und HTML-Import, Link nur wenn wörtlich in der Eingabe · XS · Opus · Bericht W.65 · 2026-11-24 · [Auftrag](docs/tasks/W.67-feinschliff-anzeige.md)
- [~] W.70 Bild-URL im neuen Tab zeigt leere Seite: Service Worker beantwortet Navigationen auf `/api/…` mit `index.html` → `navigateFallbackDenylist: [/^\/api\//]` · XS · Opus · per Nachricht an W.67 (PO 2026-11-24) · 2026-11-24 · [Auftrag](docs/tasks/W.67-feinschliff-anzeige.md)

## U — UX-2
Bewertung und Verbesserung der Bedienung in Rezeptansicht, Bearbeitung, Profil und Verwaltung. Grundlage: [Audit](docs/plans/ux-audit.md) (61 Befunde, IDs in Klammern), Editor nach [Konzept](docs/plans/konzept-editor.md) (D1–D15 entschieden 2026-11-23). Reihenfolge: keine offenen Punkte. Touch-Ziele (X-03) je Ansicht im jeweiligen Punkt.
Erledigt (Archiv): U.1, U.3, U.4, U.5, U.6, U.7, U.8, U.9, U.10, U.11, U.12, U.13, U.14, U.15, U.16, U.17, U.18, U.19, U.20, U.21, U.22, U.23, U.24, U.25, U.26 → [roadmap-archiv.md](docs/roadmap-archiv.md)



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
Rezepte auch ohne Netz anlegen und bearbeiten, Synchronisation beim Wiederverbinden. Plan: [konzept-offline-bearbeitung.md](docs/plans/konzept-offline-bearbeitung.md) (O1–O18 entschieden 2026-11-24, wie empfohlen). Reihenfolge: 12.2 → 12.3 → 12.4 → 12.5 → 12.6 → 12.7/12.8/12.9 → 12.10; jeder Punkt einzeln deploybar.

Erledigt (Archiv): 12.1, 12.2, 12.3 → [roadmap-archiv.md](docs/roadmap-archiv.md)

- [ ] 12.4 Basis im Editor, bedingtes Speichern online, Minimal-Konflikt-Sheet, Entwurf mit Basis (`draftBase`), `lastUpdated`-Fix · M · Opus · nach 12.3
- [ ] 12.5 Vormerkung und Übertragung von Änderungen (`pendingUpdates`, `navigator.locks`, `sentChangeIds`, Fehlerfälle), noch inaktiv · M · Opus · nach 12.4
- [ ] 12.6 Offline speichern aktivieren: Überlagerung, Kennzeichen, Uploads nach PUT, Texte und Glossar · M · Opus · nach 12.5
- [ ] 12.7 Abgleich je Block (`recipeMerge`), Voll-Sheet, Kopie behalten · L · Opus · nach 12.6
- [ ] 12.8 Fotos und Speicher: vorgemerktes Foto anzeigen, `storage.persist`/`estimate` · S · Sonnet · nach 12.6
- [ ] 12.9 Abmelde-Rückfrage mit offenen Vormerkungen, Tags an der Karte offline · S · Opus · nach 12.6
- [ ] 12.10 Gerätetest iPhone (Offline-Bearbeitung, Konflikt, verlorene Antwort, Login nach Ablauf, `persist`) · S · nach Deploy 12.6–12.9

## 13 — Nährwerte
Nährwerte je Portion aus den Zutaten ermitteln, in Ansicht und PDF, mit dem Portionsrechner skaliert. Idee: [IDEAS.md](docs/IDEAS.md#6-nährwerte-aus-den-zutaten). Weg: KI-Schätzung statt Nährwert-Datenbank (PO 2026-11-24).

Erledigt (Archiv): 13.1 → [roadmap-archiv.md](docs/roadmap-archiv.md)

- [~] 13.2 Nährwerte schätzen per KI (Ergebnis samt Annahmen je Zutat gespeichert, neu nur bei geänderten Zutaten, gekennzeichnet als Schätzung, gerundet, je Portion mit Portionsrechner, Ansicht und PDF); Datenbank-Zuordnung nur, falls 13.1 zu große Streuung zeigt · M · Opus · Knopf im ⋮-Menü, Zeile unter der Infozeile aufklappbar (PO 2026-11-24) · nach W.67 · Versuch 13.1: Streuung je Portion 0–8 %, Werte plausibel; Zutatenliste der KI in 4 von 5 Rezepten doppelt so hoch wie ihr Portionswert (Ursache offen) → Summe nicht ungeprüft übernehmen · 2026-11-24 · [Auftrag](docs/tasks/13.2-naehrwerte-schaetzen.md)

## Später
- [ ] S.1 Rezept-Tracking serverseitig: „Zuletzt geöffnet“ je User, „Beliebt“ über alle → [IDEAS.md](docs/IDEAS.md#1-rezept-tracking-beliebt--zuletzt-geöffnet)
- [ ] S.2 Home zum Dashboard ausbauen („Beliebt“, „Zuletzt hinzugefügt“) → [IDEAS.md](docs/IDEAS.md#2-dashboard-statt-galerie)
- [ ] S.3 `root_path` über nginx ablösen (`proxy_pass` ohne `/api`, `uvicorn --root-path /api`, Warnungsfilter in `main.py` entfernen), erst wenn FastAPI den Parameter entfernt · S · Sonnet · [Bericht W.20](docs/tasks/W.20.bericht.md)
