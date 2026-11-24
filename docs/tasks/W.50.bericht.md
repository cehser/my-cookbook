# Bericht W.50: Letzter Admin geschützt, Altlasten im Store, Aufräumen der IndexedDB

> Branch `W.50-admin-schutz-und-aufraeumen` · Basis `559fb96` (HEAD-Start `de3d734`, dazwischen nur `docs(roadmap)`) · Stand siehe letzter Commit · 2026-11-24 · Dauer: 07:52 – 08:40 (48 min, davon Warten an Checkpoints 0 min), Nacharbeit 1: 08:44 – 08:51 (7 min) · Status: fertig

## Ergebnis
Den letzten Admin lehnt `PUT /v1/admin/users/{id}/role` mit 409 ab, auch beim eigenen Konto. Die Prüfung läuft unter einer Sperre der Admin-Zeilen, deshalb kommen bei gegenseitigem Herabstufen nicht beide durch. In der Verwaltung erscheint die Meldung des Servers, und das Select springt zurück. Das Bild-Altsystem (`setRecipePicture`, `recipe_pictures`, `js/fileStorage.ts`) ist entfernt. Beim Start räumt `store/idbCleanup.ts` im Leerlauf `recipe_pictures`, verwaiste Entwurfsfotos und verwaiste Upload-Vormerkungen des eigenen Nutzers auf.

## Commits
- `4c42e94` feat(backend): Letzten Admin nicht herabstufen
- `c97854b` feat(frontend): Meldung des Servers beim Rollenwechsel zeigen
- `3ea1e03` refactor(frontend): Bild-Altsystem im Store entfernen
- `f70e9ab` feat(frontend): Verwaiste Fotos und Upload-Vormerkungen beim Start aufräumen
- `d6941dd` docs(frontend): Rules zu letztem Admin und Aufräumen beim Start
- `4a8e445` docs(ai): Rule ai-import nach Entfernen von setRecipePicture nachziehen
- `f222c44` docs(roadmap): Bericht W.50
- `e422224` fix(frontend): Aufräumen liest Upload-Vormerkungen zuerst, löscht gefundene Schlüssel (Nacharbeit 1)
- `473ca50` docs(ai): setRecipePicture im Plan als entfernt vermerken (Nacharbeit 1)
- `cd55e14` docs(frontend): Rule zum Aufräumen an Lesereihenfolge anpassen (Nacharbeit 1)
- (Ergänzung dieses Berichts)

## Verifikation
- Backend: `uv sync --frozen` ✓, `uv audit --frozen --preview-features audit-command` → keine Funde (Exit 0), `ruff check` ✓, `ruff format --check` ✓ (75 Dateien), `uv run pytest --durations=10` mit DB → **296 passed in 19,03 s**, davon `-m db` 49 passed in 12,56 s (gegen `postgres:16-alpine`, `-p 127.0.0.1::5432`, danach entfernt)
- **Gegenprobe Gleichzeitigkeit:** `admin.py` per Stash zurückgesetzt → 3 der 4 neuen DB-Tests scheitern, darunter `test_mutual_demotion_leaves_one_admin` (beide Anfragen 200). Mit Sperre grün.
- Frontend: `npm run lint:check` ✓, `npm run typecheck` ✓, `npx vitest run` → **82 Dateien, 1019 Tests passed, 13,46 s** (Seed 1795505930630), `npm run build` ✓
- Container-Build: nicht nötig (keine Abhängigkeit, kein Dockerfile, keine Migration)
- Sichtprüfung: keine (die Oberfläche ändert sich nur im Text des Fehler-Toasts)
- Prüfzeit: ~2 min (Frontend 64 s, Backend 26 s); größter Posten: Vitest/Build
- Tests: Backend +4 (`tests/db/test_admin_users.py`). Frontend +11 / −2 (+1 `AdminUsers` 409, +9 `idbCleanup.spec.ts`, +1 `recipeStore.spec` „Login folgt: kein Aufräumen“, dazu eine Prüfung im bestehenden Cache-Test; −2 `setRecipePicture`). Suite vorher nicht gemessen. Langsamste Backend-Tests: `test_count_external_images` 1,83 s, `test_roundtrip_export_import` 1,25 s, `test_upgrade_downgrade_upgrade` 0,91 s
- Prüfskripte: nur Scratchpad (keine eigenen)

## Struktur und Doku
- Neues Modul `frontend/src/store/idbCleanup.ts` (190 Zeilen, davon ~35 Kommentar), Spec 220 Zeilen. `recipeStore.ts` von 838 auf 827 Zeilen (−60 Altsystem, +11 Aufruf). `js/fileStorage.ts` gelöscht.
- Neue Exporte: `listStoredImages`, `deleteQueuedUpload` (`js/draftImages.ts`), `afterUploads` (`store/imageUploads.ts`), `isForeign` (`store/pendingCreates.ts`, vorher modulintern). Keine Duplikate: Die Prüfung beim Server nutzt `serverCreator`, die Entwurfsschlüssel `DRAFT_PREFIX` aus `useDraft`.
- Rules nachgetragen: `frontend.md` (neuer Punkt „Aufräumen beim Start“, Verwaltung: 409 und `apiDetail`), `backend-db.md` (Punkt „Letzter Admin“, `routes/admin.py` in `paths:`), `ai-import.md` (Verweis auf `setRecipePicture` ersetzt)

## Mitgenommen
- nichts. Die toten Vuex-Reste `mergeCookbooks`/`filesEqual` (`js/recipes.ts`, dispatchten `downloadSingleRecipePictures`) habe ich als Teil von W.52 entfernt, weil sie zum Bild-Altsystem gehören, siehe Abweichungen.

## Rückfragen
- keine

