# Bericht W.66: KI-Import bei geschlossenem Dialog als Entwurf mit Toast

> Branch `W.66-ki-import-entwurf` · Basis `c3e05c4` (`main@b796d6a` + `docs(roadmap)`) · Stand siehe letzter Commit · 2026-11-24 · Dauer: 14:33 – 14:56 (23 min, davon Warten an Checkpoints 0 min) · Status: fertig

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
- keine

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
- **W.65, Herkunftshinweis des Bilds:** Bei Auftragsbeginn hatte W.65 nur das Backend geändert, die Frontend-Seite war nicht sichtbar. Der Entwurf übernimmt das `Recipe` aus `initRecipe`, also alles, was W.65 dort ablegt. Ein Hinweis außerhalb des `Recipe` (z. B. im Importzustand) geht nicht in den Entwurf. Nach dem Merge von W.65 prüfen; ein neues Feld am `Recipe` dafür habe ich nicht angelegt.
- **Toast verdeckt auf dem iPhone Bottom Nav und FAB teilweise** (siehe Screenshot). Das gilt für alle Toasts (`position: bottom-end`) und ist nicht neu. Vorschlag: Toasts über der Bottom Nav platzieren · XS–S, Frontend
- **Erkennung ohne offene App:** bleibt wie im Auftrag ausgeschlossen. Schließt jemand die App während der Erkennung, geht das Ergebnis weiter verloren; der neue Hinweistext verspricht nur „Dialog schließen“.

## Status je Roadmap-Punkt
- `W.66` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.66 KI-Import bei geschlossenem Dialog als Entwurf mit Toast · 2026-11-24 · <sha Bericht>`
