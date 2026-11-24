# Konzept Offline-Bearbeitung (12.1)

> Stand 2026-11-24 · Roadmap 12 · Auftrag [12.1](../tasks/12.1-konzept-offline-bearbeitung.md) · Basis Code: `main@a5096d4` (inkl. U.22)
> Ziel: Bestehende Rezepte lassen sich ohne Netz bearbeiten und werden beim Wiederverbinden zuverlässig und ohne stilles Überschreiben übertragen. Kein Produktivcode in diesem Schritt. Entscheidungen O1–O13 am Ende.

## 1 Ist-Stand

### 1.1 Was offline schon geht

| Fall | Verhalten | Quelle |
|---|---|---|
| **Neues Rezept anlegen** | `appendRecipe` → offline, Timeout, 5xx: `local`, Eintrag in `pendingCreates` (IDB, je `sub`, Lese-/Schreibfehler werden geworfen). Übertragung nach jedem Laden mit gültiger Sitzung (Single-Flight, nacheinander, `stillOpen` vor dem POST, `settle` mit bis zu 3 nachgeschobenen PUTs, `onlyNew`, fremdes 409 → `foreign`). | `store/pendingCreates.ts`, `recipeStore.appendRecipe` (Z. 553–601), Rule `frontend.md` „Vormerkung“ |
| **Vorgemerktes Rezept bearbeiten** | `saveChange` → `updatePending` ändert nur die Vormerkung, Ergebnis `local` (kein PUT). Das ist heute die **einzige** Offline-Bearbeitung. | `store/saveRecipe.ts` Z. 55–61 |
| **Löschen** | `scheduleDelete` blendet sofort aus, Frist `dueAt` (5 s), Vormerkung `pendingDeletes` (IDB, je `sub`, plus `held` im Tab). Nach Ablauf `commitDelete` → `deleteRecipe`; Ausfall bleibt vorgemerkt, `flushDueDeletes` vor den Anlagen. Vorgemerkte Anlagen: `deleted`-Markierung bis zur Serverbestätigung, Ersteller-Abgleich per GET vor dem `DELETE`. | `store/scheduledDeletes.ts`, `store/pendingDeletes.ts`, `pendingCreates.deleteOnServer` |
| **Entwürfe** | Editor-Stand je Nutzer in localStorage `draft:<sub>:<uuid>` (2 s entprellt, `beforeunload`, Verlassen-Sheet „Als Entwurf behalten“). Überlebt Offline-Zeit, Neustart und Login-Redirect. | `composables/useDraft.ts` |
| **Fotos im Entwurf** | Foto, Entfernen, KI-Vorlagenseiten in IDB `draftImages:<sub>:<uuid>` (≤ 25 MB, `ArrayBuffer`). | `js/draftImages.ts` |
| **Foto-Uploads** | Nach `saved`/`created`/`local` → `imageUploads:<sub>:<uuid>`; `uploadQueuedImages` nach der Übertragung, nur für Rezepte, die der Server hat (vorgemerkte und gelöschte übersprungen). | `store/imageUploads.ts`, `recipeStore.uploadQueuedImages` (Z. 241–264) |
| **Aufräumen** | Verwaiste Entwurfsfotos und Upload-Vormerkungen beim Start (W.53). | `store/idbCleanup.ts` |
| **Lesen offline** | Liste aus IDB (`recipes`, Listenzeilen ohne Inhalt → `listOnly`), Detail aus `recipe:<uuid>`, Prefetch aller Details nach jedem Listenabruf (best effort, 5 parallel, übersprungen bei gleichem `lastUpdated`). | `js/offlineCache.ts`, `recipeStore.prefetchRecipeDetails` (Z. 818–850) |
| **Favoriten** | Stern setzt Store und Cache sofort; API-Aufruf nur mit Sitzung, Fehler nur geloggt. | `recipeStore.addFavorite`/`removeFavorite` |

### 1.2 Was nicht geht

- **Bestehendes Rezept offline speichern:** `saveChange` → `ensureAuth()` ≠ `valid` → `failed` mit `OfflineError` („Rezept nicht gespeichert: keine Verbindung zum Server.“). Der Entwurf bleibt, sonst nichts. Bewusst so seit W.37 („offline kein stilles lokales Speichern, 12.1“, `saveRecipe.ts` Z. 45–46, 67–68).
- **Tags an der Karte offline:** `setRecipeTags` → `failed`, Tag wird zurückgenommen.
- **Bild übernehmen** (U.22) offline gesperrt (`useOnline`).
- **Konflikte:** gibt es nicht. `PUT /recipes/{id}` ersetzt `data` vollständig ohne Vorbedingung (`routes/recipes.py` Z. 311–343): Wer zuletzt speichert, gewinnt still. `updated_at` dient nur dem Prefetch-Vergleich und `onlyNew` (`created_at === updated_at`, 7.1).
- **Detail offline fehlt:** Bricht der Prefetch ab (W.11, Befund C3) oder wurde das Rezept nie geladen, öffnet der Editor nicht (`loadFailed`, `useRecipeHelper.loadRecipe`).
- **Befund Favoriten:** Ein offline gesetzter Stern erreicht den Server nie (keine Vormerkung); beim nächsten Laden mit Netz überschreibt die Serverliste ihn. Nicht Teil von 12, Folgepunkt (Abschnitt 5).

