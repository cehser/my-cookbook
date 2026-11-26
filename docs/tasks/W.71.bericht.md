# Bericht W.71: FAB, Toast-Lage und Bilder beim Zurück (iPhone)

> Branch `W.71-iphone-ui` · Basis `f197a5a` (HEAD-Basis `8d5bc83`, nur `docs(roadmap)` dazwischen) · Stand siehe Commits · 2026-11-26 · Dauer: 19:11 – 19:30 (19 min, davon Warten an Checkpoints 0 min) · Status: fertig

## Ergebnis
Das FAB steht mit Safe-Area über der Bottom Nav. Toasts liegen direkt über Bottom Nav bzw. fester Zutatenleiste, halten auf jeder Seite die Safe-Area ein, sitzen unter 768 px mittig und ab 768 px unten rechts; das FAB weicht sichtbaren Toasts animiert aus. Die Startseite bleibt per `KeepAlive` erhalten (Karten und Bilder ohne Neuaufbau), beim ersten Laden zeigt der Bildbereich eine Fläche aus Tokens und das Bild blendet ein. Scrollen läuft nicht mehr animiert.

## Commits
- `65ae7b9` fix(frontend): Kartenbild erst nach dem Laden einblenden
- `f01cd18` fix(frontend): Scrollen ohne Animation
- `27f152d` feat(frontend): FAB und Toasts über der Safe-Area, Startseite bleibt erhalten
- `cd5aadd` test(frontend): Shots für FAB und Toast-Lage auf Home und im Rezept
- `7947a0c` docs(frontend): Toast-Lage, FAB, KeepAlive Home und Scrollen in den Rules
- (dieser Bericht)

## Verifikation
- `npm run lint:check` → 0 Fehler, 0 Warnungen
- `npm run typecheck` → grün
- `npm test` → 1451 bestanden (96 Dateien), 12,95 s
- `npm run build` → grün
- Sichtprüfung: Shots aus `dist/` (Harness), iPhone 390 und 375 px, Desktop, hell und dunkel, unter `docs/plans/w71/`:
  - `*-home-fab-nav.png`: FAB über der Bottom Nav
  - `*-home-toast.png`: Toast „Rezept gelöscht.“ mit Rückgängig direkt über der Bottom Nav (iPhone mittig, Desktop unten rechts), FAB darüber mit 16 px Luft
  - `*-rezept-toast.png`: Toast „Nährwerte werden geschätzt …“ über der Zutatenleiste (iPhone mittig), Desktop unten rechts
  - 375 px: Toast 350 px breit, je Seite ca. 12 px, kein Querscrollen
  - **Safe-Area kann der Harness nicht nachstellen** (Insets dort 0). Prüfung am Gerät durch den PO: FAB, Toast über Bottom Nav und Zutatenleiste, Rundung unten rechts in der Rezeptansicht.
- Prüfzeit: ~1 min für die Schlussverifikation (64 s); größter Posten: Vitest
- Tests: +9 / −2 (W.68-Fälle „Toasts über dem FAB“ ersetzt); Suite vorher nicht gemessen, nachher 12,95 s; langsamste: vom Reporter nicht ausgegeben
- Prüfskripte: Shot-Szenarien wiederholbar in `frontend/scripts/shots/scenarios/home.ts` (`home-fab-nav`, `home-toast`) und `rezept.ts` (`rezept-toast`)

## Umsetzung (Kurz)
- **W.71:** Token `--bottom-nav-total` (Nav + `env(safe-area-inset-bottom)`) in `App.vue`, genutzt von `BottomNav`, `.has-bottom-nav` und FAB (`bottom: total + space-4`, rechts zusätzlich Safe-Area). `.with-fab` brauchte keine Änderung: `.has-bottom-nav` am `app-shell` hält Nav samt Safe-Area schon frei, `.with-fab` legt FAB + space-4 drauf (Kommentar ergänzt).
- **W.80:** `useToastClearance("nav" | "bar")`, `"fab"` entfällt; `MobileIngredientsBar` meldet `bar` an (Token `--mobile-bar-height`, auch als `min-height` der Leiste). `.toast-container` bekommt `margin-bottom` = Abstand + Safe-Area (immer, auch im Editor), rechts unten `margin-right` = rechte Safe-Area.
  - **Mittig unter 768 px über `useToast` (`position: "bottom-center"` per `matchMedia`) statt CSS:** bootstrap-vue-next setzt Lage per `!important`-Klassen; die eigene Position vermeidet Gegen-`!important`. Breite: `.toast-container.start-50 .toast { max-width: 100vw − 2·space-3 − Safe-Area links/rechts }`. Nachteil: ein sichtbarer Toast wandert beim Drehen nicht mit.
  - **FAB-Ausweichen:** neues Modul `composables/toastStack.ts`: `useToast` meldet jeden Toast per `trackToast(closed)` an, `toastsVisible` steuert die Klasse `fab-evade` in `HomeView`; ein `ResizeObserver` misst den Container und setzt `--toast-stack-height` an `body`. Kein Patch an bootstrap-vue-next, kein `MutationObserver` auf dem ganzen Dokument.
