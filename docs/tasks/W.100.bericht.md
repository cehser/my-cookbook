# Bericht W.100: Abstand unter der Statusleiste, Diagnose am Gerät

> Branch `W.100-abstand-diagnose` · Basis `c1dceb7` (+ `5067fec` docs(roadmap)) · Stand `471889d` (+ Bericht) · 2026-11-27 · Dauer: 15:43 – 17:02 (79 min, davon Standby des Rechners 57 min, Kernel-Power 506/507 15:55 – 16:52; Arbeitszeit ~22 min) · Status: fertig (Gerätetest durch PO offen)

## Ergebnis
- **W.100:** Startseite, Favoriten, Suche und Profil haben unter der Safe Area zusätzlich 16 px Abstand (`--page-top-gap` = `space-4`). Die Regel sitzt zentral an der `app-shell` mit Bottom Nav ohne `.view-header`. Die Verwaltung (Bottom Nav mit Kopfleiste) bleibt bündig, Rezept und Editor sind nicht betroffen. Ob die Abschattung damit verschwindet, zeigt erst das Gerät.
- **W.101:** Admins schalten im Profil unter „Diagnose“ den „Diagnosemodus“ ein (localStorage, je Gerät). Danach zeichnet die App je Navigation `popstate`, Router-Wechsel, Einhängen der neuen Ansicht, 10 Frames sowie `pageshow`/`visibilitychange` auf, jeweils mit `scrollY`, Ansicht, Lage der `.view-header`, Oberkante der ersten `section-label` und `scrollRestoration`. Dazu kommen einmalig die gemessene Safe Area, Viewport, `devicePixelRatio`, `standalone` und User-Agent. Die letzten 5 Navigationen stehen im Profil als JSON, mit „Kopieren“ und „Leeren“. Ist der Schalter aus, lädt das Modul nicht.
- **Befund im Harness (Chromium):** Der `afterEach` des Routers und die neue Ansicht kommen **vor** dem `popstate`-Listener der Diagnose, obwohl dieser per Capture hört, denn der Router-Listener ist früher registriert. Die Diagnose führt beides in einem Eintrag zusammen und vermerkt die Auslösezeit (`d: "nach Router, ausgelöst t=-0.5"`).

## Commits
- `da62865` feat(frontend): Abstand unter der Safe Area auf Seiten ohne Kopfleiste
- `a45c5e6` feat(frontend): Gerätediagnose für Seitenwechsel im Profil
- `38c4e6c` fix(frontend): Diagnose ordnet popstate nach dem Router-Wechsel zu
- `642b7f1` test(frontend): Shots Abstand oben und Diagnose im Profil
- `471889d` docs(frontend): Abstand oben und Gerätediagnose in den Rules
- Bericht (dieser Commit)

## Verifikation
- `npm run lint:check` → ohne Befund (27 s)
- `npm run typecheck` → ohne Befund (17 s)
- `npm test` → 108 Dateien, 1601 Tests grün, Seed `1795795130960`, Dauer 29,53 s. In der Ausgabe stehen Vue-Warnungen „Failed to resolve component: router-link“. Die neuen Specs nutzen kein `router-link`, die Herkunft ist nicht weiter geprüft.
- `npm run build` → erfolgreich (2,1 s). Eigener Chunk `diagnostics-*.js` 3,5 kB (gzip 1,6 kB).
- Neue bzw. geänderte Specs (`diagnostics`, `diagnosticsSwitch`, `DiagnosticsPanel`, `ProfileView`) 4× mit wechselnden Seeds: jeweils 34 grün.
- Sichtprüfung über Shots (Chromium, iPhone 390 × 844) in `docs/plans/W.100-abstand/`:
  - Startseite und Favoriten, hell und dunkel, nachher sowie vorher (`vorher-*`, Build mit Abstand 0). „Zuletzt geöffnet“ bzw. „2 Favoriten“ liegt jetzt 16 px tiefer, die Oberkante der Überschrift laut Diagnose bei 33 px statt 17 px (im Harness ist die Safe Area 0).
  - `profil-diagnose`: Schalter an, Rezept geöffnet, per Verlauf zurück, dann Profil. Eine temporäre Vollansicht (nicht eingecheckt) zeigt den Rückweg als **einen** Eintrag: `afterEach` t=0 (Rezept mit Kopfleiste), `view` t=1,8 (Startseite, Kopfleiste weg), `popstate` t=3,8 („ausgelöst t=-0.5“), danach Frames auf der Startseite. Vor dem Fix `38c4e6c` zerfiel derselbe Ablauf in zwei Einträge, und der Wechsel ins Profil hing am `popstate`-Eintrag.