### 1.3 Richtigstellung „IDs vom Client“

Die ursprüngliche Roadmap-Zeile (`725e78c`, 2026-11-14) nannte „IDs vom Client (Backend vergibt heute die ID)“ als offen. **Das ist erledigt**, und zwar früher als im Auftrag angenommen:
- **W.33** (`3ac5049`, 2026-11-16): `POST /v1/recipes` nimmt optional `id`, Kollision → 409, Nil-UUID → 422 (Rule `backend-db.md` „Rezept-ID vom Client“).
- **W.33** (`2fd08f0`): Frontend `createWithClientId` schickt `recipe_uuid` als `id`.
- **7.1**: einziger Anlegeweg über `appendRecipe` mit frischer UUID (`/edit/<uuid>?neu=1`), `onlyNew`.

Der Auftrag nennt „seit W.37 bzw. 7.1“; tatsächlich seit W.33, mit 7.1 der einzige Weg. Für die Offline-Bearbeitung heißt das: Lokale ID = Server-ID, eine Bearbeitung braucht keine ID-Zuordnung.

### 1.4 Auslöser der Übertragung, iOS

- Übertragen wird in `loadAllOnce` (Start, nach Login) und `reloadIfStale` (Ereignisse `onUserLoaded`, wieder online, App im Vordergrund; `App.vue` Z. 60–71). Kein Service-Worker-Sync.
- **Background Sync gibt es in Safari/iOS nicht** (caniuse „Background sync“: Safari iOS bis 26.5 nicht unterstützt; web-features: „limited availability“). Übertragen wird also nur bei geöffneter App. Das bleibt so; Background Sync für Chromium wäre ein zweiter Weg ohne Nutzen am Hauptgerät (iPhone) und wird **nicht** vorgeschlagen.
- **Speicher:** Ob iOS den IDB-Speicher einer Home-Screen-PWA über Wochen hält, ist nicht verlässlich dokumentiert. WebKit gewährt `navigator.storage.persist()` nach Heuristik (u. a. Home-Screen-App); Berichte über gelöschte Daten gibt es. **Unbestätigt**, Gerätetest in 12.8.

## 2 Leitlinien

1. **Bestehendes bleibt:** `pendingCreates`, `pendingDeletes`, Entwürfe und Upload-Vormerkung behalten ihre Invarianten (Ersteller-Abgleich, `onlyNew`, `listOnly`-Sperre, Fristen, Single-Flight). Neu kommt eine Vormerkung für Änderungen hinzu, die demselben Muster folgt.
2. **Entwurf ≠ Vormerkung:** Entwurf = nicht gespeicherter Editor-Stand; Vormerkung = gespeichert, aber noch nicht auf dem Server. „Speichern“ offline heißt künftig: in die Vormerkung, Entwurf weg (wie heute bei `local`).
3. **Caches halten den Serverstand, die Vormerkung liegt darüber.** Liste, Detail-Cache und Prefetch schreiben nur, was der Server geliefert hat. Ansicht, Editor und Karte legen die eigene offene Änderung beim Lesen darüber. So überschreibt kein Prefetch eine lokale Änderung, und Verwerfen ist trivial.
4. **Nie still überschreiben:** Jede Übertragung einer Änderung sagt dem Server, auf welchem Stand sie beruht. Weicht der ab, entscheidet ein Abgleich, im Zweifel der Nutzer.
5. **Ehrlich melden:** Ohne IndexedDB, bei vollem Speicher oder abgelehnter Sitzung kein „gespeichert“.

## 3 Optionen und Empfehlungen

### 3.1 Änderungs-Warteschlange

**Inhalt je Vormerkung**

| Option | Bewertung |
|---|---|
| **W-A Ganzes Rezept** (vollständige Fassung, letzter Stand ersetzt den vorigen) | passt zum vollständigen Ersetzen im PUT und zu `pendingCreates`; Zusammenfassen gratis; Konfliktabgleich über Basis + lokal + Server möglich (3.2). |
| W-B Operationen (Feld gesetzt, Zeile eingefügt …) | bräuchte stabile Zeilen-IDs (gibt es nicht, Zeilen nur per Objektidentität, Abschnitte per Name), einen Patch-Endpunkt und Replay-Logik. Hoher Aufwand, Konfliktgewinn gering bei Familienbetrieb. |

**Empfehlung W-A.** Zusätzlich hält jeder Eintrag die **Basis**: die Revision (3.2) und die vollständige Serverfassung, auf der die erste noch nicht übertragene Bearbeitung beruht. Spätere Bearbeitungen ersetzen nur `recipe`, nie die Basis.

**Ort**

