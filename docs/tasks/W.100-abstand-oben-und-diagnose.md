# Auftrag W.100: Abstand unter der Statusleiste, Diagnose am Gerät

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkte W.100, W.101 · Basis: `main@c1dceb7` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- **W.100:** Die erste Überschrift auf Startseite („Zuletzt geöffnet“) und Favoriten liegt nicht mehr in der abgeschatteten Zone unter der Statusleiste.
- **W.101:** Ein Admin kann am Gerät eine Diagnose einschalten. Sie zeichnet den Rückweg per Wischgeste Frame für Frame auf und zeigt das Ergebnis zum Kopieren an. Damit sollen der braune Balken nach der Wischgeste und die Randzone oben belegt werden, bevor gezielt behoben wird.

## Befund (PO am iPhone, iOS 27.2.1, PWA, Stand nach W.99)
- **Abschattung:** „Zuletzt geöffnet“ auf der Startseite und die Überschrift der Favoriten wirken direkt unter der Statusleiste verwischt bzw. abgeschattet, auch ganz oben ohne Scrollen. Im Code liegt dort nichts darüber: kein Verlauf, kein eigenes Element, die Startseite hat keine Kopfleiste. `body` hat `padding-top: env(safe-area-inset-top)` (`App.vue`), `index.html` hat `viewport-fit=cover` und `apple-mobile-web-app-status-bar-style` = `black`.
  - Annahme (Master, nicht belegt): ein Randeffekt des Systems (Scroll-Edge-Effekt seit iOS 26), der etwas über die Safe Area hinaus in den Inhalt reicht.
- **Brauner Balken:** Nach der Wischgeste Rezept → Startseite blitzt oben kurz ein brauner Balken auf. Mit dem Pfeil passiert das nicht. Die Leerphase ist seit W.99 weg.
  - Annahme: Für einen Frame steht noch die oben haftende `.view-header` der Rezeptseite (`--color-chrome`).

## Erst lesen
- Berichte `docs/tasks/W.99.bericht.md` (Messung `popstate`, Feld `nav`) und `docs/tasks/W.91.bericht.md`
- Rule `.claude/rules/frontend.md`: Seitenwechsel ohne Überblendung, Scroll-Wiederherstellung (W.99), Overlays und Sheets, Profil
- `docs/DEVELOPMENT-GUIDELINES.md` 6.x (Abstände, Tokens), Glossar 6.6
- Code: `App.vue` (body-Padding, `.view-header`), `views/HomeView.vue`, `views/FavoritesView.vue` (`section-label`), `views/ProfileView.vue` (`isAdmin`, Abschnitte), `router/index.ts`

## Auftrag
### W.100 Abstand oben
1. Zusätzlicher Abstand zwischen Safe Area und erstem Inhalt auf Seiten ohne Kopfleiste (Startseite, Favoriten, Suche und Profil prüfen), etwa `--space-3` bis `--space-4`. Lösung zentral, z. B. an der `app-shell` bzw. den Seiten mit Bottom Nav, nicht je Überschrift. Seiten mit `.view-header` (Rezept, Editor, Verwaltung) bleiben unverändert.
2. Shots Startseite und Favoriten (iPhone, hell und dunkel). Ob die Abschattung damit verschwindet, prüft der PO am Gerät; die Diagnose (unten) zeigt dazu die Werte.

### W.101 Diagnose
3. **Diagnosemodus im Profil**, nur für Admins, Abschnitt „Diagnose“: Schalter „Diagnosemodus“ ein/aus, gespeichert in localStorage (pro Gerät). Ohne Schalter läuft kein Code der Diagnose mit (keine Listener, keine Kosten).
4. **Aufzeichnung**, solange eingeschaltet, je Navigation zurück (`popstate`) bzw. Seitenwechsel:
   - Zeitpunkte: `popstate`, Router-Wechsel (`afterEach`), Einhängen der neuen Ansicht, die ersten ~10 Frames per `requestAnimationFrame`, `pageshow`/`visibilitychange`
   - je Frame: `scrollY`, welche Ansicht im DOM steht, ob `.view-header` im DOM bzw. sichtbar ist und wo (`getBoundingClientRect`), `history.scrollRestoration`
   - einmalig: `env(safe-area-inset-top/bottom)` als gemessene px (Messelement), `innerHeight`, `visualViewport`, `devicePixelRatio`, `navigator.userAgent`, `display-mode` (standalone), Position der ersten `section-label` der Seite
   - die letzten ~5 Navigationen im Speicher (Ringpuffer), nichts an den Server
5. **Anzeige:** Im Profil unter dem Schalter „Letzte Aufzeichnungen“ als kompakter Text bzw. JSON mit Knopf „Kopieren“ (Zwischenablage, Muster aus `ShareManager`) und „Leeren“. Texte nach Glossar.
6. **Ablage:** eigenes Modul, z. B. `js/diagnostics.ts`, Einbindung an einer Stelle (Router bzw. `App.vue`), dynamisch nur wenn eingeschaltet. Modulzustand mit `onTestReset` (W.93).
7. **Specs:** Schalter nur für Admins; aus → keine Listener; an → Aufzeichnung einer simulierten Rück-Navigation mit Frames; Ringpuffer begrenzt; Kopieren.

### Gemeinsam
8. **Doku:** Rule `frontend.md` (Abstand oben, Diagnose: Zweck, Einschalten, Inhalt), Hinweis im Bericht, wie der PO die Diagnose nutzt (Schalter an, Startseite scrollen, Rezept öffnen, zurückwischen, Profil → Kopieren).

## Nicht in diesem Auftrag
- Behebung des braunen Balkens (folgt nach der Diagnose)
- Versand der Diagnose an den Server oder ein Logging-Dienst

## Entscheidungen, die ich treffe
- keine. PO: Diagnosemodus als Schalter im Profil statt URL-Parameter (2026-11-27).

## Fallstricke
- **Keine Personendaten** in der Aufzeichnung (keine Rezeptinhalte, keine Tokens, kein `sub`). Routen-Namen und IDs genügen.
- **rAF-Schleife** nur kurz nach einer Navigation, nicht dauerhaft.
- **Leistung:** `getBoundingClientRect` erzwingt Layout; nur bei eingeschalteter Diagnose.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- Abstand oben zentral, Shots
- Diagnosemodus (Admin), Aufzeichnung, Anzeige mit Kopieren; ohne Schalter kein Mehraufwand; Specs
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
- PO: Deploy, Diagnose aufzeichnen, Ergebnis an den Master
