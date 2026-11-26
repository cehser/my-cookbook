# Auftrag W.71: FAB, Toast-Lage und Bilder beim Zurück (iPhone)

> Erstellt 2026-11-26 vom Master · Roadmap: `ROADMAP.md` Punkte W.71, W.79, W.80, W.81 · Basis: `main` nach Merge von 12.6 · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Drei Befunde vom PO am iPhone (installierte PWA, Live nach Deploy 2026-11-26):
- **W.71:** Das FAB liegt teilweise hinter der Bottom-Bar.
- **W.79:** Beim Zurück aus einem Rezept in die Übersicht sind die Bilder der Karten manchmal kurz weg.
- **W.80:** Toasts schweben über dem FAB, mitten im Bild. Das wirkt unnatürlich.

- **W.81 (Nachtrag PO 2026-11-26):** Beim Zurück aus einem Rezept scrollt die Übersicht sichtbar animiert an die alte Stelle. Unnötig und störend.

## Ursachen (Master, aus dem Code, am Gerät nicht geprüft)
- **W.71:** `views/HomeView.vue` Z. ~379 setzt das FAB auf `bottom: calc(var(--bottom-nav-height) + var(--space-4))`. Die Bottom-Bar ist auf dem iPhone um `env(safe-area-inset-bottom)` (ca. 34 px) höher; das FAB rechnet das nicht mit.
- **W.79:** `App.vue` hat kein `KeepAlive` um die `router-view`. Die Startseite wird beim Verlassen abgebaut und beim Zurück neu aufgebaut, jede Karte erzeugt ihr `<img>` neu (`RecipeCard.vue` Z. ~176). Auch aus dem SW-Cache lädt und dekodiert das Bild asynchron, iOS zeigt bis dahin nichts.
- **W.80:** Seit W.68 hebt `useToastClearance("fab", …)` auf Home den Toast-Container über Bottom-Bar **und** FAB (`App.vue` Z. ~391–400, Klassen `toasts-clear-nav`/`-fab` an `body`).

- **W.81:** Bootstrap setzt in `_reboot.scss` `:root { scroll-behavior: smooth }` (bei `prefers-reduced-motion: no-preference`, Schalter `$enable-smooth-scroll`). `views/HomeView.vue` Z. ~128 stellt die Position per `window.scrollTo(0, scrollPos)` nach dem Mount wieder her, und das läuft dadurch animiert. `views/Recipe.vue` Z. ~106 (`scrollTo(0, 0)`) ebenso.

## Entscheidungen (PO 2026-11-26)
- **W.79:** Variante A. Die Startseite bleibt beim Wechsel erhalten (`KeepAlive` nur für Home), dazu ein Platzhalter im Bildbereich als Rückfall beim ersten Laden.
- **W.80:** Variante A. Der Toast liegt direkt über der Bottom-Bar (samt Safe-Area). Das FAB weicht nach oben aus, solange ein Toast sichtbar ist (animiert), und kehrt danach zurück. Das ersetzt die Regel „Toast über dem FAB“ aus W.68.
- **W.80, Nachtrag PO 2026-11-26:** Unter 768 px sitzen Toasts **horizontal mittig** (statt unten rechts), mit seitlichem Rand (`--space-3`), Breite höchstens die Bildschirmbreite abzüglich Rand. Ab 768 px bleibt es unten rechts.
- **W.80, Nachtrag 2 PO 2026-11-26:** In der Rezeptansicht ragt der Toast unten rechts in die Bildschirmrundung des iPhones. Toasts halten **auf jeder Seite** die Safe-Area ein (`env(safe-area-inset-bottom|left|right)`), auch ohne Bottom-Bar. In der Rezeptansicht liegen sie über der festen Zutatenleiste unten, wie über der Bottom-Bar auf Home.

## Erst lesen
- `App.vue` (Router-Ansicht samt Übergang `out-in`, Toast-Regeln, `--bottom-nav-height`, `--z-*`)
- `components/layout/BottomNav.vue` (Safe-Area)
- `views/HomeView.vue` (FAB, `useToastClearance`, Entwürfe über `useDraftIndex`, `notifyDraftsChanged`, `onBeforeUnmount` mit `dialogOpen`, W.66)
- `composables/useToastClearance.ts`, `composables/useToast.ts`
- `components/recipe/ui/RecipeCard.vue`
- Rule `.claude/rules/frontend.md`: Rezeptkarten, Toast-Lage (W.68), KI-Import als Entwurf (W.66), Zoom, „Overlays“
- Rule `.claude/rules/screenshots.md`

## Auftrag
1. **FAB (W.71):**
   - Abstand nach unten = Höhe der Bottom-Bar + Safe-Area + `--space-4`.
   - Dieselbe Rechnung für `.with-fab` (`padding-bottom` der Liste), damit das letzte ⋮ frei bleibt.
   - Am besten über eine gemeinsame Variable (z. B. `--bottom-nav-total`), die auch die Toast-Lage nutzt.