| Option | Bewertung |
|---|---|
| **Q-A eigene Vormerkung `pendingUpdates`** (IDB-Schlüssel neben `pendingCreates`, Modul `store/pendingUpdates.ts` im selben Muster: `sub`, `locked`, Lesefehler werfen) | `pendingIds` bleibt „Server hat es nicht“; davon hängen `canDelete`, `markListRows`, Upload-Skip, `idbCleanup`, Ersteller-Abgleich ab. Keine dieser Stellen muss lernen, dass ein Eintrag auch „Server hat eine ältere Fassung“ heißen kann. |
| Q-B `pendingCreates` um `kind: "update"` erweitern | ein Schlüssel, eine Kette; aber jede der genannten Stellen müsste unterscheiden. Hohes Risiko, teuer erkaufte Fälle (W.37/W.38/W.41/7.1) zu brechen. |
| Q-C eine neue Warteschlange für Anlegen, Ändern, Löschen | Neuentwurf, ausdrücklich nicht gefragt. |

**Empfehlung Q-A.** Gemeinsam ist nur der Lauf: `transferPending` arbeitet in fester Reihenfolge **fällige Löschungen → Anlagen → Änderungen → Foto-Uploads**.

**Eintrag (Entwurf)**

```ts
interface PendingUpdate {
  sub: string;
  recipe: Recipe;          // vollständige Fassung, letzter Stand
  base: Recipe;            // Serverfassung beim Beginn der Bearbeitung
  baseRevision: string;    // Revision dieser Fassung (3.2)
  changeId: string;        // UUID je übertragenem Stand (Idempotenz, 3.2)
  queuedAt: number;        // Reihenfolge, Anzeige
  state?: "conflict" | "rejected" | "gone";
  server?: Recipe;         // bei conflict: aktuelle Serverfassung
  status?: number;         // bei rejected: HTTP-Status, Grund
}
```

**Regeln**
- Ein Eintrag je Rezept. Neue Bearbeitung: `recipe` ersetzen, neue `changeId`; `base`/`baseRevision` bleiben. Bei `rejected` hebt eine Bearbeitung die Markierung auf (wie `updatePending`), bei `conflict` nicht (erst auflösen).
- Reihenfolge zwischen Rezepten: nach `queuedAt`, nacheinander. Ausfall beendet den Lauf (nächster Auslöser erneut), 4xx markiert den Eintrag.
- Vor jedem PUT liest der Lauf den Eintrag erneut unter `locked` (Muster `stillOpen`). Nach der Antwort Abgleich wie `settle`: unverändert → Eintrag weg, Liste und Detail-Cache aus der Antwort; inzwischen bearbeitet → neue Basis = Antwort, Eintrag bleibt, nächster PUT (höchstens `MAX_UPDATES`).
- Zum Löschen vorgemerkt (`held`) → nicht senden; nach bestätigter Löschung Eintrag entfernen (`forgetRecipe`).
- Vorgemerkte Anlagen gehen weiter über `updatePending` (kein Eintrag in `pendingUpdates`).
- **Mehrere Tabs:** Die `locked`-Ketten gelten je Tab. Damit nicht zwei Tabs denselben Eintrag senden, läuft die Übertragung unter `navigator.locks` (`my-cookbook-transfer`, ohne Locks wie heute je Tab; Muster der Token-Erneuerung in `session.ts`). Doppeltes Senden bleibt trotzdem harmlos dank `changeId` (3.2).

**Speichern im Editor** (`saveChange`):
- gültige Sitzung → PUT mit Basis (3.2), wie heute plus Konfliktfall
- Sitzung `offline` (kein Netz, IdP nicht erreichbar, Backoff) bzw. PUT-Ausfall (Timeout, 5xx, `TypeError`) → in `pendingUpdates`, Ergebnis `local`
- `rejected` mit Netz → wie heute `failed` (401, „Bitte neu anmelden“), Entwurf bleibt; `rejected` ohne Netz zählt wie `offline` (vgl. `loginFollows`)
- `pendingUpdates` nicht schreibbar (privater Modus, Speicher voll) → `failed` mit `LocalSaveError`, Entwurf bleibt

### 3.2 Konflikte

**Erkennen (Backend)**

| Option | Bewertung |
|---|---|
| K-A Basis-`updated_at` im PUT, Abweichung → Konflikt | keine Migration. Aber: Geht die Antwort eines erfolgreichen PUT verloren (Timeout, App geschlossen), sendet die Übertragung erneut mit alter Basis und bekommt einen **Konflikt mit sich selbst**. Erkennen über den Inhalt scheitert, weil das Backend normalisiert (Lehre aus 7.1 Nacharbeit 2). `func.now()` ist zudem Transaktionsbeginn, also nicht streng monoton. |
| **K-B Revision als UUID-Spalte** `recipes.revision` (Migration 009, `server_default gen_random_uuid()`). Der PUT schickt `base_revision` und eine neue `revision` (= `changeId`). Server unter `SELECT … FOR UPDATE`: `revision == base_revision` → schreiben, `revision := changeId`; `revision == changeId` → Wiederholung, 200 mit aktuellem Stand; sonst Konflikt mit aktueller Fassung. | idempotent, keine Selbstkonflikte, eindeutig. Kosten: eine kleine Migration (eine Spalte, kein Backfill nötig). Alle anderen Schreiber (Bild übernehmen, ZIP-Import, PUT ohne Basis) setzen eine neue Zufalls-Revision. |
| K-C ganzzahlige Version | wie K-B, aber ohne Idempotenz; bräuchte zusätzlich eine Änderungs-ID. |

