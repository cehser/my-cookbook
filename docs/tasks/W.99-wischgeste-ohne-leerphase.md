# Auftrag W.99: Zurückwischen ohne Leerphase

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkt W.99 · Basis: `main@7928458` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Nach der iOS-Wischgeste zurück (Rezept → Startseite) steht die Startseite im selben Frame, in dem Safari das Standbild der Geste entfernt. Es gibt keinen Moment, in dem nur der Hintergrund zu sehen ist.

## Befund (PO am iPhone, Stand `a0afde9`)
- Zurück per Pfeil: kein Flackern. Zurück per Wischgeste: kurz nur der Hintergrund.
- Code: Nach `popstate` wechselt der Router nicht sofort. `requireAuth` (`auth/guards.ts`) ruft `onNavigation` (`auth/session.ts` ~364), und das wartet bei jeder Navigation auf `hasCachedRecipes()`, eine IndexedDB-Lesung, also einen Makrotask. Bis dahin steht die Rezeptseite im DOM.
- Annahme (Master, nicht belegt): Safari entfernt das Standbild nach der Geste, bevor der Router fertig ist. Sichtbar ist dann die Rezeptseite an der Scrollposition der Startseite (`scrollRestoration` „manual“ auf `/`, W.88), also eine leere Fläche. Beim Pfeil bleibt die alte Seite bis zum Wechsel stehen, deshalb fällt es dort nicht auf.

## Erst lesen
- Bericht `docs/tasks/W.91.bericht.md` (verbleibende Workarounds, `scrollRestoration`, `requireAuth`)
- Rule `.claude/rules/frontend.md`: Seitenwechsel ohne Überblendung (W.91), Rückweg zur Startseite (W.88), Sitzung bzw. Login (`onNavigation`, `ensureAuth`, `loginOrDefer`)
- Code: `auth/session.ts` (`onNavigation`, `hasCachedRecipes`, `ensureAuth`), `auth/guards.ts`, `router/index.ts` (globale Guards, `scrollRestoration`), `views/HomeView.vue` (Leave-Guard, `enter`)

## Auftrag
1. **Navigation ohne Makrotask, wenn nichts zu klären ist:** Steht in dieser Sitzung schon fest, dass Rezepte im Cache bzw. im Store liegen, entscheidet `onNavigation` ohne IndexedDB-Lesung. Zum Beispiel: Merker nach dem ersten positiven `hasCachedRecipes()` bzw. sobald der Store Rezepte hält, zurückgesetzt bei Logout bzw. `clearUserData`.
   - Die Prüfung der Sitzung (`ensureAuth`) läuft wie bisher im Hintergrund weiter und kann zum Login führen.
   - Verhalten beim Start, ohne Cache, ohne Sitzung, offline und nach dem Logout unverändert.
   - Prüfen, ob weitere Guards bzw. `beforeEach` auf dem Weg zur Startseite auf einen Makrotask warten (`requireRole`, Chunk-Laden). Fundstellen nennen.
2. **Beleg im Harness:** Nach `history.back()` (Szenario `rueckweg-verlauf`) ist die Startseite im ersten Frame nach `popstate` gerendert. Messen, wie viele Frames bzw. ms vorher und nachher zwischen `popstate` und dem Einhängen der Startseite liegen.
3. **Specs:** `onNavigation` mit gesetztem Merker ohne `hasCachedRecipes`-Aufruf und ohne Warten (synchron aufgelöstes Ergebnis bzw. kein Makrotask). Merker nach Logout zurückgesetzt. Bestehende Fälle aus `guards.spec.ts` und `session.spec.ts` bleiben unverändert grün. Gegenprobe.
4. **Doku:** Rule `frontend.md` (Navigation ohne Warten, Wischgeste), Hinweis im Bericht für den Gerätetest.

## Nicht in diesem Auftrag
- SW-Update-Prüfung (W.98 vom PO verworfen, 30 min bleiben)
- Überblendung oder View Transitions

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **Logout und Nutzerwechsel:** Ein stehengebliebener Merker darf nach dem Logout bzw. bei anderem `sub` nicht dazu führen, dass ohne Cache und ohne Sitzung keine Login-Weiterleitung kommt.
- **Erster Wechsel nach dem Start** bleibt asynchron. Das ist in Ordnung, die Geste setzt einen vorherigen Wechsel voraus.
- **Abnahme nur am Gerät:** Die Wischgeste lässt sich im Harness nicht nachstellen (kein WebKit, keine Geste). Der Harness belegt nur die Zeit von `popstate` bis zum Rendern.
- **Testreihenfolge** ist zufällig (W.48). Modulzustand in `session.ts` per `onTestReset` zurücksetzen (W.93).

## Checkpoints
- keine

## Abnahme
- Navigation ohne IndexedDB-Lesung, sobald der Cache bekannt ist; Verhalten sonst unverändert (Specs mit Gegenprobe)
- Messung `popstate` → Startseite vorher/nachher
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
- PO prüft die Wischgeste am iPhone nach dem Deploy