- **W.79:** `<keep-alive :include="['HomeView']">` in der `transition mode="out-in"`, Name per `defineOptions`. `HomeView`: `enter()` (Entwürfe, Scroll) bei `onMounted` und `onActivated`, `leave()` (Dialog zu, FAB-Menü zu, Scroll merken) bei `onDeactivated` und `onBeforeUnmount`. Kartenbild: Fläche `--color-placeholder-bg` am Link, `img` mit `opacity` nach `load`.
- **W.81:** `:root { scroll-behavior: auto }` in `bootstrap-theme.css` (nach Bootstrap eingebunden; in `App.vue` hätte Bootstraps Regel gewonnen, `App.vue` lädt vor `bootstrap.css`). `scrollTo` mit `behavior: "instant"` in `HomeView` und `Recipe.vue`. `Administration.vue` (`scrollIntoView` ohne `behavior`) springt nun sofort, erwünscht; `MobileIngredientsBar` und `RecipeDisplay` geben `behavior` selbst an, unverändert animiert.

## Struktur und Doku
- Neues Modul `frontend/src/composables/toastStack.ts` (~70 Zeilen). Gewachsen: `HomeView.spec.ts` (+~110 Zeilen, KeepAlive-Fälle). Keine bewussten Duplikate.
- Rules nachgetragen: `.claude/rules/frontend.md` (Toast-Lage ersetzt W.68, FAB, Kartenbild, neuer Punkt „Startseite bleibt erhalten“ samt Scrollen), `.claude/rules/ai-import.md` (`dialogOpen` per `onDeactivated`).

## Mitgenommen
- nichts (FAB-Menü beim Verlassen schließen ist Teil der KeepAlive-Umstellung: vorher schloss es der Neuaufbau)

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- `.with-fab` nicht geändert (siehe oben, Safe-Area steckt schon in `.has-bottom-nav`).
- FAB-Ausweichen per Klasse an der FAB-Komponente (`fab-evade` aus `toastsVisible`), nicht per Klasse an `body`; die Höhe steht wie beauftragt als Variable an `body`.
- `scrollTo` mit `"instant"` **und** globaler Regel (Auftrag: oder).

## Nachgetragen in Specs/Plänen
- nichts (Shots unter `docs/plans/w71/`)

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Am Gerät prüfen (PO):** Safe-Area (FAB, Toast über Nav und Zutatenleiste, Rundung unten rechts), Zurück aus dem Rezept ohne Bildflackern und ohne Scroll-Animation.
- **Fallstrick-Prüfungen:** Nutzerwechsel ohne Neuladen gibt es nicht (Login/Logout per Redirect), die zwischengespeicherte Home zeigt nur den Store. Im Hintergrund laufen bei Store-Änderungen die Computeds der Home weiter (Sortierung, Kartenstatus), billig; keine Suche/Filter in Home.
- Beobachtung außerhalb des Scopes: Home → Rezept übernimmt die Scrollposition der Startseite, solange kein Rezeptwechsel `scrollTo(0, 0)` auslöst (Router ohne `scrollBehavior`). Nicht beanstandet, vermutlich unauffällig; bei Bedarf Folgepunkt „Rezeptansicht beginnt oben“ (XS).

## Status je Roadmap-Punkt
- `W.71` fertig
- `W.79` fertig
- `W.80` fertig
- `W.81` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.71 FAB mit Safe-Area über der Bottom Nav · 2026-11-26 · 27f152d`
`- [x] W.79 Bilder beim Zurück: KeepAlive Home, Platzhalter · 2026-11-26 · 27f152d`
`- [x] W.80 Toast über Bottom Nav/Zutatenleiste, mittig < 768 px, FAB weicht aus · 2026-11-26 · 27f152d`
`- [x] W.81 Scrollen ohne Animation · 2026-11-26 · f01cd18`