**Empfehlung K-B.** Rückwärtskompatibel: Ein PUT ohne `base_revision` (alte PWA-Stände, Tag-PUT) bleibt unbedingt wie heute.

**Transport:** Felder im Body (`base_revision`, `revision` in `RecipeUpdate`), Konflikt als **409** mit `detail: { code: "conflict", current: RecipeResponse }`. Alternative `If-Match`/`ETag` + 412 ist HTTP-üblicher, braucht aber zwei Werte (Basis und neue Revision) über Header und eine eigene Fehlerbehandlung im API-Client. Empfehlung Body + 409 (O4). `revision` kommt in `RecipeResponse` und `RecipeListItem`.

**Lösen (Frontend)**

| Option | Bewertung |
|---|---|
| L-A nur Sperre + Rückfrage | jeder Konflikt landet beim Nutzer, auch wenn nur ein Tag auf einem anderen Gerät dazukam (Tag-PUT ändert die Revision). |
| **L-B Drei-Wege-Abgleich je Block + Rückfrage nur bei echtem Konflikt** | aus `base`, `recipe` (lokal) und `current` (Server). Hat nur eine Seite einen Block geändert, gewinnt sie; haben beide ihn unterschiedlich geändert → Konflikt. Reine Funktion `js/recipeMerge.ts`, gut testbar. |
| L-C „Letzter gewinnt“ + Kopie der Gegenseite | keine Oberfläche, aber Rezeptliste füllt sich mit Kopien, und die Kopie ist ohne Vergleich wertlos. |

**Empfehlung L-B.** Blöcke (O6):
- **Titel**
- **Inhalt** = `sections` + `ingredients` + `steps` als ein Block: Zutaten und Schritte hängen über den Abschnittsnamen zusammen, Zeilen haben keine IDs. Feiner (Zutaten getrennt von Schritten) nur, wenn beide Seiten `sections` nicht geändert haben, sonst Konflikt.
- **Notizen**
- **Weitere Angaben:** je Feld (Zeiten, `yields`, Schwierigkeit, Quelle, Autor, Buch …)
- **Tags:** als Menge zusammenführen (hinzugefügt/entfernt beider Seiten)
- **Bildfelder** (`imageurl`): wie ein Feld; Fotos selbst siehe 3.3

Verglichen wird nach derselben Normalisierung, die der Editor beim Laden anwendet (`normalizeRecipeTimes`, `normalizeForEditor`) und auf Basis von `recipeToPayload`; leere Felder (`null`/`[]`/fehlt) gelten als gleich. Ergebnis ohne Konflikt → neuer PUT mit Basis = `current.revision`.

**Oberfläche im Konfliktfall** (`AppSheet`, Glossar beachten, Texte O11):
- Titel „„<Rezept>“ wurde inzwischen geändert“, Unterzeile „von <Name bzw. ‚einem anderen Gerät‘> am <Datum>“ (`updated_by` = eigener `sub` → „auf einem anderen Gerät“; Name nur, wenn ohne neuen Endpunkt verfügbar, sonst weglassen).
- Je Konfliktblock: beide Fassungen untereinander (am iPhone), ab 768 px nebeneinander; Auswahl „Meine“/„Server“ je Block.
- Aktionen: **Übernehmen** (gewählte Blöcke, PUT mit neuer Basis), **Meine als Kopie behalten** (Server bleibt, meine Fassung als neues Rezept „… (meine Fassung)“ über `appendRecipe`, wie Duplizieren ohne Fotos), **Meine verwerfen**.
- Erreichbar über das Kennzeichen „Konflikt“ an Karte und Rezeptkopf und beim Öffnen des Editors; die Übertragung im Hintergrund öffnet **kein** Sheet von selbst, sondern meldet per `TransferNotice` „1 Änderung braucht deine Entscheidung“ mit Knopf „Ansehen“.
- Online im Editor (409 direkt beim Speichern) öffnet dasselbe Sheet sofort; der Editor-Stand ist dann „meine“ Fassung.

**Fälle**

| Fall | Ablauf |
|---|---|
| Zweites Gerät, gleicher Nutzer | Revision weicht ab → Abgleich; meist automatisch (verschiedene Blöcke). |
| Zweiter Tab | Beide teilen `pendingUpdates` und Entwürfe (localStorage, gleicher Schlüssel; der zuletzt schreibende Tab gewinnt den Entwurf, heutiges Verhalten). Online speichert jeder Tab mit seiner Basis → der zweite bekommt 409 → Abgleich. Übertragung nur in einem Tab (`navigator.locks`). |
| Fremdbearbeitung (anderer Bearbeiter) | wie zweites Gerät; Unterzeile nennt den anderen. |
| Rezept inzwischen gelöscht | PUT 404 → `state: "gone"`, Kennzeichen „Auf dem Server gelöscht“. Sheet: **Wieder anlegen** (über `appendRecipe` mit derselben ID; der Server hat keinen Grabstein, die ID ist frei; ohne `onlyNew`, Ersteller ist dann der Nutzer) oder **Verwerfen**. Empfehlung gleiche ID (Links in „Zuletzt“, Entwürfe, Upload-Vormerkung passen weiter), O8. |
| Basis fehlt (Altentwurf vor 12.x) | Entwurf ohne Revision: Basis = `lastUpdated` des Entwurfs ist nicht verwertbar → beim ersten Speichern aktuelle Serverfassung holen und als Basis nur dann nehmen, wenn ihr `lastUpdated` dem des Entwurfs gleicht, sonst Konflikt-Sheet mit Basis = Serverfassung (jeder Unterschied gilt dann als Konflikt). |

