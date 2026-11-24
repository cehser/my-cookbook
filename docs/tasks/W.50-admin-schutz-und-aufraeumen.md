# Auftrag W.50: Letzter Admin geschützt, Altlasten im Store, Aufräumen der IndexedDB

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkte W.50, W.52, W.53 · Basis: `main@559fb96` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
- Der letzte Admin kann nicht mehr herabgestuft werden, auch nicht durch sich selbst. Die Verwaltung bleibt damit immer erreichbar.
- Das ungenutzte Bild-Altsystem im Store (`setRecipePicture`, `recipe_pictures`) ist entfernt.
- Beim Start räumt die App verwaiste Entwurfsfotos und Upload-Vormerkungen in der IndexedDB auf.

## Erst lesen
1. `docs/tasks/U.9.bericht.md` (Rückfrage bei eigener Herabstufung), `docs/tasks/7.1.bericht.md` („Offen und Folgepunkte“: `setRecipePicture`, verwaiste Entwurfsfotos)
2. Backend: `routes/admin.py` (`update_user_role`), `tests/db/` zu Nutzern
3. Frontend:
   - `components/admin/AdminUsers.vue` (Fehleranzeige beim sofortigen Speichern)
   - `store/recipeStore.ts` (`recipe_pictures`, `setRecipePicture`, Laden/Speichern unter IDB-Schlüssel `recipe_pictures`)
   - `js/offlineCache.ts` (Kommentar zum Altbestand)
   - `js/draftImages.ts`, `store/imageUploads.ts`, `composables/useDraft.ts`/`useDraftIndex.ts` (Schlüssel `draft:<sub>:<uuid>`, Altschlüssel `draft:<uuid>`)
4. `.claude/rules/backend-db.md`, `.claude/rules/frontend.md`

## Auftrag
### W.50 Letzter Admin
1. **Ablehnung im Backend:** `PUT /admin/users/{id}/role` lehnt ab, wenn der Nutzer heute `admin` ist, die neue Rolle nicht `admin` ist und es danach keinen `admin` mehr gäbe. Antwort 409 mit Klartext-`detail`, etwa „Mindestens ein Nutzer muss die Rolle ‚Verwalten‘ behalten.“; Begriffe nach Glossar.
2. **Gleichzeitigkeit:** Zwei Admins, die sich gleichzeitig gegenseitig herabstufen, dürfen nicht beide durchkommen. Die Prüfung und die Änderung laufen deshalb in einer Transaktion mit Sperre, z. B. `SELECT … FOR UPDATE` auf die Admin-Zeilen. Beleg per DB-Test, wo machbar, sonst im Bericht begründen.
3. **Frontend:** `AdminUsers` zeigt bei 409 die Meldung des Servers und setzt das Select zurück, wie bei anderen Fehlern.
4. **Tests:** DB-Tests für den letzten Admin, der sich selbst und der einen anderen Admin herabstuft (letzter: 409; nicht letzter: 200). Dazu ein Spec in `AdminUsers` für den 409.

### W.52 Bild-Altsystem entfernen
5. **Entfernen:** `setRecipePicture`, `recipe_pictures` samt Laden und Speichern, `serializeRecipePictures`/`deserializeRecipePictures` und zugehörige Typen, sofern ungenutzt.
6. **Altbestand:** Den IDB-Schlüssel `recipe_pictures` beim Start einmal löschen; das gehört zum Aufräumen in W.53.
7. **Prüfen:** `git grep` belegt, dass keine Nutzer mehr übrig sind; Kommentare nachziehen.

### W.53 Aufräumen beim Start
8. **Einmal je Seitenaufruf,** nach dem ersten Laden mit bekanntem `sub`, im Leerlauf (z. B. `requestIdleCallback` mit Rückfall). Die Oberfläche wird dabei nicht blockiert.
9. **Entwurfsfotos** (`draftImages`) des eigenen Nutzers löschen, zu denen es keinen Entwurf mehr gibt (localStorage `draft:<sub>:<uuid>` bzw. Altschlüssel).
10. **Upload-Vormerkungen** (`imageUploads`) des eigenen Nutzers löschen, deren Rezept weder in der Liste noch in der Vormerkung (`pendingCreates`) steht, oder die dauerhaft im `skip` stehen. Rezepte, die gerade übertragen werden, nicht anfassen.
11. **Fremde Nutzer:** Einträge anderer Nutzer bleiben unberührt.
12. **Tests:**
    - verwaistes Foto wird entfernt, Foto mit Entwurf bleibt
    - verwaiste Vormerkung wird entfernt, vorgemerktes Rezept bleibt
    - fremder Nutzer bleibt unberührt
    - `recipe_pictures` wird gelöscht
    - ein IDB-Fehler beim Aufräumen bleibt still

## Ablage
- Backend: `routes/admin.py`, Test in `tests/db/`
- Frontend: Aufräumen als eigenes Modul (z. B. `store/idbCleanup.ts`), Aufruf an einer Stelle nach dem ersten Laden; `recipeStore.ts` schrumpft durch W.52

## Nicht in diesem Auftrag
- Nutzer löschen (gibt es nicht)
- Ein „Papierkorb“ für Entwürfe

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **Zeitpunkt des Aufräumens:** Läuft es vor der Wiederherstellung von Entwürfen oder bevor der `sub` feststeht, würden fremde oder noch benötigte Einträge gelöscht. Erst nach `loadAllOnce` mit bekanntem `sub` laufen lassen.
- **Laufende Übertragung und Uploads** (`transferPending`, `uploadQueuedImages`): nicht gleichzeitig aufräumen. Hinter deren Abschluss einreihen oder die Single-Flight-Sperre teilen.
- **Mehrere Tabs:** Ein Tab kann gerade einen Entwurf schreiben, dessen Fotos schon in der IDB liegen, der localStorage-Eintrag aber noch nicht. Fotos jünger als z. B. 10 min nicht löschen.
- **Windows ARM64 und DB-Tests:** Rule `backend-tooling.md` (x86_64-Python, `-p 127.0.0.1::5432`, `DB_HOST=127.0.0.1`).
- **Testreihenfolge:** zufällig, dauerhaft an (W.48).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- 409 beim Herabstufen des letzten Admins, auch bei Gleichzeitigkeit; Meldung in der Verwaltung
- Bild-Altsystem entfernt, `git grep` leer
- Aufräumen beim Start mit Tests, ohne fremde oder aktuelle Einträge anzufassen
- Verifikation gemäß Projekt-CLAUDE.md (Frontend, Backend mit DB-Tests)