- Prüfzeit: ~2 min Verifikation, dazu ~4 min Builds und Shots; größter Posten: `npm test` (43 s)
- Tests: +14 / −0 (`diagnostics.spec.ts` 6, `diagnosticsSwitch.spec.ts` 3, `DiagnosticsPanel.spec.ts` 4, `ProfileView.spec.ts` 1). Die Suite vorher habe ich in diesem Lauf nicht gemessen (W.99: 1587 Tests, 12,75 s auf anderem Rechnerstand), nachher 29,53 s. Langsamste der neuen: `diagnostics.spec.ts > zeichnet eine Rück-Navigation …` 8–31 ms. Über die ganze Suite nicht gemessen.
- Prüfskripte: Szenarien `abstand-start`, `abstand-favoriten`, `profil-diagnose` (`frontend/scripts/shots/scenarios/abstand.ts`). Vorher-Build und Vollansicht der Aufzeichnung entstanden mit temporären Änderungen, nur im Scratchpad.

## Struktur und Doku
- Neue Module: `js/diagnosticsSwitch.ts` (Schalter, statisch im Router), `js/diagnostics.ts` (Aufzeichnung, nur per `import()`), `components/admin/DiagnosticsPanel.vue`. Die Karte `.diag-card` wiederholt die Optik von `.settings-card` aus `ProfileView` (scoped, 5 Zeilen CSS). Ein gemeinsamer Stil lohnt dafür nicht.
- Rule `frontend.md`: Absätze „Abstand oben“ und „Gerätediagnose“ (Zweck, Einschalten, Inhalt, Reihenfolge Router/`popstate`). Rule `screenshots.md`: Thema `abstand` (dazu `laden`, das in der Liste fehlte).

## Mitgenommen
- nichts

## Rückfragen
- keine

## Nacharbeit
- keine

## Abweichungen vom Auftrag
- Einbindung im Router (`initDiagnostics(router)` am Ende von `router/index.ts`). Wegen des dynamischen Imports entgeht der Diagnose die allererste Navigation, wenn das Modul danach lädt. Für den Rückweg spielt das keine Rolle.
- „Position der ersten section-label“ steht je Ereignis (Feld `label`), nicht nur einmalig: Sie hängt von der jeweiligen Seite ab.
- Rück-Navigation und Router-Wechsel sind ein Eintrag, auch wenn der Router zuerst läuft (Befund oben). Das war im Auftrag nicht vorgesehen.

## Nachgetragen in Specs/Plänen
- `docs/plans/W.100-abstand/`: Shots vorher/nachher, Profil mit Diagnose

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **So nutzt der PO die Diagnose (nach dem Deploy):** In der PWA Profil → Diagnose → „Diagnosemodus“ einschalten. Dann Startseite etwas scrollen, ein Rezept öffnen und per Wischgeste vom linken Rand zurück; auf den braunen Balken achten. Zum Vergleich einmal mit dem Pfeil. Danach Profil → „Kopieren“ und den Text an den Master geben. Neueste Navigation steht oben, es bleiben die letzten 5. Danach „Leeren“ und den Schalter ausschalten.
- **Auswertung (Annahmen, am Gerät zu prüfen):** Brauner Balken: Steht im Rückweg-Eintrag nach `view` (Startseite) ein Frame mit `header` ≠ `null`, stand die Kopfleiste noch im DOM. Ist `header` ab dem ersten Frame `null`, kommt der Balken nicht aus dem DOM, eher aus dem Standbild der Geste (WebKit). Randzone oben: `env.safeTop` und `label` (Oberkante „Zuletzt geöffnet“) zeigen den Abstand zur Statusleiste in px.
- **Folgepunkt nach der Diagnose:** Behebung des braunen Balkens, Aufwand je nach Befund (nicht in diesem Auftrag).

## Status je Roadmap-Punkt
- `W.100` fertig (Gerätetest durch PO offen)
- `W.101` fertig (Aufzeichnung am Gerät durch PO offen)

## Vorschlag Roadmap-Zeilen
`- [x] W.100 Abstand unter der Statusleiste (zentral an der app-shell, space-4; Gerätetest offen) · 2026-11-27 · da62865`
`- [x] W.101 Gerätediagnose im Profil (admin, popstate/Router/Frames, Kopieren; Aufzeichnung am Gerät offen) · 2026-11-27 · 38c4e6c`