**Basis im Editor:** Der Editor merkt sich beim Laden `revision` und die geladene Fassung (`loadedSnapshot` gibt es schon). Der Entwurf speichert beides mit (`DraftEntry.base`, `baseRevision`; Altformat ohne → Zeile oben). Achtung: `Edit.vue` setzt `recipe.lastUpdated` vor dem Speichern auf „jetzt“ (Z. 217); die Basis darf nie aus dem bearbeiteten Rezept kommen.

### 3.3 Bilder offline

- **Titelfoto wählen/entfernen, Vorlagenseiten:** unverändert über `draftImages` → beim Speichern `imageUploads`. Neu: Uploads eines Rezepts mit offenem `pendingUpdates`-Eintrag warten, bis der PUT durch ist (Skip-Menge wie bei vorgemerkten Anlagen). Damit ist der W.37-Folgepunkt „Rezept scheitert, Foto trotzdem hochgeladen“ für die Übertragung gelöst. Bei `conflict` warten sie bis zur Entscheidung; bei „Meine verwerfen“ entfallen sie mit (Rückfrage nennt das), bei „Meine als Kopie“ gehen sie an die Kopie (Upload-Vormerkung auf neue ID umschlüsseln).
- **Foto-Konflikte:** Foto-Endpunkte ändern weder `updated_at` noch (künftig) die Revision. Zwei Geräte, die beide ein Foto setzen: das zuletzt hochgeladene gewinnt. Empfehlung: so lassen (O7); ein versioniertes Foto bräuchte Vorbedingungen an `POST/DELETE /recipes/{id}/images` und wäre im Familienbetrieb überdimensioniert.
- **Anzeige:** Heute zeigt die Kopfleiste ein vorgemerktes Foto nur bis zum Neuladen (`committedPhoto`). Mit Offline-Bearbeitung wird das häufiger. Empfehlung: Ansicht, Karte und Editor zeigen ein vorgemerktes Foto aus `imageUploads` (Object-URL, freigeben beim Verlassen), „entfernt“ als Platzhalter.
- **Speichergrenzen:** 25 MB je Entwurf bleibt. Neu: `navigator.storage.persist()` einmal je Start anfragen (Ergebnis nur protokollieren), `navigator.storage.estimate()` vor dem Ablegen großer Fotos; bei < 50 MB frei Hinweis „Speicher fast voll“. Scheitert das Schreiben, gilt 7.1: Hinweis, Status „Nicht gespeichert“.
- **Bild übernehmen** (`imageurl`) bleibt offline gesperrt; das Feld `imageurl` selbst ist Teil des Rezepts und läuft durch den Abgleich.

### 3.4 Sitzung und Token offline

| Situation | Verhalten |
|---|---|
| Access-Token läuft offline ab | unkritisch, offline gibt es keine Anfragen. Beim Wiederverbinden erneuert `onOnline`/`onResume` (W.11). |
| Erneuerung beim Wiederverbinden abgelehnt (`invalid_grant`, Refresh-Token abgelaufen) | `onRejected` → Login-Redirect. `pendingUpdates`, Entwürfe und Fotos liegen in IDB/localStorage und überleben den Redirect. Nach dem Callback lädt `loadAllOnce` und überträgt. Wie lange der Refresh-Token offline gilt, hängt von der IdP-Konfiguration ab (Keycloak: Offline-Session-Idle), **unbestätigt**, im Betrieb nachsehen. |
| 401 während der Übertragung | Ausfall: Lauf endet, Eintrag bleibt, Login-Entscheidung über `onRejected` wie heute. |
| Nutzerwechsel mit offenen Änderungen | Einträge sind an `sub` gebunden (wie `pendingCreates`, W.45, `sameUser`): Der neue Nutzer sieht sie nicht, sie werden nicht übertragen, sie bleiben für den alten Nutzer. Empfehlung (O9): beim **Abmelden** mit offenen Vormerkungen (Anlagen, Änderungen, Fotos) Rückfrage „N Änderungen sind noch nicht übertragen. Trotzdem abmelden?“ (**Abmelden/Angemeldet bleiben**); Einträge bleiben in jedem Fall erhalten. |
| Kein `sub` lesbar | wie heute `NotSignedInError` bzw. `LocalSaveError` → `failed`. |

### 3.5 Rechte

