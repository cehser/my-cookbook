# Auftrag U.10: Design-Tokens, Kontraste und Glossar

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.10 · Basis: `main@6687536` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- **Farben:** Die App nutzt nur noch ihre Design-Tokens, Bootstrap-Blau kommt nicht mehr vor.
- **Kontraste:** Texte und Bedienelemente erreichen mindestens 4,5:1, in hell und dunkel.
- **Glossar:** Alle Texte folgen dem Glossar unten. Es ist am 2026-11-23 vom PO freigegeben und wird in `docs/DEVELOPMENT-GUIDELINES.md` festgehalten.

## Erst lesen
1. `docs/plans/ux-audit.md`: X-01, X-02, X-06, X-10, H-07
2. Befunde aus den Berichten:
   - U.4: Tag-Badge in der Rezeptansicht im Dunkelmodus weiß (`bg-light text-dark`)
   - U.5: Speichern und Fertig in `btn-primary`-Blau
   - U.7: deaktiviertes ◀▶ im KI-Import dunkel kaum unterscheidbar; „AI-Import“ in der Verwaltung
   - U.9: weiße Schrift auf Primärgrün dunkel unter 4,5:1, in der Verwaltung lokal übersteuert
3. Tokens und Theme:
   - `frontend/src/assets/` (Token-CSS, Bootstrap-Overrides)
   - `App.vue`
   - `vite.config.js` (Manifest `theme_color` `#4DBA87`, `background_color`)
   - `index.html` (`apple-mobile-web-app-status-bar-style`)
4. `docs/DEVELOPMENT-GUIDELINES.md`, `.claude/rules/frontend.md`

## Glossar (verbindlich)
| Bereich | Begriff | ersetzt |
|---|---|---|
| Import | **KI-Import**, Verb **Erkennen** | „AI-Import“, „AI-Rezept-Import“ |
| Rollen | **Wartet auf Freigabe / Lesen / Bearbeiten / Verwalten** (`roleLabel`) | englische Rollennamen |
| Teilen | Aktion **Teilen**, Objekt **Link**; in der Verwaltung Abschnitt **Geteilte Links** | „Share-Link“, „Token“, „Freigaben“ für Links |
| Freigabe | nur für das Freischalten wartender Nutzer („Wartet auf Freigabe“, „Freischalten als …“) | — |
| Menge | Editor **Ergibt**; Ansicht Zahl + Einheit des Rezepts; fehlt die Einheit: **Portionen** | „Units“ |
| Editor | **Speichern, Schließen, Entwurf, Verwerfen, Abschnitt, Weitere Angaben** | — |
| Zeiten | **Std.**, **Min.** | „h“, „Minuten“ in Anzeigen |
| Rückfragen | Verb auf dem Knopf (**Löschen/Behalten**, **Abmelden/Angemeldet bleiben**) | „OK/Abbrechen“ |

Der Anker `#freigaben` in der Verwaltung wird zu `#links`. Profilzeile, Untertitel („Nutzer, KI, Links, Wartung“) und Zähler-Sprung nachziehen.

## Auftrag
1. **Glossar anwenden:** alle Texte in `frontend/src` gegen die Tabelle prüfen und angleichen, auch `aria-label`, Toasts und Fehlermeldungen. Texte aus dem Backend (`detail`), die im Frontend erscheinen, ebenfalls. Die Fundstellen im Bericht auflisten.
2. **X-02 Tokens statt Bootstrap-Farben:**
   - `btn-primary`, `variant="primary"`, Links, Tabs und Fokusringe laufen über das Olivgrün der Tokens. Am besten zentral über Bootstrap-Variablen bzw. CSS-Custom-Properties, nicht je Komponente.
   - Tag-Badges in hell und dunkel aus Tokens.
3. **X-01 Kontraste:**
   - Alle Token-Paare (Text/Fläche, Primär/Schrift, Hinweis/Fläche, deaktiviert) für hell und dunkel nachrechnen und anpassen, bis Text ≥ 4,5:1 und Bedienelemente ≥ 3:1.
   - Die Tabelle mit den Werten kommt in den Bericht.
   - Die lokale Übersteuerung aus U.9 entfällt, wenn sie zentral gelöst ist.
4. **X-10:**
   - `theme_color` und `background_color` des Manifests auf die Chrome-Farbe (#3b3531 laut Audit, gegen die Tokens prüfen)
   - `apple-mobile-web-app-status-bar-style` prüfen
5. **H-07:** Bildplatzhalter auf Karten im Dunkelmodus gedämpft (`--color-surface-raised`, gedämpftes Symbol).
6. **Glossar dokumentieren:** Die Tabelle oben als Abschnitt in `docs/DEVELOPMENT-GUIDELINES.md`; die Rule `frontend.md` verweist darauf.
7. **Tests:**
   - Specs, die Texte prüfen, nachziehen.
   - Ein kleiner Test, der in `src` nach verbotenen Begriffen sucht („AI-Import“, „Share-Link“, „Units“, „Freigaben“ als Linkbegriff), damit sie nicht zurückkommen.
8. **Screenshots** per `npm run shots`, hell und dunkel, für vorher und nachher:
   - Home
   - Rezeptansicht mit Tags
   - Editor-Kopf
   - KI-Import
   - Verwaltung „Geteilte Links“

## Ablage
- Token- und Override-CSS zentral, keine Farbwerte in Komponenten
- Glossar in `docs/DEVELOPMENT-GUIDELINES.md`

## Nicht in diesem Auftrag
- neues Farbkonzept oder Logo
- Layoutänderungen über Farben und Texte hinaus
- Backend-Texte, die nicht im Frontend erscheinen

## Entscheidungen, die ich treffe
- keine (Glossar und „Geteilte Links“ freigegeben 2026-11-23)

## Fallstricke
- **Start erst, wenn 11.2 und 10.1 gemergt sind.** Beide ändern Verwaltung bzw. Rezeptansicht; U.10 fasst Texte und Farben quer durch die App an. Vor dem Bericht `main` hereinholen.
- **Dunkelmodus:** jede Farbänderung in beiden Themes prüfen; `data-bs-theme` steuert Bootstrap.
- **PDF (10.1):** eigene Farben im PDF nicht mit den App-Tokens verwechseln; Begriffe im PDF ebenfalls nach Glossar.
- **Anker-Umbenennung** `#freigaben` → `#links`: ProfileView, Zähler (U.8) und Tests.
- **Testreihenfolge:** zufällig, dauerhaft an (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Glossar in Code und Guidelines; Test gegen verbotene Begriffe
- kein Bootstrap-Blau mehr; Kontrasttabelle mit Werten ≥ 4,5:1 bzw. ≥ 3:1, hell und dunkel
- `theme_color` angepasst; Platzhalter dunkel gedämpft
- Screenshots vorher und nachher
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
