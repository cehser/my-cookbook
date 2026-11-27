# Auftrag W.102: Startseite beim ersten Betreten, Ausreißer im Löschtest

> Erstellt 2026-11-27 vom Master · Roadmap: `ROADMAP.md` Punkte W.102, W.103 · Basis: `main@9ec9775` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- **W.102:** Wer die App auf Favoriten, Suche oder Profil startet, dort scrollt und dann zum ersten Mal zur Startseite wechselt, sieht die Startseite an ihrer gemerkten Stelle bzw. oben, nicht an der Position der vorigen Seite.
- **W.103:** Der seltene Ausreißer in `views/Recipe.spec.ts` › „Löschen ohne Rückfrage: erst zur Übersicht, dort Toast mit Rückgängig bis zur Frist“ ist an der Ursache behoben.

## Befund
- **W.102** (Bericht W.95, „Offen“): `HomeView.enter()` scrollt nur, wenn `uiStore.galleryScrollPosition > 0`. Ohne gemerkte Position bleibt `window.scrollY` der vorigen Seite stehen. Beleg im Harness: Start auf `/favorites`, gescrollt auf 549, Bottom Nav → Startseite steht bei 549.
- **W.103** (Master-Verifikation W.95): In einer vollen Suite einmal rot, danach nicht reproduziert: je 10 Läufe der Datei allein und je 4 volle Suiten auf Branch und `main`, alle grün. Seed nicht erfasst. Der Test liegt außerhalb von W.95, Vermutung: Timing unter Last (Toast-Frist, Router-Wechsel zur Übersicht, Fake-Timer).

## Erst lesen
- Berichte `docs/tasks/W.95.bericht.md`, `docs/tasks/W.99.bericht.md`, `docs/tasks/W.89.bericht.md` und `docs/tasks/W.82.bericht.md` (Muster: wacklige Tests an der Ursache beheben)
- Rule `.claude/rules/frontend.md`: Startseite bleibt erhalten (W.79), Leave-Guard (W.88), Tabs beginnen oben (W.95), Scroll-Wiederherstellung `auto` (W.99), Testreihenfolge (W.48, W.89, W.93)
- Code: `views/HomeView.vue` (`enter`, Leave-Guard), `store/uiStore` (`galleryScrollPosition`, `restoreUIState`), `router/index.ts` (W.95: `startsAtTop`, Zurück/Vor-Erkennung), `views/Recipe.spec.ts`, `views/Recipe.vue` (`deleteRecipe`), `composables/useRecipeDelete`

## Auftrag
### W.102
1. Beim Betreten der Startseite per neuer Navigation gilt: gemerkte Position, sonst oben. Beim Zurück/Vor stellt weiter der Browser her bzw. die gemerkte Position, wie bisher (W.88/W.99).
   - **Neuladen bzw. Start auf `/`:** Der Browser stellt die Position her (`auto`, W.99). Das darf sich nicht ändern. Prüfen, wie `galleryScrollPosition` aus der vorigen Sitzung (`restoreUIState`, localStorage) dabei wirkt, und Verhalten im Bericht nennen.
   - Lösung bevorzugt über den Mechanismus aus W.95 (Router, Zurück/Vor-Erkennung) oder in `enter`. Begründen.
2. Bildfolge: Start auf `/favorites`, scrollen, Bottom Nav → Startseite: erstes Bild an der richtigen Stelle. Dazu `rueckweg-knopf`, `rueckweg-verlauf`, `wechsel-favoriten-lang` unverändert.
3. Specs mit Gegenprobe.

### W.103
4. Ausreißer reproduzieren: volle Suite in Serie (z. B. 20 Läufe, auch parallel zu Last), Seed jedes roten Laufs festhalten; mit dem Seed die Datei bzw. Suite gezielt rot machen.
5. Ursache benennen und beheben (Timer, nicht abgewartete Navigation, geteilter Zustand, Fake-Timer-Reihenfolge), nicht mit Wiederholungen oder längeren Timeouts kaschieren. Prüfen, ob dieselbe Ursache weitere Tests betrifft.
6. Beleg: Seed rot → grün, Datei ≥ 30 Läufe und volle Suite ≥ 10 Läufe grün. Lässt sich der Fehler in vertretbarer Zeit nicht reproduzieren, Vorgehen und Ergebnis im Bericht nennen und eine Absicherung vorschlagen, nicht raten.

### Gemeinsam
7. **Doku:** Rule `frontend.md` (Startseite beim ersten Betreten; ggf. Testfalle).

## Nicht in diesem Auftrag
- KeepAlive für Favoriten bzw. Suche (Bilder blenden beim Zurück neu ein, Bericht W.95)

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **W.79/W.88/W.95/W.99** greifen ineinander: Leave-Guard merkt die Position, `startsAtTop` für Tabs, `auto` für den Verlauf. In allen Bildfolgen gegenprüfen.
- **Testreihenfolge** ist zufällig (W.48). Router-History zwischen Tests abbauen (W.95 Nacharbeit 1).
- Volle Suiten in Serie belasten den Rechner. Andere Fließband-Läufe gibt es derzeit nicht.

## Checkpoints
- keine

## Abnahme
- W.102: Startseite beim ersten Betreten an gemerkter Stelle bzw. oben (Bildfolge), übrige Wege unverändert, Specs mit Gegenprobe
- W.103: Ursache benannt und behoben mit Beleg, oder nachvollziehbar dokumentiert, falls nicht reproduzierbar
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