| Situation | Verhalten |
|---|---|
| Offline auf `readonly` herabgestuft | Die Oberfläche kennt nur die Cache-Rolle und erlaubt Bearbeiten. Übertragung: PUT 403 → `state: "rejected"` (Kennzeichen „Vom Server abgelehnt“, Toast mit Grund), Rolle neu laden (`loadSettings`). Inhalt bleibt im Eintrag, bis der Nutzer verwirft; eine erneute Bearbeitung (nach Wiederherstellen der Rolle) hebt die Markierung auf. Empfehlung O10. |
| Rolle `pending` | `/recipes` liefert 403, Liste leer, nichts zu bearbeiten. Offene Einträge bleiben unberührt. |
| Löschrecht | unverändert (`can_delete_recipe`); Löschen geht über `scheduleDelete`, das eine offene Änderung mitnimmt. |
| 422 (Validierung, Leeren-Sperre W.40) | `rejected` mit Klartext-`detail` vom Server. |
| Rezept gelöscht | 404 → `gone`, siehe 3.2. |

### 3.6 Anzeige

- **Kennzeichen** (`LocalStatusBadge`, `store.localStatus`): neu `changed` („Geändert auf diesem Gerät“), `conflict` („Konflikt“), `gone` („Auf dem Server gelöscht“); `rejected` bleibt „Vom Server abgelehnt“. „Nur auf diesem Gerät“ bleibt den nie übertragenen Rezepten vorbehalten. Quelle wie heute IDs im Store (`changedIds`, `conflictIds` …), gesetzt beim Lesen der Vormerkung und nach jedem Lauf; keine IDB-Lesung je Karte.
- **Editor-Status** (`editStatus`): nach `local` einer Änderung „Geändert auf diesem Gerät“ statt „Gespeichert“.
- **Toast beim Speichern offline:** „Auf diesem Gerät gespeichert, wird übertragen, sobald eine Verbindung besteht.“ (heutiger `LOCAL_PENDING_TEXT` sagt „beim nächsten Online-Start“, das stimmt schon heute nicht ganz: Übertragen wird auch bei „wieder online“ und Rückkehr in den Vordergrund).
- **Nach der Übertragung** (`TransferNotice`): „2 Änderungen übertragen.“, „1 Änderung abgelehnt.“, „1 Änderung braucht deine Entscheidung.“ (Knopf „Ansehen“).
- **Glossar:** neue Begriffe in 6.6 aufnehmen (O11). Vorschlag: „auf diesem Gerät“ für lokal, „übertragen“ für den Weg zum Server, „Konflikt“ für die Entscheidung. „Freigabe“ nicht verwenden (reserviert), „Synchronisieren“ nicht in Texten.
- **Fehlerbilder:** IndexedDB fehlt oder voll → „Rezept nicht gespeichert: Speicher auf diesem Gerät nicht verfügbar. Der Entwurf bleibt erhalten.“ Detail nicht offline verfügbar → wie heute `NOT_LOADABLE_TEXT`.

### 3.7 Vollständige Fassung offline verfügbar (`listOnly`)

Offline-Bearbeitung braucht die vollständige Fassung im Detail-Cache. Heute: Prefetch aller Details nach jedem Listenabruf mit Netz, inkrementell (gleiches `lastUpdated` und „vollständig“ → übersprungen).

Schwächen und Empfehlung:
- `isComplete` prüft „eine Zutat mit Menge“ (`recipeStore.ts` Z. 827–829): Rezepte ohne Mengen oder nur mit Schritten werden bei jedem Start erneut geholt. Ersetzen durch „Detail-Eintrag mit gleicher Revision vorhanden“.
- Gelöschte Rezepte lassen `recipe:<uuid>` liegen (`forgetRecipe` löscht es nicht). In das Aufräumen (`idbCleanup`) aufnehmen: Detail-Einträge ohne Listenzeile, nur nach Liste aus der API.
- Prefetch-Abbruch (C3): bleibt best effort, holt beim nächsten Start nach. Zusätzlich holt das Öffnen der Rezeptansicht online das Detail (heute schon). Ein Kennzeichen „offline verfügbar“ je Karte ist nicht nötig.
- `storage.persist()` (3.3) schützt auch den Detail-Cache.

Die Vormerkung selbst ist immer vollständig (`setRecipe` lehnt `listOnly` ab, unverändert).

### 3.8 Backend-Änderungen

| Änderung | Migration |
|---|---|
| Spalte `recipes.revision UUID NOT NULL DEFAULT gen_random_uuid()` (Migration 009, ohne App-Import, Downgrade entfernt die Spalte) | **ja** (klein, kein Backfill: Default füllt) |
| `RecipeUpdate`: optional `base_revision`, `revision` (UUID). Mit `base_revision`: `SELECT … FOR UPDATE`, Prüfung wie K-B, 409 mit `detail.code = "conflict"` und `current`. Ohne: wie heute, neue Zufalls-Revision. Prüfung vor jeder Änderung am Objekt (wie die Leeren-Sperre W.40), vor `_auto_download_imageurl`. | — |
| `RecipeResponse` und `RecipeListItem` um `revision` | — |
| Neue Zufalls-Revision bei `POST /recipes`, `image-from-url`, ZIP-Import (`import_zip.py`), PUT ohne Basis | — |
| Foto-Endpunkte unverändert (O7) | — |
| OpenAPI: 409 unter `responses` des PUT | — |

