# Bericht W.66: KI-Import bei geschlossenem Dialog als Entwurf mit Toast

> Branch `W.66-ki-import-entwurf` · Basis `c3e05c4` (`main@b796d6a` + `docs(roadmap)`) · Stand siehe letzter Commit · 2026-11-24 · Dauer: 14:33 – 14:56 (23 min) + Nacharbeit 1 15:00 – 15:06 (6 min) + Nacharbeit 2 15:07 – 15:21 (14 min), davon Warten an Checkpoints 0 min · Status: fertig

## Ergebnis
Endet die Erkennung, während der KI-Import-Dialog zu ist oder die Startseite verlassen wurde, liegt das Rezept sofort als neuer Entwurf unter „Entwürfe“. Beim Foto-Weg liegen die Seiten als Vorlage daneben. Ein Toast meldet „Rezept erkannt: <Titel>“ mit „Öffnen“ (Editor im Modus „neu“, Verlassen fragt), ein Fehler kommt als Toast mit „Erneut versuchen“, ein Abbruch meldet nichts. Das Ergebnis übersteht Neuladen. Bei offenem Dialog bleibt alles wie bisher: direkt in den Editor. Geht kein Entwurf (kein `sub`, Speicher voll), bleibt das Ergebnis im Dialog. Der Toast lautet dann „Rezept erkannt, im KI-Import öffnen.“, und „Öffnen“ führt zum Dialog.

Umsetzung:
- **Dialogzustand:** `dialogOpen` liegt im Modulzustand von `useImportPages`. Es ist das `v-model` des Sheets in `HomeView`, und `onBeforeUnmount` setzt es zurück. `recognize` liest es beim Ende und meldet bei geschlossenem Dialog `background`.
- **Empfänger:** `components/layout/ImportNotice.vue` liegt app-weit in `App.vue`, wie `TransferNotice`.
- **Schreibweg:** `storeDraft` wurde aus `useDraft.write` herausgelöst (eine Entwurfslogik). `writeNewRecipeDraft` in `useNewRecipe.ts` schreibt erst die Vorlage per `writeDraftImages`, dann den Entwurf mit `isNew`. Scheitert der Entwurf, nimmt es die Vorlage zurück.
- **Leeren:** `handOff` leert für Editor und Entwurf gleich; die Rohantwort für Admins bleibt.

## Commits
- `5e72de5` refactor(frontend): Schreibweg des Entwurfs als storeDraft herauslösen
- `99d0aec` feat(ai): KI-Import bei geschlossenem Dialog als Entwurf mit Toast
- `56f83a5` test(ai): KI-Import als Entwurf bei geschlossenem Dialog
- `a4f0a83` docs(ai): KI-Import als Entwurf in Rules beschreiben
- `66d5967` fix(frontend): Einzahl der Entwürfe auf Home als 1 Entwurf
- `728246f` test(ai): Screenshots KI-Import als Entwurf, Harness mit Tastenschritt
- `9c0a671` docs(build): Tastenschritt im Screenshot-Harness beschreiben
- `82de575` test(frontend): ImportNotice in App.spec stubben
- (dieser Bericht)

## Verifikation
- `npm run lint:check` → grün (22 s)
- `npm run typecheck` → grün (16 s)
- `npm test` → 89 Dateien, 1184 Tests grün, 14,4 s (Seed 1795528470733). Der erste Lauf scheiterte in `App.spec.ts`: `ImportNotice` war dort nicht gestubbt, `useToast` lief ohne BApp. Behoben in `82de575`.
- `npm run build` → grün (26 s)
- Sichtprüfung: `npm run shots -- ki-import-entwurf docs/plans/W.66`, iPhone 390 px und Desktop, hell und dunkel. Ablauf: Dialog öffnen, drei Seiten, Erkennen, Escape. Danach stehen „1 Entwurf“ mit „Hefezopf“ auf Home und der Toast „Rezept erkannt: Hefezopf · Öffnen“.
  - `docs/plans/W.66/iphone-hell-ki-import-entwurf.png`, `iphone-dunkel-…`
  - `docs/plans/W.66/desktop-hell-ki-import-entwurf.png`, `desktop-dunkel-…`