2. **Toast-Lage (W.80):**
   - Toasts liegen bei sichtbarer Bottom-Bar direkt darüber, mit Safe-Area. Die Klasse `toasts-clear-fab` entfällt.
   - Das FAB weicht aus, solange mindestens ein Toast sichtbar ist: nach oben um die Höhe des Toast-Stapels, animiert, bei `prefers-reduced-motion` ohne Animation.
   - Den Stapel ermitteln, ohne bootstrap-vue-next zu patchen, z. B. `ResizeObserver` auf den Toast-Container oder Zähler im `useToast`-Wrapper, und als CSS-Variable an `body` setzen.
   - Ein offenes FAB-Menü bleibt bedienbar.
   - **Safe-Area überall** (Nachtrag 2): Der Toast-Container hält unten, links und rechts die Safe-Area ein, auf jeder Seite. In der Rezeptansicht liegt er über der festen Zutatenleiste (gleiches Muster wie die Bottom-Bar: Variable bzw. Klasse, solange die Leiste sichtbar ist). Shot Rezeptansicht mit Toast (z. B. „Bildschirm bleibt an“ o. Ä.).
   - **Unter 768 px mittig** (Nachtrag PO): Toast-Container horizontal zentriert, seitlicher Rand, ohne `!important`-Kaskade. Die Position kommt aus `useToast` (`position`, z. B. `bottom-center` unter 768 px, sonst `bottom-end`) oder per CSS-Variable; der Umsetzer wählt und begründet. Gilt auch ohne Bottom-Bar (Editor), dort ohne Anhebung.
   - Ohne Bottom-Bar (Editor u. a.) bleibt es wie heute.
3. **Bilder beim Zurück (W.79):**
   - `KeepAlive` nur für die Startseite, gezielt über Name bzw. `include`. Den Übergang (`transition mode="out-in"`) erhalten.
   - Alles, was Home beim Betreten bisher auffrischt, läuft zusätzlich bei `onActivated`: Entwürfe, `dialogOpen` des KI-Imports, Toast- und FAB-Klassen. `onBeforeUnmount` wird zu `onDeactivated`, wo es um das Verlassen geht.
   - Die Scrollposition bleibt erhalten, das ist erwünscht.
   - Zusätzlich hat der Bildbereich der Karte eine Hintergrundfarbe aus Tokens, bis das Bild geladen ist, damit beim allerersten Laden kein „Loch“ entsteht. Das Bild erscheint sanft (`opacity` nach `load`), bei `prefers-reduced-motion` sofort.
4. **Scrollen ohne Animation (W.81):** Programmatisches Wiederherstellen bzw. Zurücksetzen der Scrollposition springt sofort (`behavior: "instant"` bzw. `"auto"` mit `scroll-behavior` auf `auto`). Prüfen, ob `scroll-behavior: smooth` global überhaupt gewollt ist; Empfehlung: global aus (`$enable-smooth-scroll: false` bzw. `:root { scroll-behavior: auto }`), weil die App keine Sprunganker nutzt, die davon profitieren. `Administration.vue` (Sprung zum Abschnitt) und `MobileIngredientsBar` (`scrollTo` mit eigenem `behavior`) prüfen. Mit KeepAlive (W.79) bleibt die Wiederherstellung nötig: `window.scrollY` gehört dem Dokument, nicht der Komponente; den Zeitpunkt passend wählen (`onActivated`), damit nichts sichtbar springt. Test: `scrollTo` wird ohne `smooth` aufgerufen bzw. die Regel ist gesetzt.
5. **Tests:**
   - FAB-Abstand: die Variablen bzw. Klassen gesetzt, mit und ohne Bottom-Bar.
   - Toast: Variable bzw. Klasse bei 0 und 1 Toast, FAB-Ausweichen per Klasse. Lage mittig unter 768 px, unten rechts darüber.
   - KeepAlive: Navigation Home → Rezept → Home, die Karten-Komponente wird nicht neu gemountet (z. B. Mount-Zähler), `onActivated` frischt die Entwürfe auf.
   - Die bestehenden HomeView-, App- und ImportNotice-Specs bleiben grün; angepasste Assertions begründen.
6. **Screenshots:**
   - iPhone (390 und 375 px) und Desktop, hell und dunkel: FAB mit Bottom-Bar und Toast mit ausgewichenem FAB.
   - Die Safe-Area kann der Harness nicht nachstellen. Im Bericht nennen, der PO prüft am Gerät.
7. **Doku:** Rule `frontend.md` nachziehen (Toast-Lage W.68 ersetzt, FAB, KeepAlive Home, `onActivated`).

## Nicht in diesem Auftrag
- Toast-Gestaltung und -Texte
- `KeepAlive` für weitere Seiten

## Entscheidungen, die ich treffe
- keine (oben getroffen)

## Fallstricke
- **`KeepAlive` und Speicher:** nur Home cachen, nicht alle Seiten.
- **Abgemeldet bzw. Nutzerwechsel:** Beim Logout darf die zwischengespeicherte Home keine fremden Daten zeigen. Prüfen, ob ein Nutzerwechsel ohne Neuladen möglich ist; sonst vermerken.
- **`KeepAlive` und Watcher:** Watcher in Home laufen im Hintergrund weiter. Prüfen, dass nichts Teures dauernd läuft (Suche, Filter).
- **W.66:** `dialogOpen` beim Verlassen zurücksetzen muss mit `KeepAlive` weiter greifen (`onDeactivated`). Sonst erzeugt ein Import im Hintergrund keinen Entwurf.
- **Toast-Container von bootstrap-vue-next:** Seine Klassen tragen `!important` (Bericht W.67). Keine Gegen-`!important`-Kaskaden, Muster aus W.68 wiederverwenden.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- Das FAB liegt mit Safe-Area über der Bottom-Bar; der Toast liegt direkt über der Bottom-Bar, das FAB weicht aus
- Zurück zur Übersicht ohne Neuaufbau der Karten (Test), Platzhalter beim ersten Laden
- Screenshots im Bericht; Prüfung am Gerät durch den PO
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