## 4 Umsetzungspunkte

Reihenfolge 12.2 → 12.3 → 12.4 → (12.5, 12.6 parallel) → 12.8; 12.7 unabhängig, jederzeit. **12.3 nicht allein deployen:** ohne 12.4 endet jeder Konflikt nur mit „Meine übernehmen/verwerfen“ (Minimalfall in 12.3 enthalten), das ist vertretbar, aber kein Abgleich.

| ID | Inhalt | Aufwand | Abhängig | Tests |
|---|---|---|---|---|
| **12.2** | **Backend: Revision und bedingter PUT** (3.8): Migration 009, Schema, `update_recipe` mit Sperre und Idempotenz, Revision in Antworten und Liste, andere Schreiber setzen neue Revision, Rule `backend-db.md`. | M | — | DB-Tests: Migration up/down/up; PUT mit passender Basis → 200 + neue Revision; abweichend → 409 mit `current`, nichts geändert; Wiederholung mit gleicher `revision` → 200 ohne zweite Änderung; ohne Basis wie bisher; Gleichzeitigkeit zweier PUTs mit gleicher Basis (einer 409, Muster `test_admin_users.py`); `image-from-url` und Import ändern die Revision; 409 vor `_auto_download_imageurl`. |
| **12.3** | **Frontend: Vormerkung von Änderungen** (3.1): `store/pendingUpdates.ts`; `saveChange` → `local` bei Ausfall/offline mit Basis; Revision im Editor und im Entwurf; Überlagerung in Liste, Ansicht, Editor (`loadCompleteRecipe` bevorzugt den Eintrag); Übertragung in `transferPending` nach den Anlagen unter `navigator.locks`; `settle`-Muster; 404 → `gone`, 4xx → `rejected`, 409 → `conflict` mit Minimal-Sheet (Meine übernehmen / Meine verwerfen); Löschen nimmt den Eintrag mit; Kennzeichen `changed`/`conflict`/`gone`/`rejected`. | L | 12.2 | `pendingUpdates.spec.ts` (Zusammenfassen, Basis bleibt, Lesefehler werfen, fremder `sub` unsichtbar); `recipeStore.spec` (offline speichern → `local`, Liste zeigt lokale Fassung, Prefetch überschreibt nicht; Übertragung Erfolg/Ausfall/403/404/409; während des PUT bearbeitet; zum Löschen vorgemerkt → kein PUT; zweiter Tab per `vi.resetModules` mit Lock-Fake); `Edit.spec` (Status, Toast, Basis aus Snapshot statt `lastUpdated`); `useDraft.spec` (Basis im Entwurf, Altformat). |
| **12.4** | **Konflikte abgleichen** (3.2): `js/recipeMerge.ts` (Blöcke, Tags als Menge, Normalisierung), automatischer Abgleich in der Übertragung und beim Online-Speichern, Konflikt-Sheet mit Vergleich je Block, „Meine als Kopie behalten“, Wiederanlegen bei `gone`, Altentwürfe ohne Basis. | L | 12.3 | `recipeMerge.spec.ts` als Tabelle (nur lokal, nur Server, beide gleich, beide verschieden je Block; Abschnitte umbenannt; Tags; leere Felder; normalisiertes Server-Detail wie in 7.1 Nacharbeit 2); `recipeStore.spec` (automatisch zusammengeführt → PUT mit neuer Basis; echter Konflikt → `conflict`); Komponenten-Spec des Sheets (Auswahl je Block, Fokus, Texte); `Edit.spec` (409 online öffnet Sheet); Screenshot-Szenario Konflikt (iPhone hell/dunkel). |
| **12.5** | **Fotos und Anzeige**: Uploads warten auf offene Änderung bzw. Entscheidung, Umschlüsseln bei Kopie; vorgemerktes Foto in Ansicht, Karte, Editor; `storage.persist()`/`estimate()` mit Hinweis; Texte, `TransferNotice`, Glossar 6.6 und `glossary.spec.ts`. | M | 12.3 (Konfliktteil nach 12.4) | `imageUploads.spec` (Skip bei offener Änderung, Freigabe nach PUT, verworfen bei „Meine verwerfen“, Umschlüsseln); Spec der Foto-Anzeige (Object-URL freigegeben); `TransferNotice`-Spec; Glossar-Spec. |
| **12.6** | **Sitzung, Rechte, Tags offline**: Abmelde-Rückfrage mit offenen Vormerkungen; 403 → Rolle neu laden; `rejected` ohne Netz wie offline; Tags an der Karte offline als Tag-Änderung in die Vormerkung (O12: Eintrag mit nur `tags`, PUT nur mit `tags` und Basis, Abgleich nur Block Tags). | M | 12.3 | `session.spec` bzw. Profil-Spec (Rückfrage nur mit offenen Einträgen); `recipeStore.spec` (403 → `rejected`, Settings neu geladen; Tag offline → `local`, übertragen, Konflikt nur bei Tags); `RecipeCard.spec` (Tag offline bleibt mit Kennzeichen). |
| **12.7** | **Offline-Verfügbarkeit der Details** (3.7): Vollständigkeit über Revision, Detail-Einträge gelöschter Rezepte aufräumen. Kann vor 12.2 starten, nutzt dann `lastUpdated` und stellt später auf Revision um. | S | — (Revision aus 12.2 optional) | `recipeStore.spec` (Rezept ohne Mengen wird nicht erneut geholt); `idbCleanup.spec` (verwaiste Details nur nach API-Liste). |
| **12.8** | **Gerätetest iPhone (installierte PWA)**: Flugmodus bearbeiten, App schließen, Tage später öffnen; Konflikt mit zweitem Gerät; Login nach abgelaufener Sitzung mit offenen Änderungen; `storage.persisted()` protokollieren; Fotos ~5 MB. Ergebnis in Rule und Bericht. | S | 12.3–12.6 deployt | manuell, Checkliste im Auftrag |