- Prüfzeit: ~2 min; größter Posten: `npm test` + `build` (je ~30 s)
- Tests: +12 / −0 (`ImportNotice.spec.ts` 9 neu, `EditNew.spec.ts` +1, `HomeView.spec.ts` +2); `AIRecipeImport.spec.ts` öffnet und schließt jetzt über `dialogOpen`. Suite vorher nicht gemessen, nachher 14,4 s. Langsamste: `AIRecipeImport … Verwerfen leert Ergebnis und Rohantwort` 0,35 s, `useToast … blendet sie nach 5 s aus` 0,28 s, `Edit: Abschnitte … Löschen mit Übernehmen` 0,27 s.
- Prüfskripte: Screenshot-Szenario wiederholbar in `frontend/scripts/shots/scenarios/ki-import.ts` (`ki-import-entwurf`)

Abdeckung der Testliste des Auftrags:

| Fall | Test |
|---|---|
| Dialog offen | `ImportNotice.spec` „Editor wie heute“ (kein Entwurf, kein Toast) und `AIRecipeImport.spec` (Editor, `background` leer) |
| Dialog zu: Entwurf, Index, Titel, Toast mit „Öffnen“ → Editor-URL, Import geleert | `ImportNotice.spec` „Erfolg“ |
| Toast „Öffnen“ öffnet das Rezept im Editor | `EditNew.spec` „KI-Import als Entwurf“: Rezept, Vorlage, kein zweiter Eintrag, Verlassen fragt |
| Foto-Weg: Vorlagen-Blobs am Entwurf | `ImportNotice.spec` „Foto-Weg“ |
| Fehler | `ImportNotice.spec` „Fehler“ (auch „Erneut versuchen“) |
| Abbruch | `ImportNotice.spec` „Abbruch“ |
| Neuladen | `ImportNotice.spec` „Neuladen“ (`resetImport` + `vi.resetModules`, Index und `findDraft`) |
| Nicht schreibbar | `ImportNotice.spec` „ohne Nutzer“ und „Speicher voll“ (Vorlage wieder entfernt) |
| Entwurf erscheint auf offenem Home ohne Neuladen | `HomeView.spec` |

## Struktur und Doku
- Neue Module:
  - `components/layout/ImportNotice.vue` (Empfänger, analog `TransferNotice`)
  - `components/layout/ImportNotice.spec.ts`
- Gewachsen: `useImportPages.ts` (+~50 Zeilen: `dialogOpen`, `background`, `handOff`), `useNewRecipe.ts` (+~40: `writeNewRecipeDraft`). Keine bewussten Duplikate. Das Leeren aus `openInEditor` ist jetzt `handOff` und wird von beiden Wegen genutzt.
- `useDraftIndex` hat `notifyDraftsChanged`: Ein offenes Home liest neu, wenn der Entwurf ohne Editor entsteht.
- Rules nachgetragen:
  - `.claude/rules/ai-import.md`: Dialog, „Dialog zu → Entwurf“
  - `.claude/rules/frontend.md`: Entwurf, `storeDraft`, `notifyDraftsChanged`
  - `.claude/rules/screenshots.md`: Schritt `{ press }`
- `docs/plans/konzept-editor.md` beschreibt den Ablauf nicht und bleibt unverändert. Der Glossarbegriff „Entwurf“ wird eingehalten.

## Mitgenommen
- `66d5967` Home zeigte „1 Entwürf“ (der Plural hängte nur ein „e“ an), jetzt „1 Entwurf“ bzw. „n Entwürfe“, mit Test · XS

## Rückfragen
- keine

## Nacharbeit
Runde 1 (15:00 – 15:06, 6 min):
1. **`dialogOpen` nach gescheiterter Navigation** → `1e0371d`.
   - „Öffnen“ im Fallback-Toast setzt `dialogOpen` nur, wenn `router.push("/")` nicht mit `aborted`/`cancelled` endet (`isNavigationFailure`).
   - `duplicated`, also schon auf Home, öffnet weiterhin. Ein pauschales `isNavigationFailure(failure)` hätte genau diesen Fall gebrochen.
   - Tests mit echtem Router hinter dem `push`-Mock: Leave-Guard lehnt ab → Dialog bleibt zu, die nächste Erkennung wird Entwurf mit Toast; aus dem Editor auf Home → offen; schon auf Home → offen.
