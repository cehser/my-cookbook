# Auftrag W.82: Testlücken, Rezept beginnt oben, Toast-Farben

> Erstellt 2026-11-26 vom Master · Roadmap: `ROADMAP.md` Punkte W.82, W.83, W.84 · Basis: `main@2df3a41` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- **W.82:** Zwei Testlücken aus dem Bericht W.77 sind geschlossen, der wacklige Test in `Edit.spec.ts` ist stabil.
- **W.83:** Die Rezeptansicht beginnt immer oben.
- **W.84:** Toasts haben Farben aus den Farb-Tokens der App statt der grellen Bootstrap-Varianten.

## Erst lesen
- Bericht W.77 (`docs/tasks/W.77.bericht.md`, „Offen und Folgepunkte“) und Bericht 12.6 (Ausreißer in `Edit.spec.ts`)
- Bericht W.71 (Beobachtung Scrollposition), Rule `.claude/rules/frontend.md` („Startseite bleibt erhalten“, Toast-Lage, Testreihenfolge W.48)
- `docs/DEVELOPMENT-GUIDELINES.md` 6.5 (Farben und Kontraste, nur Tokens, Kontrasttabelle), `src/assets/bootstrap-theme.css`
- Code:
  - `store/updateTransfer.ts` (`prepareSend`)
  - `store/loadSources.ts` (`showCachedData`)
  - `views/Edit.spec.ts`
  - `router/index.ts`
  - `views/Recipe.vue` (Z. ~106 `scrollTo`)
  - `composables/useToast.ts` und die Aufrufer mit `variant`

## Auftrag
### W.82 Tests
1. **Spec `prepareSend`:** Die `changeId` steht in `sentChangeIds` (persistiert), **bevor** der PUT rausgeht. Die Gegenprobe ist rot, wenn das Speichern nach dem PUT kommt.
2. **Spec `showCachedData`:** Die Daten werden nur bei `dataSource === "none"` übernommen; bei `api` oder `cache` bleibt alles unverändert. Gegenprobe.
3. **Wackliger Test in `Edit.spec.ts`:**
   - Er ist in 12.6 und W.77 je einmal rot geworden und mit demselben Seed nicht reproduzierbar. Laut W.77 enthält er zwei `render()` in einem Test.
   - Ursache finden: Timer, nicht abgewartete Promises, nicht ausgehängte erste Instanz, geteilter Modulzustand. Ursache beheben, nicht mit Wiederholungen kaschieren.
   - Beleg: Die Datei läuft mit wechselnden Seeds mindestens 30 Mal grün. Wenn die Ursache das hergibt, zusätzlich unter Last, etwa parallel zur ganzen Suite.
   - Weitere Tests mit demselben Muster absuchen.

### W.83 Rezept beginnt oben
4. **Scrollposition:**
   - Beim Öffnen eines Rezepts aus der Übersicht (und aus Suche bzw. Favoriten) steht die Ansicht ganz oben.
   - Die Rückkehr zur Startseite stellt deren Position wieder her (W.79/W.81, unverändert).
   - Lösung über `scrollBehavior` im Router oder gezielt in `Recipe.vue`; ohne Animation (W.81). Begründen.
   - Zurück per Browser auf eine Seite, die nicht Home ist, soll sich nicht verschlechtern.

### W.84 Toast-Farben
5. **Varianten auf Tokens:**
   - Toasts nutzen die Farb-Tokens der App: Erfolg bzw. Hinweis gedämpft, Warnung, Fehler.
   - Abbildung der Bootstrap-Varianten (`primary`, `info`, `success`, `warning`, `danger`) auf Tokens in `bootstrap-theme.css` bzw. am Toast. Kontraste nach der Tabelle in 6.5 prüfen, hell und dunkel.
   - Der Fortschrittsbalken und der Knopf (z. B. „Rückgängig“) passen dazu.
   - Prüfen, welche Variante die Aufrufer heute ohne Angabe bekommen; laut Screenshot erscheint der Löschen-Toast türkis. Sinnvolle Standards festlegen, etwa neutral für Hinweise.

### Gemeinsam
6. **Screenshots:** Toasts je Variante (iPhone und Desktop, hell und dunkel) und die Rezeptansicht beim Öffnen aus der gescrollten Übersicht.
7. **Doku:** Rule `frontend.md` (Toasts: Farben, Scrollen beim Öffnen) und ggf. Guidelines 6.5 (neue Tokens in der Tabelle).

## Nicht in diesem Auftrag
- Toast-Lage (W.80) und Toast-Texte
- `recipeStore.spec.ts` aufteilen

## Entscheidungen, die ich treffe
- keine. Konkrete Farbtöne legt der Umsetzer aus vorhandenen Tokens fest, Kontraste per Tabelle; bei neuen Tokens begründen.

## Fallstricke
- **`scrollBehavior` und `KeepAlive`:** Die Startseite stellt ihre Position selbst in `onActivated` wieder her (W.79). Ein `scrollBehavior`, das bei Zurück `savedPosition` liefert, darf damit nicht kollidieren und nicht doppelt springen.
- **`scrollBehavior` und der Übergang `out-in`:** Gescrollt wird vor bzw. nach der Übergangsanimation. Prüfen, dass das Rezept nicht kurz in der alten Position erscheint.
- **Toast-Kontrast im Dunkelmodus:** In der Kontrasttabelle messen, nicht schätzen.
- **Testreihenfolge** ist zufällig (W.48).

## Checkpoints
- keine

## Abnahme
- Beide Specs mit Gegenprobe; `Edit.spec.ts` mindestens 30 Läufe grün mit wechselndem Seed, Ursache benannt
- Rezeptansicht beginnt oben, Rückkehr zur Übersicht unverändert
- Toasts in App-Farben mit belegten Kontrasten; Screenshots
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