## Nacharbeit
- Runde 1 (08:44 – 08:51, 7 min):
  1. **Rennen beim Aufräumen der Upload-Vormerkungen** → `e422224`. Neue Lesereihenfolge: `listStoredImages("upload")`, dann `readPendingCreates`, dann Löschfrist und Liste. Ein lokal angelegtes Rezept steht vor seinen Fotos in der Vormerkung (`addPending` vor `queueImageUploads`). Jede gelesene Upload-Vormerkung findet ihr Rezept deshalb in der danach gelesenen Vormerkung, oder es ist schon übertragen (Liste bzw. Server). Test „Rennen: währenddessen lokal angelegtes Rezept behält seine Fotos“: Der Mock von `readPendingCreates` legt nach seinem Schnappschuss Rezept und Upload an. Gegenprobe mit der alten Reihenfolge: Der Test scheitert.
  2. **Gefundenen Schlüssel löschen** → `e422224` (gleicher Commit: dieselben Zeilen in `cleanupUploads`/`cleanupDraftImages`, getrennt nicht sinnvoll stagebar). `StoredImagesInfo` trägt jetzt `key`. `deleteStoredImages(info)` ersetzt `deleteQueuedUpload` und `deleteDraftImages` im Aufräumen. Test: `sub` in anderer Schreibweise (`AAAA-bbbb` ↔ `aaaabbbb`), beide Einträge entfernt.
  3. **Plan** `docs/plans/zuverlaessigkeit-login-ai-import.md`: `setRecipePicture` an beiden Stellen als entfernt vermerkt → `473ca50`.
  - Rule `frontend.md` (Lesereihenfolge, Schlüssel) → `cd55e14`
  - Frontend-Verifikation wiederholt: `lint:check` ✓, `typecheck` ✓, Vitest **82 Dateien, 1021 passed, 20,09 s** (Seed 1795506560585), `build` ✓. Prüfzeit 2:52 min. Backend unverändert, nicht wiederholt.

## Abweichungen vom Auftrag
- **W.52, Umfang:** Zusätzlich entfernt: der ungenutzte Typ `RecipeImages` und `mergeCookbooks`/`filesEqual` in `js/recipes.ts`, beide ohne Aufrufer und Reste des Bild-Altsystems. `git grep` auf `recipe_pictures|setRecipePicture|RecipePictures|fileStorage` findet außerhalb von Aufträgen und Plänen nur noch das gewollte Löschen in `idbCleanup.ts` und seinen Test.
- **W.53, Zeitpunkt „einmal je Seitenaufruf“:** Je Teil einmal. Altbestand und Entwurfsfotos laufen beim ersten Laden mit `sub`. Die Upload-Vormerkung braucht eine Liste aus der API und läuft beim ersten solchen Laden: Startet die App offline, holt das nächste Laden mit Netz sie nach. Sonst bliebe sie bis zum nächsten Seitenaufruf liegen.
- **W.53, „dauerhaft im `skip`“:** So ausgelegt: eigene Einträge der Vormerkung mit `deleted` oder fremder ID (`isForeign`). Abgelehnte Einträge ohne `foreign` bleiben, denn eine Bearbeitung hebt die Ablehnung auf, danach werden sie übertragen und die Fotos hochgeladen.
- **W.53, zusätzliche Absicherung:** Eine Upload-Vormerkung ohne bekanntes Rezept entfällt erst, wenn `GET /recipes/{id}` 404 liefert. Ein anderer Tab kann das Rezept nach dem Listenabruf dieses Tabs übertragen haben; seine Fotos gingen sonst verloren. Die Vormerkung wird vor der Liste gelesen und ist sie nicht lesbar, bleibt alles liegen. Waisen sind selten, die Zusatzabfragen kosten also kaum etwas.
- **W.53, `savedAt`:** Für die 10-Minuten-Regel tragen Entwurfsfotos jetzt einen Zeitpunkt (`writeDraftImages`). Ältere Einträge ohne Zeitpunkt gelten als alt.
- **W.50, Tests:** Statt eines Tests „anderer Admin, nicht letzter“ gibt es zwei: „anderer stuft anderen herab (200)“ und „anderer versucht den letzten herabzustufen (409)“. Dazu kommt der Test der Gleichzeitigkeit.

## Nachgetragen in Specs/Plänen
- `docs/plans/zuverlaessigkeit-login-ai-import.md`: `setRecipePicture` als entfernt vermerkt (Nacharbeit 1)

## Befunde für andere Projekte
- keine

## Offen und Folgepunkte
- **Admin-Herabstufung über `ADMIN_EMAIL`:** `get_or_create_user` stuft den Nutzer mit `ADMIN_EMAIL` bei jedem Login wieder zum Admin hoch. Wer sich selbst herabstuft, ist nach dem nächsten Login wieder Admin. Unverändert, nur zur Kenntnis.
- Die Rückfrage beim eigenen Konto in `AdminUsers` sagt weiterhin „Zurückstufen kann dich nur jemand anderes …“. Beim letzten Admin kommt nach der Bestätigung der 409. Man könnte die Rückfrage ausblenden, wenn der Nutzer der einzige Admin in der geladenen Liste ist (XS, reine Oberfläche).

## Status je Roadmap-Punkt
- `W.50` fertig
- `W.52` fertig
- `W.53` fertig

## Vorschlag Roadmap-Zeilen
`- [x] W.50 Letzter Admin nicht herabstufbar (409, Sperre) · 2026-11-24 · 4c42e94`
`- [x] W.52 Bild-Altsystem im Store entfernt · 2026-11-24 · 3ea1e03`
`- [x] W.53 Aufräumen der IndexedDB beim Start · 2026-11-24 · f70e9ab`