2. **Rollback verschluckt den Toast** → `1e0371d`.
   - Befund nur teilweise zutreffend: `deleteDraftImages` lief schon über `remove()` in `js/draftImages.ts`, das IDB-Fehler fängt; ein Wurf dort war also nicht möglich.
   - Trotzdem abgesichert: im Rollback per `.catch` und im Watcher von `ImportNotice` um `saveAsDraft`. Ein unerwarteter Fehler führt jetzt zum Toast „im KI-Import öffnen“.
   - Tests: Speicher voll mit zusätzlich scheiterndem IDB-`del` sowie `saveAsDraft` wirft (Store-Zugriff wirft) → in beiden Fällen Toast, Ergebnis bleibt.
3. **Fehler-Toast 15 s** statt 5 s (`durationMs`) → `1e0371d`, Test prüft die Dauer.
4. **Konzept:** `docs/plans/konzept-editor.md` (A-02-Zeile) um W.66 ergänzt → `078d49a`. In `ai-import.md` stehen die Punkte 1–3.
5. **W.65:** noch nicht auf `main` (nur `docs(roadmap)`-Einträge), nichts getan.
6. **Optional, Duplikat:** `pendingResult` in `useImportPages` liefert Rezept und Seiten, genutzt von `handOff` und `saveAsDraft` → `3c4747e`.

Verifikation nach Runde 1:
- `npm run lint:check` → grün (14 s), `npm run typecheck` → grün (9 s), `npm run build` → grün (6 s)
- `npm test` → 89 Dateien, 1189 Tests grün (+5), 16,7 s, Seed 1795529082289
- Langsamste: `useToast … blendet sie nach 5 s aus` 0,42 s, `Edit: Zeilen … Rückgängig-Toast schließt` 0,41 s, `EditLeave … zweite Navigation bei offenem Sheet` 0,39 s
- `main` enthält inzwischen W.63 (`8f4f3d1`). Hereingeholt habe ich es nicht (nicht beauftragt). `git merge-tree --write-tree HEAD main` läuft ohne Konflikt, auch in `run.ts`, `types.ts`, `screenshots.md`, `frontend.md` und `konzept-editor.md`.

Runde 2 (15:07 – 15:21, 14 min):
1. **`main` hereingeholt** (W.63 und W.65, bis `34e2f9b`) → Merge `646a15c`. Gelöste Konflikte:
   - `useImportPages.ts`: Nach dem Erkennen wird zuerst `imageOrigin` gesetzt, danach `background`. `pendingResult` und `handOff` reichen `imageOrigin` weiter (`HandedOff.imageOrigin`): `handOff` leert es über `resetFeedback`, deshalb wird es vorher übernommen.
   - `useRecipeImport.ts`: `openInEditor` nutzt `handOff` und übergibt `imageOrigin: handed.imageOrigin` an `stageNewRecipe`.
   - `useNewRecipe.ts`: Importe beider Seiten.
   - `ki-import.ts`: beide Szenarien.
   - `screenshots.md`: beide Schritte, `{ fill, text }` (W.65) und `{ press }` (W.66).
   - Automatisch gemergt, ohne Nacharbeit: `ai-import.md`, `types.ts`, `run.ts`, Specs.