**PoC:** Keine blockierende technische Unsicherheit. Die einzige offene Frage (hält iOS die IDB einer Home-Screen-PWA über Wochen, gewährt es `persist()`?) ändert das Konzept nicht, nur die Dringlichkeit des Hinweises; sie wird in 12.8 am Gerät geklärt. Wer es vorher wissen will: 12.7 um eine Protokollzeile von `persist()`/`persisted()` ergänzen und nach Deploy mitlesen.

## 5 Außerhalb von 12 (Folgepunkte)

- **Favoriten offline** (Befund 1.2): eigene kleine Vormerkung oder beim nächsten Laden mit Netz Differenz senden · S
- Entwürfe geräteübergreifend, Echtzeit-Zusammenarbeit: laut Auftrag nicht Teil.
- Background Sync für Chromium: nicht empfohlen (1.4).

## 6 Entscheidungen

| Nr. | Frage | Optionen | Empfehlung |
|---|---|---|---|
| **O1** | Wo liegen vorgemerkte Änderungen? | Q-A eigene `pendingUpdates` · Q-B `pendingCreates` erweitern · Q-C neue gemeinsame Warteschlange | **Q-A** (Invarianten von `pendingCreates` bleiben unberührt) |
| **O2** | Was steht in einer Vormerkung? | W-A ganzes Rezept, letzter Stand ersetzt · W-B Operationen | **W-A** mit fester Basis |
| **O3** | Woran erkennt der Server einen Konflikt? | K-A Basis-`updated_at` (keine Migration) · K-B Revision als UUID mit Idempotenz (Migration 009) · K-C Ganzzahl-Version | **K-B** (kein Selbstkonflikt nach verlorener Antwort) |
| **O4** | Wie wird die Basis übertragen? | Body-Felder + 409 · `If-Match`/`ETag` + 412 | **Body + 409** |
| **O5** | Wie wird ein Konflikt gelöst? | L-A immer fragen · L-B Abgleich je Block, nur echte Konflikte fragen · L-C letzter gewinnt + Kopie | **L-B** |
| **O6** | Wie fein sind die Blöcke? | Inhalt (Abschnitte + Zutaten + Schritte) als ein Block · Zutaten und Schritte getrennt · zeilenweise | **ein Block Inhalt**, getrennt nur bei unveränderten Abschnitten |
| **O7** | Fotos bei gleichzeitiger Änderung? | letzter Upload gewinnt · Foto-Endpunkte mit Vorbedingung | **letzter gewinnt**, Upload erst nach erfolgreichem PUT |
| **O8** | Auf dem Server gelöschtes Rezept mit offener Änderung? | Wieder anlegen mit gleicher ID · mit neuer ID · nur verwerfen | **gleiche ID** oder verwerfen, Nutzer wählt |
| **O9** | Abmelden mit offenen Vormerkungen? | still abmelden · Rückfrage · Abmelden sperren | **Rückfrage**, Einträge bleiben beim `sub` |
| **O10** | Offline herabgestuft, Änderung abgelehnt? | Eintrag verwerfen · als `rejected` behalten bis Verwerfen/erneute Bearbeitung | **behalten** |
| **O11** | Begriffe | „Geändert auf diesem Gerät“, „Konflikt“, „Auf dem Server gelöscht“, „übertragen“ · eigene Vorschläge | **Vorschlag** übernehmen, ins Glossar 6.6 |
| **O12** | Tags an der Karte offline? | weiter gesperrt (heute) · als Tag-Änderung vormerken | **vormerken** (12.6) |
| **O13** | Übertragung bei mehreren Tabs? | je Tab wie heute · `navigator.locks` über Tabs | **`navigator.locks`**, Idempotenz als zweite Absicherung |

## Quellen extern

- [caniuse: Background sync](https://caniuse.com/wf-background-sync), [web-features: Background sync](https://web-platform-dx.github.io/web-features-explorer/features/background-sync) (Safari iOS nicht unterstützt, Stand 2026-11)
- [WebKit: Updates to Storage Policy](https://webkit.org/?p=14403) (Quoten, `persist()` nach Heuristik)