2. **Herkunftshinweis über den Entwurf: umgesetzt (XS)** → `c0a4456`.
   - Wie: `saveAsDraft` legt bei `imageOrigin` zusätzlich per `stageNewRecipe` eine Vorlage unter der UUID des Entwurfs bereit. Öffnet „Öffnen“ oder der Home-Link den Entwurf, verbraucht der Editor diese Vorlage. Das Rezept kommt aus dem Entwurf (`restoreDraft` geht vor), der Hinweis aus der Vorlage (`initialImageOrigin`); die Vorlage aus der IDB lädt `images.restore` wie bisher.
   - Warum so: kein Feld am `Recipe`, keine Änderung an Entwurfsformat und Editor, der vorhandene Weg von W.65.
   - Grenze: Der Hinweis gilt nur im selben Tab. Nach dem Neuladen öffnet der Entwurf ohne Hinweis; das Bild selbst (`imageurl`) bleibt.
   - Dauerhaft neben dem Entwurf wäre größer. Ein Eintrag in `draftImages` geht verloren, weil `useDraftImages` ihn aus den Feldern neu schreibt. Ein Feld im `DraftEntry` hieße, `parseDraft` und `storeDraft` zu ändern und das Lesen vor bekanntem `sub` umzubauen. → Folgepunkt.
   - Tests:
     - `ImportNotice.spec`: Vorlage mit Herkunft bereit und nicht im Entwurf; ohne Herkunft keine Vorlage.
     - `EditNew.spec`: Entwurf plus Vorlage → Rezept aus dem Entwurf, Hinweis „Bild aus den Seitenangaben von chefkoch.de“, ein Entwurfsschlüssel.
   - Rule `ai-import.md` nachgetragen.
3. **Shots** → `2d36ba4`. `ki-import-entwurf` und `ki-import-url-bild` laufen beide und sind neu aufgenommen:
   - `docs/plans/W.66/{iphone,desktop}-{hell,dunkel}-ki-import-entwurf.png`
   - `docs/plans/W.66/iphone-{hell,dunkel}-ki-import-url-bild.png`: Editor mit Bild und Hinweis

Verifikation nach Runde 2 (nach `npm ci`, wegen neuer Abhängigkeiten aus `main`):
- `npm run lint:check` → grün (25 s), `npm run typecheck` → grün (29 s), `npm run build` → grün (70 s)
- `npm test` → 90 Dateien, 1224 Tests grün, 39,1 s, Seed 1795529828090
  - Die Laufzeit stieg wegen gleichzeitiger Last (direkt nach `npm ci`), nicht wegen W.66.
  - Langsamste: `router … Verwaltung nur für admin` 1,78 s, `useToast … Hover hält den Countdown an` 0,91 s, `useToast … nach 5 s aus` 0,72 s.

## Abweichungen vom Auftrag
- **Screenshot-Harness erweitert:** neuer Schritt `{ press: "Escape" }` in `run.ts` und `types.ts`.
  - Grund: Das Sheet hat keinen Schließen-Knopf, und Playwright kann den Backdrop nicht anklicken, weil das Panel seine Mitte verdeckt.
  - Konfliktrisiko: W.63 ändert dieselben Dateien, aber andere Hunks (`DEVICES`, `DeviceName`). Die neue Zeile in `types.ts` steht bewusst am Anfang der `Step`-Union. Beim Merge prüfen.
- **Zwei Screenshots zusammengelegt:** Toast und Home mit neuem Entwurf zeigt ein Bild je Gerät und Thema, weil beide zugleich sichtbar sind.

## Nachgetragen in Specs/Plänen
- nichts

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Herkunftshinweis des Bilds über Neuladen hinweg** (Nacharbeit 2): Heute geht er beim Entwurfsweg nur im selben Tab mit. Dauerhaft hieße: optionales Feld `imageOrigin` im `DraftEntry` (nicht am `Recipe`), gelesen in `parseDraft`, beim ersten Speichern verworfen · S, Frontend
- **Toast verdeckt auf dem iPhone Bottom Nav und FAB teilweise** (siehe Screenshot). Das gilt für alle Toasts (`position: bottom-end`) und ist nicht neu. Vorschlag: Toasts über der Bottom Nav platzieren · XS–S, Frontend
- **Erkennung ohne offene App:** bleibt wie im Auftrag ausgeschlossen. Schließt jemand die App während der Erkennung, geht das Ergebnis weiter verloren; der neue Hinweistext verspricht nur „Dialog schließen“.

## Status je Roadmap-Punkt
- `W.66` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.66 KI-Import bei geschlossenem Dialog als Entwurf mit Toast · 2026-11-24 · <sha Bericht>`
