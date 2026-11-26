# Konzept Offline-Bearbeitung (12.1)

> Stand 2026-11-24 (Nacharbeit 1) · Roadmap 12 · Auftrag [12.1](../tasks/12.1-konzept-offline-bearbeitung.md) · Basis Code: `main@a5096d4` (inkl. U.22)
> Ziel: Bestehende Rezepte lassen sich ohne Netz bearbeiten und werden beim Wiederverbinden zuverlässig und ohne stilles Überschreiben übertragen. Kein Produktivcode in diesem Schritt. Entscheidungen O1–O18 am Ende.

## 1 Ist-Stand

### 1.1 Was offline schon geht

| Fall | Verhalten | Quelle |
|---|---|---|
| **Neues Rezept anlegen** | `appendRecipe` → offline, Timeout, 5xx: `local`, Eintrag in `pendingCreates` (IDB, je `sub`, Lese-/Schreibfehler werden geworfen); das Rezept kommt zusätzlich in Liste und Listen-Cache (`recipes.push` + `saveRecipes`). Übertragung nach jedem Laden mit gültiger Sitzung (Single-Flight je Tab, nacheinander, `stillOpen` vor dem POST, `settle` mit bis zu 3 nachgeschobenen PUTs, `onlyNew`, fremdes 409 → `foreign`). | `store/pendingCreates.ts` (seit W.77 dazu `createWithClientId.ts`, `pendingCreateDeletes.ts`, `createTransfer.ts`), `recipeStore.appendRecipe` (seit W.77 `store/appendRecipe.ts`), Rule `frontend.md` „Vormerkung“ |
| **Vorgemerktes Rezept bearbeiten** | `saveChange` → `updatePending` ändert nur die Vormerkung, Ergebnis `local` (kein PUT). Das ist heute die **einzige** Offline-Bearbeitung. | `store/saveRecipe.ts` Z. 55–61 |
| **Löschen** | `scheduleDelete` blendet sofort aus, Frist `dueAt` (5 s), Vormerkung `pendingDeletes` (IDB, je `sub`, plus `held` im Tab). Nach Ablauf `commitDelete` → `deleteRecipe`; Ausfall bleibt vorgemerkt, `flushDueDeletes` vor den Anlagen. Vorgemerkte Anlagen: `deleted`-Markierung bis zur Serverbestätigung, Ersteller-Abgleich per GET vor dem `DELETE`. | `store/scheduledDeletes.ts`, `store/pendingDeletes.ts`, `pendingCreates.deleteOnServer` |
| **Entwürfe** | Editor-Stand je Nutzer in localStorage `draft:<sub>:<uuid>` (2 s entprellt, `beforeunload`, Verlassen-Sheet „Als Entwurf behalten“). Überlebt Offline-Zeit, Neustart und Login-Redirect. | `composables/useDraft.ts` |
| **Fotos im Entwurf** | Foto, Entfernen, KI-Vorlagenseiten in IDB `draftImages:<sub>:<uuid>` (≤ 25 MB, `ArrayBuffer`). | `js/draftImages.ts` |
| **Foto-Uploads** | Nach `saved`/`created`/`local` in die Upload-Vormerkung `imageUploads:<sub>:<uuid>` (Schlüssel und Zugriff in `js/draftImages.ts` Z. 57–60); `uploadQueuedImages` nach der Übertragung, nur für Rezepte, die der Server hat (vorgemerkte und gelöschte übersprungen). | `store/imageUploads.ts`, `recipeStore.uploadQueuedImages` → `uploadOwnImages` in `store/transferRun.ts` (seit W.62) |
| **Aufräumen** | Verwaiste Entwurfsfotos und Upload-Vormerkungen beim Start (W.53). Upload-Vormerkungen bleiben nur, wenn das Rezept in der Liste, zum Löschen vorgemerkt oder in `pendingCreates` steht; sonst entfallen sie, wenn der Server das Rezept nicht kennt (404). | `store/idbCleanup.ts` Z. 12–22 |
| **Lesen offline** | Liste aus IDB (`recipes`, Listenzeilen ohne Inhalt → `listOnly`), Detail aus `recipe:<uuid>`, Prefetch aller Details nach jedem Listenabruf (best effort, 5 parallel, übersprungen bei gleichem `lastUpdated`). | `js/offlineCache.ts`, `prefetchRecipeDetails` in `store/recipeDetails.ts` (seit W.62) |
| **Favoriten** | Stern setzt Store und Cache sofort; API-Aufruf nur mit Sitzung, Fehler nur geloggt. Seit W.54 zusätzlich vorgemerkt (`pendingFavorites`), bis der Server ihn hat. | `recipeStore.addFavorite`/`removeFavorite`, `store/pendingFavorites.ts` |

### 1.2 Was nicht geht

- **Bestehendes Rezept offline speichern:** `saveChange` → `ensureAuth()` ≠ `valid` → `failed` mit `OfflineError` („Rezept nicht gespeichert: keine Verbindung zum Server.“). Der Entwurf bleibt, sonst nichts. Bewusst so seit W.37 („offline kein stilles lokales Speichern, 12.1“, `saveRecipe.ts` Z. 45–46, 67–68).
- **Tags an der Karte offline:** `setRecipeTags` → `failed`, Tag wird zurückgenommen.
- **Bild übernehmen** (U.22) offline gesperrt (`useOnline`).
- **Konflikte:** gibt es nicht. `PUT /recipes/{id}` (`routes/recipes.py` Z. 311–343) nimmt `recipe_name`, `data` und `tags` je einzeln optional (`RecipeUpdate`, `schemas/recipe.py` Z. 238 ff.); ein gesendetes `data` ersetzt das gespeicherte vollständig. Einzige Vorbedingung ist die Leeren-Sperre (422, wenn Zutaten und Schritte geleert würden, Z. 319–321, W.40). Eine Versionsprüfung gibt es nicht: Wer zuletzt speichert, gewinnt still. `updated_at` dient nur dem Prefetch-Vergleich und `onlyNew` (`created_at === updated_at`, 7.1).
- **Detail offline fehlt:** Bricht der Prefetch ab (W.11, Befund C3) oder wurde das Rezept nie geladen, öffnet der Editor zwar mit der Listenzeile, setzt aber `loadFailed`; Speichern ist gesperrt mit `NOT_LOADABLE_TEXT` (`useRecipeHelper.ts` Z. 183–185, `Edit.vue` Z. 175–192).
- **Befund Favoriten:** ~~Ein offline gesetzter Stern erreicht den Server nie (keine Vormerkung); beim nächsten Laden mit Netz überschreibt die Serverliste ihn.~~ **Erledigt mit W.54:** eigene Vormerkung `pendingFavorites` (letzter Zustand je Rezept und `sub`), Übertragung in `transferPending`, `loadFavorites` überlagert die Serverliste (Rule `frontend.md` „Favoriten“).
- **Mehrere Tabs:** ~~Die `locked`-Ketten von `pendingCreates` und `pendingDeletes` gelten nur je Tab. Zwei Tabs können sich beim Lesen-Ändern-Schreiben derselben Vormerkung eine Änderung überschreiben, und beide können gleichzeitig übertragen (doppelter POST endet als eigenes 409 und ist harmlos; eine verlorene Änderung nicht).~~ **Erledigt mit W.55:** Beide schreiben per `update()`-Transaktion (die `locked`-Ketten entfallen), `transferPending` läuft ganz unter dem Lock `my-cookbook-transfer` (`store/transferLock.ts`).

### 1.3 Richtigstellung „IDs vom Client“

Die ursprüngliche Roadmap-Zeile (`725e78c`, 2026-11-14) nannte „IDs vom Client (Backend vergibt heute die ID)“ als offen. **Das ist erledigt**, und zwar früher als im Auftrag angenommen:
- **W.33** (`3ac5049`, 2026-11-16): `POST /v1/recipes` nimmt optional `id`, Kollision → 409, Nil-UUID → 422 (Rule `backend-db.md` „Rezept-ID vom Client“).
- **W.33** (`2fd08f0`): Frontend `createWithClientId` schickt `recipe_uuid` als `id`.
- **7.1**: einziger Anlegeweg über `appendRecipe` mit frischer UUID (`/edit/<uuid>?neu=1`), `onlyNew`.

Der Auftrag nennt „seit W.37 bzw. 7.1“; tatsächlich seit W.33, mit 7.1 der einzige Weg. Für die Offline-Bearbeitung heißt das: Lokale ID = Server-ID, eine Bearbeitung braucht keine ID-Zuordnung.

### 1.4 Auslöser der Übertragung, iOS

- Übertragen wird in `loadAllOnce` (Start, nach Login) und `reloadIfStale` (Ereignisse `onUserLoaded`, wieder online, App im Vordergrund; `App.vue` Z. 60–71). Kein Service-Worker-Sync.
- **Background Sync gibt es in Safari/iOS nicht** (caniuse „Background sync“: Safari iOS bis 26.5 nicht unterstützt; web-features: „limited availability“). Übertragen wird also nur bei geöffneter App. Das bleibt so; Background Sync für Chromium wäre ein zweiter Weg ohne Nutzen am Hauptgerät (iPhone) und wird **nicht** vorgeschlagen.
- **Speicher:** Ob iOS den IDB-Speicher einer Home-Screen-PWA über Wochen hält, ist nicht verlässlich dokumentiert. WebKit gewährt `navigator.storage.persist()` nach Heuristik (u. a. Home-Screen-App); Berichte über gelöschte Daten gibt es. **Unbestätigt**, Gerätetest in 12.10.

## 2 Leitlinien

1. **Bestehendes bleibt:** `pendingCreates`, `pendingDeletes`, Entwürfe und Upload-Vormerkung behalten ihre Invarianten (Ersteller-Abgleich, `onlyNew`, `listOnly`-Sperre, Fristen, Single-Flight). Neu kommt eine Vormerkung für Änderungen hinzu, die demselben Muster folgt.
2. **Entwurf ≠ Vormerkung:** Entwurf = nicht gespeicherter Editor-Stand; Vormerkung = gespeichert, aber noch nicht auf dem Server. „Speichern“ offline heißt künftig: in die Vormerkung, Entwurf weg (wie heute bei `local`).
3. **Für Änderungen an Serverrezepten halten die Caches den Serverstand, die Vormerkung liegt darüber.** Liste, Detail-Cache und Prefetch schreiben für solche Rezepte nur, was der Server geliefert hat. Ansicht, Editor und Karte legen die eigene offene Änderung beim Lesen darüber. So überschreibt kein Prefetch eine lokale Änderung, und Verwerfen ist trivial. **Nicht** betroffen sind vorgemerkte Anlagen: Sie stehen weiter selbst in Liste und Listen-Cache (`appendRecipe`, seit W.77 `store/appendRecipe.ts`), weil es keinen Serverstand gibt. Dieser Weg bleibt unverändert.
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
| **Q-A eigene Vormerkung `pendingUpdates`** (IDB-Schlüssel neben `pendingCreates`, Modul `store/pendingUpdates.ts`: `sub`, Lesefehler werfen) | `pendingIds` bleibt „Server hat es nicht“; davon hängen `canDelete`, `markListRows`, Upload-Skip, `idbCleanup`, Ersteller-Abgleich ab. Keine dieser Stellen muss lernen, dass ein Eintrag auch „Server hat eine ältere Fassung“ heißen kann. |
| Q-B `pendingCreates` um `kind: "update"` erweitern | ein Schlüssel, eine Kette; aber jede der genannten Stellen müsste unterscheiden. Hohes Risiko, teuer erkaufte Fälle (W.37/W.38/W.41/7.1) zu brechen. |
| Q-C eine neue Warteschlange für Anlegen, Ändern, Löschen | Neuentwurf, ausdrücklich nicht gefragt. |

**Empfehlung Q-A.** Gemeinsam ist nur der Lauf: `transferPending` arbeitet in fester Reihenfolge **fällige Löschungen → Anlagen → Änderungen → Foto-Uploads**.

**Eintrag (Entwurf)**

```ts
interface PendingUpdate {
  sub: string;
  recipe: Recipe;           // vollständige Fassung, letzter Stand
  base: Recipe;             // Serverfassung beim Beginn der Bearbeitung
  baseRevision: string;     // Revision dieser Fassung (3.2)
  changeId: string;         // Revision, die der nächste PUT setzen soll
  sentChangeIds: string[];  // seit `base` gesendete changeIds (höchstens 5)
  queuedAt: number;         // Reihenfolge, Anzeige
  state?: "conflict" | "rejected" | "gone";
  server?: Recipe;          // bei conflict: aktuelle Serverfassung
  status?: number;          // bei rejected: HTTP-Status, Grund
}
```

**Regeln**
- Ein Eintrag je Rezept. Neue Bearbeitung: `recipe` ersetzen, neue `changeId` (die alte bleibt in `sentChangeIds`, falls sie schon gesendet wurde); `base`/`baseRevision` bleiben. Bei `rejected` hebt eine Bearbeitung die Markierung auf (wie `updatePending`), bei `conflict` nicht (erst auflösen).
- Vor dem PUT wird `changeId` in `sentChangeIds` geschrieben (persistiert), erst dann gesendet. Ergebnis siehe 3.2 „Eigene Revision im Konflikt“.
- Reihenfolge zwischen Rezepten: nach `queuedAt`, nacheinander. Ausfall beendet den Lauf (nächster Auslöser erneut), 4xx markiert den Eintrag.
- Vor jedem PUT liest der Lauf den Eintrag erneut (Muster `stillOpen`). Nach der Antwort Abgleich wie `settle`: unverändert → Eintrag weg, Liste und Detail-Cache aus der Antwort; inzwischen bearbeitet → neue Basis = Antwort (`baseRevision` = Antwort-Revision, `sentChangeIds` leer), Eintrag bleibt, nächster PUT (höchstens `MAX_UPDATES`).
- Zum Löschen vorgemerkt (`held`) → nicht senden; nach bestätigter Löschung Eintrag entfernen (`forgetRecipe`).
- Vorgemerkte Anlagen gehen weiter über `updatePending` (kein Eintrag in `pendingUpdates`).
- **Nach dem Anlegen** (`settle`-PUTs in `transferOne`, seit W.77 `store/createTransfer.ts`, und `pushUpdate` nach eigenem 409, `store/createWithClientId.ts`) gehen PUTs heute ohne Basis raus. Zwischen POST und nachgeschobenem PUT kann ein anderes Gerät bzw. ein anderer Bearbeiter das frisch angelegte Rezept ändern; der PUT überschriebe das still. Empfehlung: Revision aus der POST- bzw. GET-Antwort als `base_revision` mitschicken; ein 409 dort wird wie bei Änderungen ein `conflict`-Eintrag in `pendingUpdates` (Basis = gesendeter Stand). Fenster ist klein, Änderung auch (Teil von 12.5).

**Umgesetzt in 12.5** (Stand und Abweichungen; Details Rule `frontend.md` „Änderungen vormerken“):
- **Eintrag:** wie oben, zusätzlich `serverRevision` (bei `conflict`; „Meine übernehmen“ braucht sie als Basis, die Revision gehört nicht ans `Recipe`, O16) und `reason` (bei `rejected`: Klartext-`detail` des Servers, 3.5). Schlüssel ist `recipe.recipe_uuid` mit `sub`.
- **„Unverändert“ beim Abgleich** heißt gleiche `changeId` (jede Bearbeitung vergibt eine neue), nicht Inhaltsgleichheit wie in `pendingCreates`.
- **409 mit eigener Revision aus `sentChangeIds`:** neue Basis, die `changeId` bleibt. `current.revision == changeId` erzeugt der Server nicht (dann 200, Wiederholung); als Schutz bekäme der Eintrag dann eine neue `changeId` (sonst 422). (Nacharbeit 1: eigener Zweig „gilt als übertragen“ entfernt.)
- **Ausfall** beendet nur den Änderungsteil; Favoriten und Fotos laufen danach weiter (wie nach einem Ausfall der Anlagen).
- **403:** Die übrigen Einträge werden trotzdem gesendet (jeder 403 markiert seinen Eintrag); die Rolle lädt danach einmal `loadSettings(true)`, nicht `refreshRoleOnce` (läuft nur einmal je Seite und setzt nur die Guard-Rolle).
- **Nach dem Anlegen:** Basis des `conflict`-Eintrags ist die Antwort, gegen die der PUT ging (POST, GET bzw. voriger PUT; ihr Inhalt ist der zuvor gesendete Stand), `recipe` der aktuell vorgemerkte Stand (er kann neuer sein als der gesendete). Erst nach dem Schreiben des Eintrags verlässt er `pendingCreates`; die Liste zeigt `current`, gemeldet wird wie bisher über `updateRejected` („angelegt, letzte Änderung nicht übertragen“). Jede Antwort trägt eine Revision (Pflichtfeld), der PUT geht immer bedingt raus (Nacharbeit 1). **Halbe Übergabe** (Abbruch nach dem Schreiben des `conflict`-Eintrags): Der nächste Lauf sendet nicht erneut, sondern schließt die Übergabe ab; ein erneuter Anlage-Lauf hielte das Rezept für die eigene Wiederholung und überschriebe die fremde Änderung per PUT gegen die GET-Revision still.
- **Store-Zustand** (`updateIds` o. Ä.) war für die Übertragung nicht nötig und kommt mit 12.6.
- **Aufräumen** (PO 2026-11-24, Nacharbeit 1): Verwaiste Einträge (Rezept auf dem Server unbekannt, nach `isOrphan`) werden `gone`, nie gelöscht; der Inhalt bleibt, 12.6 zeigt „Auf dem Server gelöscht“ mit Wieder anlegen/Verwerfen.
- **Offene Frage (nicht umgesetzt):** Nach verlorener POST-Antwort dient das GET als Basis des nachgeschobenen PUT. Das schützt nur gegen Änderungen nach dem GET; eine fremde Änderung zwischen POST und GET übernimmt der PUT still. `existing.updated_by` ≠ eigener `sub` wäre ein Anzeichen dafür (dann `conflict` statt PUT).

**Umgesetzt in 12.6** (Details Rule `frontend.md` „Offline speichern“):
- **Offener Eintrag gilt:** Jede Bearbeitung eines Rezepts mit offenem Eintrag (auch online, auch Tags an einer überlagerten Karte) ändert nur den Eintrag, ohne PUT; mit Sitzung stößt der Store gleich die Übertragung an. Der Editor lädt die Fassung des Eintrags mit dessen `changeId` als Revision (Basis, falls der Eintrag inzwischen übertragen ist).
- **Vorgemerkt wird** nur mit Basis-Revision und vollständigem Rezept; Basis ohne Revision (O17) und Listenzeilen bleiben offline `failed` wie bisher. Basisfassung aus dem Editor, sonst Detail-Cache.
- **401** während des PUT: mit `loginFollows` `failed` (wie beim Anlegen), sonst vorgemerkt.
- **Offene Frage aus 12.5 umgesetzt:** Nach verlorener POST-Antwort mit fremdem `updated_by` im GET entsteht ein `conflict`-Eintrag (Basis = GET) statt des PUT; ohne `updated_by` wie bisher. **Bewusst offen:** Hat derselbe Nutzer zwischen POST und GET auf einem anderen Gerät gespeichert, ist `updated_by` der eigene `sub`; der PUT gegen die GET-Revision überschreibt diese Änderung weiter still (Fenster klein, gewollt, kein Geräte-Kennzeichen am Server).
- **Nacharbeit 1:** Single-Flight mit Nachlauf für `transferPending` je Tab; Basis unbekannt (`baseUnknown`) statt eigener Fassung als Basis; „Wieder anlegen“ verwirft keinen beim Anlegen entstandenen Konflikt; Aufräumen markiert verwaiste Einträge wieder `gone` (IDs aus der API-Liste); Kurztexte an der Karte.
- **Store-Zustand** `updateStates` (ID → Zustand, Grund) statt getrennter ID-Listen.
**Mehrere Tabs** (O13):
- **Schreiben** auf `pendingUpdates` je Eintrag über eine IDB-readwrite-Transaktion (`idb-keyval` `update()`: Lesen und Schreiben in einer Transaktion; IndexedDB führt readwrite-Transaktionen mit überlappendem Bereich auch über Verbindungen verschiedener Tabs nacheinander aus). Die Änderungsfunktion muss dafür synchron sein (keine `await` dazwischen). Die `locked`-Kette je Tab entfällt damit für dieses Modul.
- **Übertragung** `transferPending` läuft **ganz** (Löschungen, Anlagen, Änderungen, Uploads) unter einem exklusiven `navigator.locks`-Lock `my-cookbook-transfer`. Wartet ein Tab auf den Lock, überspringt er den Lauf (`ifAvailable: true`): Der laufende Tab erledigt ihn, der nächste Auslöser versucht es erneut. Ohne Locks (alte Browser, happy-dom) wie heute je Tab. Muster der Token-Erneuerung in `session.ts`. **Der Lock stammt aus W.55** (`store/transferLock.ts`, `withTransferLock`; Store: `transferPendingLocked`, Ablauf seit W.62 in `runTransfer`, `store/transferRun.ts`). 12.5 hängt die Änderungen in `runTransfer` zwischen Anlagen und Favoriten ein (Rückrufe über `TransferHost`), statt einen eigenen Lock zu bauen.
- Doppeltes Senden bleibt zusätzlich harmlos dank `changeId`/`sentChangeIds` (3.2).
- **Umgesetzt (12.5):** `runTransfer` ruft die Änderungen über `TransferHost.transferUpdates` nach den Anlagen und vor den Favoriten auf.
- `pendingCreates`/`pendingDeletes`: Der Lock über den ganzen Lauf behebt das doppelte Übertragen dort mit. Ihre Schreibzugriffe laufen seit W.55 ebenfalls über `update()` (`updatePendingCreates` bzw. `change` in `pendingDeletes.ts`), die `locked`-Ketten sind entfallen.

**Speichern im Editor** (`saveChange`):
- gültige Sitzung → PUT mit Basis (3.2), wie heute plus Konfliktfall
- Sitzung `offline` (kein Netz, IdP nicht erreichbar, Backoff) bzw. PUT-Ausfall (Timeout, 5xx, `TypeError`) → in `pendingUpdates`, Ergebnis `local`. Ging ein PUT schon raus (Timeout, Netzabbruch), übernimmt der Eintrag **dieselbe** `changeId` in `sentChangeIds`: Kam der PUT an, erkennt die Übertragung das (3.2).
- `rejected` mit Netz → wie heute `failed` (401, „Bitte neu anmelden“), Entwurf bleibt; `rejected` ohne Netz zählt wie `offline` (vgl. `loginFollows`)
- `pendingUpdates` nicht schreibbar (privater Modus, Speicher voll) → `failed` mit `LocalSaveError`, Entwurf bleibt

### 3.2 Konflikte

**Erkennen (Backend)**

| Option | Bewertung |
|---|---|
| K-A Basis-`updated_at` im PUT, Abweichung → Konflikt | keine Migration. Aber: Geht die Antwort eines erfolgreichen PUT verloren (Timeout, App geschlossen), sendet die Übertragung erneut mit alter Basis und bekommt einen **Konflikt mit sich selbst**. Erkennen über den Inhalt scheitert, weil das Backend normalisiert (Lehre aus 7.1 Nacharbeit 2). `func.now()` ist zudem Transaktionsbeginn, also nicht streng monoton. |
| **K-B Revision als UUID-Spalte** `recipes.revision` (Migration 009, `server_default gen_random_uuid()`). Der PUT schickt `base_revision` und eine neue `revision` (= `changeId`). Server unter `SELECT … FOR NO KEY UPDATE` bis zum Commit (umgesetzt 12.2; lässt FK-Einfügungen wie Favoriten durch, hält die Zeile aber auch während eines Bild-Downloads): `revision == base_revision` → schreiben, `revision := changeId`; `revision == changeId` → Wiederholung, 200 mit aktuellem Stand; sonst 409 mit aktueller Fassung. | erkennt Wiederholungen eindeutig; zusammen mit `sentChangeIds` im Client (unten) auch nach verlorener Antwort **und** Weiterbearbeitung kein Selbstkonflikt. Kosten: eine kleine Migration (eine Spalte, kein Backfill nötig) und die Pflicht, dass jeder Schreiber die Revision erneuert (unten). |
| K-C ganzzahlige Version | wie K-B, aber ohne Erkennen eigener Stände; bräuchte zusätzlich eine Änderungs-ID. |

**Empfehlung K-B.** Rückwärtskompatibel: Ein PUT ohne `base_revision` (alte PWA-Stände) bleibt unbedingt wie heute, setzt aber eine neue Revision.

**Eigene Revision im Konflikt** (Nacharbeit, Befund 1): Die Idempotenz im Server greift nur, wenn derselbe Stand erneut gesendet wird. Ablauf mit Lücke: PUT mit `changeId` c1 kommt an, Antwort geht verloren; der Nutzer bearbeitet weiter (neue `changeId` c2, Basis unverändert b0); der nächste PUT sendet `base_revision` b0, `revision` c2; der Server steht auf c1 → 409. Ohne Gegenmaßnahme wäre das ein voller Konflikt gegen die eigene Fassung. Regel im Client:
- 409 mit `current.revision` ∈ `sentChangeIds` → kein Konflikt. Der Server hat einen eigenen früheren Stand. `current` wird Basis (`base`, `baseRevision`), `sentChangeIds` leer, und der aktuelle Stand geht sofort erneut raus. Er enthält die frühere Fassung samt Weiterbearbeitung, ist also ohne Abgleich richtig.
- Ebenso `current.revision == changeId` (Antwort auf genau diesen PUT verloren, Server meldet bei Wiederholung 200, siehe oben).
- Hat zwischen c1 und dem erneuten PUT ein anderer geschrieben, steht der Server auf einer fremden Revision → echter Konflikt, Abgleich mit Basis b0. Die Basis ist dann älter als der eigene schon übertragene Stand c1, der Abgleich zeigt eigene Änderungen also eventuell doppelt als „meine“. Das ist korrekt, weil sie inhaltlich beide gelten.
- Test in 12.5: PUT c1 kommt an, Antwort verloren, Bearbeitung, Lauf → genau ein PUT mit Basis c1, kein `conflict`; Variante mit Online-Timeout im Editor → Vormerkung mit derselben `changeId`.

**Wer die Revision erneuert** (Befund 2): Jeder Schreibzugriff auf Rezeptinhalt, Tags oder Bildfelder muss eine neue Revision setzen, sonst überschreibt ein PUT mit (dann scheinbar aktueller) Basis die Änderung still. Bestand der Schreiber:

| Schreiber | Ändert | Quelle |
|---|---|---|
| `POST /recipes` | Zeile neu | `routes/recipes.py` Z. 238 ff. |
| `PUT /recipes/{id}` (mit/ohne Basis, auch nur `tags`) | Zeile, Tags | Z. 298–343 |
| `POST /recipes/{id}/image-from-url` | `imageurl`, Foto | Z. 351–387 |
| `POST /recipes/{id}/tags` | nur Tag-Tabelle (`sync_tags`), Rezeptzeile unberührt, `updated_at` bleibt | Z. 417–426 |
| `POST /admin/migrate-images` | leert `imageurl` über `adopt_linked_image`, ohne `updated_at` | `routes/admin_images.py` Z. 59–88 |
| `POST /admin/strip-image-ids` | entfernt `first_image_id` aus `data` | `admin_images.py` Z. 139–157 |
| ZIP-Import (Überschreiben) | Zeile, Tags | `services/import_zip.py` (Z. 297) |
| Datenmigrationen (z. B. 008) | `data` | `alembic/versions/` |

Ohne neue Revision bei `migrate-images` schickte ein späterer PUT mit Basis die alte `imageurl` zurück, `adopt_linked_image_on_save` lüde das Bild erneut (Doppelfoto).

| Option | Bewertung |
|---|---|
| R-A Liste pflegen, jeder Endpunkt setzt `revision` selbst | einfach, aber jeder neue Schreiber kann es vergessen. |
| **R-B zentral:** SQLAlchemy-Ereignis `before_update` auf `Recipe` setzt eine neue Zufalls-Revision, außer der PUT hat `revision` ausdrücklich gesetzt (Merker am Objekt, `pin_revision`/`unpin_revision`; gilt bis Transaktionsende, nicht nur für einen Flush, weil Bildübernahme und `sync_tags` nachflushen). `sync_tags` erneuert die Revision der Rezeptzeile selbst (lädt bzw. aktualisiert die Zeile), weil Tags in einer eigenen Tabelle liegen und `before_update` dort nicht greift. | deckt alle ORM-Schreiber ab, auch künftige. Grenzen: Core-`update()`-Anweisungen und Migrationen umgehen ORM-Ereignisse → Regel in `backend-db.md`: Datenmigrationen auf `recipes.data` setzen `revision = gen_random_uuid()` mit. Foto-Endpunkte (`/images`) ändern die Rezeptzeile nicht und bleiben bewusst ohne neue Revision (O7). |

**Empfehlung R-B** (O14), mit einem Wächtertest: Jeder der oben genannten Endpunkte erneuert die Revision.

**Transport:** Felder im Body (`base_revision`, `revision` in `RecipeUpdate`), Konflikt als **409** mit `detail: { code: "conflict", current: RecipeResponse }`. Alternative `If-Match`/`ETag` + 412 ist HTTP-üblicher, braucht aber zwei Werte (Basis und neue Revision) über Header. Empfehlung Body + 409 (O4). `revision` kommt in `RecipeResponse` und `RecipeListItem`. Umgesetzt (12.2): `base_revision` ohne `revision` sowie `revision == base_revision` → 422; `revision` ohne `base_revision` wird ignoriert (Server vergibt eine neue).
- **API-Client:** `ApiError.detail` ist heute der rohe Antworttext (`api/client.ts` Z. 111–116). Für 409 braucht es ein geparstes `detail` (JSON, wenn `Content-Type` JSON ist; sonst Text wie bisher) bzw. eine eigene `ConflictError` mit `current`. `apiDetail`/`saveFailedMessage` müssen ein Objekt-`detail` vertragen. Teil von 12.4.
- **Nicht ins JSONB:** `recipeToPayload` packt alle übrigen Felder per `...rest` in `data` (`js/recipeMapping.ts` Z. 84–104), und `RecipeData` nimmt unbekannte Felder an (`extra: "allow"`). `revision` muss dort wie `first_image_id`, `lastUpdated`, `created_by` ausgeschlossen werden. Im Frontend liegt die Revision deshalb **nicht** am `Recipe`-Objekt des Editors, sondern daneben (Editor-Zustand, Vormerkung `baseRevision`, Detail-Cache-Hülle bzw. eigenes Feld, das `recipeToPayload` ausschließt). Test in 12.4: Nutzlast enthält kein `revision`; Backend-Test: `revision` in `data` wird nicht gespeichert (zusätzlich im Schema verwerfen, Muster wie `first_image_id`, das `strip-image-ids` nachträglich bereinigen musste).

**Lösen (Frontend)**

| Option | Bewertung |
|---|---|
| L-A nur Sperre + Rückfrage | jeder Konflikt landet beim Nutzer, auch wenn nur ein Tag auf einem anderen Gerät dazukam. |
| **L-B Drei-Wege-Abgleich je Block + Rückfrage nur bei echtem Konflikt** | aus `base`, `recipe` (lokal) und `current` (Server). Hat nur eine Seite einen Block geändert, gewinnt sie; haben beide ihn unterschiedlich geändert → Konflikt. Reine Funktion `js/recipeMerge.ts`, gut testbar. |
| L-C „Letzter gewinnt“ + Kopie der Gegenseite | keine Oberfläche, aber Rezeptliste füllt sich mit Kopien, und die Kopie ist ohne Vergleich wertlos. |

**Empfehlung L-B**, in zwei Stufen: Stufe 1 (12.4) ist L-A mit Minimal-Sheet, ab 12.7 L-B. Blöcke (O6):
- **Titel**
- **Inhalt** = `sections` + `ingredients` + `steps` als ein Block: Zutaten und Schritte hängen über den Abschnittsnamen zusammen, Zeilen haben keine IDs. Feiner (Zutaten getrennt von Schritten) nur, wenn beide Seiten `sections` nicht geändert haben, sonst Konflikt.
- **Notizen**
- **Weitere Angaben:** je Feld (Zeiten, `yields`, Schwierigkeit, Quelle, Autor, Buch …)
- **Tags:** als Menge zusammenführen (hinzugefügt/entfernt beider Seiten)
- **Bildfelder** (`imageurl`): wie ein Feld; Fotos selbst siehe 3.3

Verglichen wird nach derselben Normalisierung, die der Editor beim Laden anwendet (`normalizeRecipeTimes`, `normalizeForEditor`) und auf Basis von `recipeToPayload`; leere Felder (`null`/`[]`/fehlt) gelten als gleich. Ergebnis ohne Konflikt → neuer PUT mit Basis = `current.revision`.

**Oberfläche im Konfliktfall** (`AppSheet`, Glossar beachten, Texte O11):
- **Minimal-Sheet** (ab 12.4): „„<Rezept>“ wurde inzwischen geändert“, Aktionen **Meine übernehmen** (PUT mit Basis = `current.revision`, überschreibt bewusst), **Meine verwerfen**, Abbrechen (bleibt `conflict`). Kein stilles Überschreiben, nur ohne Vergleich.
- **Voll-Sheet** (ab 12.7): Unterzeile „von <Name bzw. ‚einem anderen Gerät‘> am <Datum>“ (`updated_by` = eigener `sub` → „auf einem anderen Gerät“; Name nur, wenn ohne neuen Endpunkt verfügbar, sonst weglassen). Je Konfliktblock beide Fassungen untereinander (am iPhone), ab 768 px nebeneinander; Auswahl „Meine“/„Server“ je Block. Aktionen **Übernehmen** (gewählte Blöcke), **Meine als Kopie behalten** (Server bleibt, meine Fassung als neues Rezept „… (meine Fassung)“ über `appendRecipe`), **Meine verwerfen**.
- Erreichbar über das Kennzeichen „Konflikt“ an Karte und Rezeptkopf und beim Öffnen des Editors; die Übertragung im Hintergrund öffnet **kein** Sheet von selbst, sondern meldet per `TransferNotice` „1 Änderung braucht deine Entscheidung“ mit Knopf „Ansehen“.
- Online im Editor (409 direkt beim Speichern) öffnet dasselbe Sheet sofort; der Editor-Stand ist dann „meine“ Fassung.

**Fälle**

| Fall | Ablauf |
|---|---|
| Zweites Gerät, gleicher Nutzer | Revision weicht ab → Abgleich; meist automatisch (verschiedene Blöcke). |
| Zweiter Tab | Beide teilen `pendingUpdates` und Entwürfe (localStorage, gleicher Schlüssel; der zuletzt schreibende Tab gewinnt den Entwurf, heutiges Verhalten). Online speichert jeder Tab mit seiner Basis → der zweite bekommt 409 → Abgleich. Übertragung nur in einem Tab (`navigator.locks`). |
| Fremdbearbeitung (anderer Bearbeiter) | wie zweites Gerät; Unterzeile nennt den anderen. |
| Eigener früherer Stand auf dem Server (verlorene Antwort) | `current.revision` ∈ `sentChangeIds` → kein Konflikt (oben). |
| Rezept inzwischen gelöscht | PUT 404 → `state: "gone"`, Kennzeichen „Auf dem Server gelöscht“. Sheet: **Wieder anlegen** (über `appendRecipe` mit derselben ID; der Server hat keinen Grabstein, die ID ist frei; ohne `onlyNew`, Ersteller ist dann der Nutzer) oder **Verwerfen**. Empfehlung gleiche ID (Links in „Zuletzt“, Entwürfe, Upload-Vormerkung passen weiter), O8. |
| Basis ohne Revision (Altentwurf vor 12.4, Detail-Cache-Eintrag vor 12.3) | siehe „Basis ohne Revision“ unten. |

**Basis im Editor und im Entwurf** (O15):
- Der Editor merkt sich beim Laden die Revision und die geladene Fassung (`loadedSnapshot` gibt es schon). Die Revision liegt neben dem Rezept, nicht darin (siehe „Nicht ins JSONB“).
- **Fehler heute:** `Edit.vue` Z. 217 setzt `recipe.lastUpdated` am **lebenden** `current_recipe`, aus dem auch der Entwurf geschrieben wird (`useDraft(idRef, current_recipe, …)`, Z. 109). Nach einem gescheiterten Speichern steht im Entwurf also „jetzt“ statt des Serverstands. Fix in 12.4: Zeitstempel nur an der gesendeten Kopie setzen.
- **Wo liegt die Basis?** Die vollständige Basisfassung im localStorage-Entwurf verdoppelte dessen Größe (Quote ~5 MB je Origin, alle Entwürfe zusammen).

| Option | Bewertung |
|---|---|
| E-A Basis im Entwurf (localStorage) | einfach, ein Schlüssel; Größe ×2, Quote knapp bei vielen oder großen Entwürfen. |
| **E-B Entwurf trägt nur `baseRevision`; die Basisfassung liegt in IDB `draftBase:<sub>:<uuid>`** (neben `draftImages`, gleicher Lebenszyklus: geschrieben beim ersten Entwurf, gelöscht mit dem Entwurf, verwaist → `idbCleanup`) | localStorage bleibt klein; IDB hat Platz. Ein zweiter Speicherort, aber im vorhandenen Muster. Fehlt die IDB-Basis (privater Modus), gilt „Basis ohne Revision“. |
| E-C nur `baseRevision`, Basis aus dem Detail-Cache | kein neuer Schlüssel, aber der Prefetch überschreibt den Detail-Cache mit neueren Fassungen; die Basis wäre dann weg, gerade im Konfliktfall. |

**Empfehlung E-B.**

**Basis ohne Revision** (O17): Altentwürfe vor 12.4 haben keine Revision, ihr `lastUpdated` ist wegen des Fehlers oben unzuverlässig (nach einem gescheiterten Speichern „jetzt“). Detail-Cache-Einträge vor 12.3 tragen ebenfalls keine Revision. Regel:
- Detail-Cache: 12.3 holt jeden Detail-Eintrag ohne Revision beim nächsten Laden mit Netz neu (Prefetch prüft Revision statt `lastUpdated`). Danach entsteht offline keine Basis ohne Revision mehr, außer das Rezept war seit 12.3 nie online geladen.
- Altentwurf bzw. Basis ohne Revision beim Speichern: aktuelle Serverfassung holen und als Basis den Detail-Cache-Eintrag nehmen, falls vorhanden (wahrscheinlichster Ausgangsstand), sonst die Serverfassung. Mit Cache-Basis Drei-Wege-Abgleich wie oben, aber **ohne automatisches Übernehmen**: Jeder Block, in dem Server und Cache-Basis abweichen, gilt als Konflikt (die Basis ist unsicher). Ohne Cache-Basis zeigt das Sheet jeden abweichenden Block als Konflikt. Bis 12.7 (nur Minimal-Sheet) heißt das: bei jeder Abweichung Rückfrage „Meine übernehmen/verwerfen“.
- Betrifft nur Entwürfe, die vor dem Deploy angelegt wurden; der Fall läuft aus.

**Umgesetzt in 12.4** (Stand und Abweichungen; Details Rule `frontend.md` „Bedingtes Speichern und Konflikt“, „Basis im Editor“):
- **`ApiError.detail`** ist bei JSON-Antworten der ganze geparste Body (nicht nur dessen `detail`), sonst Text; den Klartext liest `serverDetail`. `ConflictError` erweitert `ApiError` (409), `current` ist ein `RecipeDetail` samt Revision.
- **Basis ohne Revision** prüft bis 12.7 den Inhalt der Serverfassung gegen den Editor-Stand (`sameRecipeContent`, ohne `nutrition`, leere Werte gleich), nicht gegen eine Cache-Basis: gleich → PUT mit der Server-Revision, sonst Minimal-Sheet ohne PUT. Die Cache-Basis kommt mit dem Abgleich je Block (12.7).
- **Minimal-Sheet** über `useConfirm().choose` (Action-Sheet auf `AppSheet`), damit es sich in die Reihe der Rückfragen stellt; Titel mit dem Namen im Editor. „Meine verwerfen“ verwirft auch die Entwurfsfotos. Das Sheet öffnet erst nach dem Speichern, aus dem Verlassen-Sheet bricht die Navigation vorher ab.
- **Liste:** Die Revision je Listenzeile liegt in `store.listRevisions` (nur im Speicher); Zeilen aus dem Cache haben keine, ihr Tag-PUT geht ohne Basis. Ein 409 übernimmt die Serverfassung in Liste und Detail-Cache; „Bild übernehmen“ und Nährwerte gleichen Zeile und Revision ebenso an.
- **Bild übernehmen** im Editor reicht die neue Revision mit `adopted` weiter, sonst wäre das nächste Speichern ein Konflikt mit sich selbst (Foto-Endpunkte bleiben ohne neue Revision, O7).
- **`sent`** (eigene Revisionen seit der Basis) lebt nur im Editor; Speichern endet nach höchstens 3 PUTs (dann Meldung, kein Sheet). Der Client schickt nie dieselbe `revision` zweimal: Die 200-Idempotenz des Servers bleibt ungenutzt, eine verlorene Antwort kostet einen 409 und einen zweiten Schreibvorgang (bewusst; 12.5 nutzt `sentChangeIds`).
- **Nacharbeit 1:** Vollständige Listenzeilen ohne Listen-Revision laden ihre Basis über API bzw. Detail-Cache (sonst fragte das Sheet ohne fremde Änderung); Tags zählen im Vergleich als Menge; bei Basis ohne Revision eigener Sheet-Text („Stand auf dem Server weicht ab“); ein vorhandener Entwurf zieht jede neue Basis nach.

**Umgesetzt in 12.6** (Minimal-Sheet für vorgemerkte Änderungen, `composables/useLocalChange.ts`):
- **Liste zeigt bei `conflict` die eigene Fassung** mit Kennzeichen „Konflikt“, nicht mehr den Server (12.5 zeigte `current`); die Serverfassung liegt im Eintrag und im Detail-Cache. Das gilt auch für den Konflikt nach dem Anlegen; die Meldung „angelegt, letzte Änderung nicht übertragen“ nennt dann die ausstehende Entscheidung.
- **Meine als Kopie behalten** (Ersatz für 12.7): neue ID, Titel „<Titel> (meine Fassung)“, `appendRecipe` mit `onlyNew`; Upload-Vormerkung, Entwurfsfotos und ein Entwurf gehen an die Kopie (der Entwurf mit der Revision der Kopie als Basis, damit er nicht als „Stand weicht ab“ fragt); Entwurf und `draftBase:` des alten Rezepts entfallen. Im Editor führt die Wahl zur Ansicht der Kopie.
- **`rejected`:** Das Kennzeichen zeigt den Grund und öffnet ein Sheet nur mit „Meine verwerfen“; eine Bearbeitung hebt die Markierung auf.
- **Meine verwerfen** zeigt bei `changed`/`rejected` den Detail-Cache (neuester bekannter Serverstand), sonst `base`; bei `conflict` die Serverfassung des Eintrags.
- **Kennzeichen als Knopf** an der Karte unter dem Stern (ein Knopf im Link ist nicht zulässig), nur für Bearbeiter; „Nur auf diesem Gerät“ und „Geändert auf diesem Gerät“ bleiben Text im Link.
### 3.3 Bilder offline

- **Titelfoto wählen/entfernen, Vorlagenseiten:** unverändert über `draftImages` → beim Speichern `imageUploads`. Neu: Uploads eines Rezepts mit offenem `pendingUpdates`-Eintrag warten, bis der PUT durch ist (Skip-Menge wie bei vorgemerkten Anlagen). Damit ist der W.37-Folgepunkt „Rezept scheitert, Foto trotzdem hochgeladen“ für die Übertragung gelöst. Bei `conflict` und `gone` warten sie bis zur Entscheidung; bei „Meine verwerfen“ entfallen sie mit (Rückfrage nennt das), bei „Meine als Kopie“ gehen sie an die Kopie (Upload-Vormerkung auf neue ID umschlüsseln). Die Skip-Regel kommt mit der Aktivierung (12.6), sonst lädt die erste Offline-Änderung ein Foto vor ihrem PUT hoch.
- **Aufräumen** (Befund 3): `idbCleanup` löscht heute Upload-Vormerkungen von Rezepten, die weder in der Liste noch zum Löschen vorgemerkt noch in `pendingCreates` stehen und die der Server per 404 nicht kennt (`idbCleanup.ts` Z. 12–22). Genau das ist ein `gone`-Eintrag vor „Wieder anlegen“. Bleibe-Regel erweitern: Upload-Vormerkung bleibt, solange `pendingUpdates` einen Eintrag (auch `conflict`, `gone`, `rejected`) für das Rezept hat; Lesereihenfolge Upload-Vormerkungen → `pendingCreates` → `pendingUpdates` → Liste. Ebenso `draftBase:` und `draftImages:` (bleiben mit Entwurf bzw. Vormerkung). Teil von 12.5, Test in `idbCleanup.spec`.
- **Foto-Konflikte:** Foto-Endpunkte ändern weder `updated_at` noch die Revision. Zwei Geräte, die beide ein Foto setzen: das zuletzt hochgeladene gewinnt. Empfehlung: so lassen (O7); ein versioniertes Foto bräuchte Vorbedingungen an `POST/DELETE /recipes/{id}/images` und wäre im Familienbetrieb überdimensioniert.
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

Offline-Bearbeitung braucht die vollständige Fassung im Detail-Cache. Heute: Prefetch aller Details nach jedem Listenabruf mit Netz, inkrementell (bis 12.3: gleiches `lastUpdated` und „vollständig“ → übersprungen; seit 12.3: gleiche Revision → übersprungen).

Schwächen und Empfehlung:
- ✓ **Erledigt in 12.3:** `isComplete` prüfte „eine Zutat mit Menge“ (`prefetchRecipeDetails` in `store/recipeDetails.ts`, seit W.62): Rezepte ohne Mengen oder nur mit Schritten wurden bei jedem Start erneut geholt. Ersetzt durch „Detail-Eintrag mit gleicher Revision vorhanden“ (Revision der Listenzeile direkt aus der API-Liste). Einträge ohne Revision (Altformat vor 12.3, der einzige Weg zu solchen Einträgen) gelten als veraltet und werden neu geholt; das ist Voraussetzung für 3.2 „Basis ohne Revision“.
- ✓ **Erledigt in 12.3:** Gelöschte Rezepte ließen `recipe:<uuid>` liegen (`forgetRecipe` löscht es weiterhin nicht). `idbCleanup` räumt Detail-Einträge auf: nur nach Liste aus der API, nach `isOrphan` (Liste, Löschung, Vormerkung, Server-404); Entwurf, Entwurfsfotos und Upload-Vormerkung gleich welches Nutzers halten das Detail. Eine eigene Vormerkung mit `deleted` (lokal angelegt und wieder gelöscht) hält es bewusst nicht: Ein nie übertragenes Rezept braucht keine Basis.
- Foto-Endpunkte erneuern die Revision nicht (O7): `first_image_id` im Detail-Cache kann nach Foto-Upload bzw. -Löschen auf einem anderen Gerät veralten, bis eine andere Änderung die Revision erneuert. Vor 12.3 frischte der `isComplete`-Effekt Rezepte ohne Mengen zufällig auf. Offen, siehe Bericht 12.3.
- Prefetch-Abbruch (C3): bleibt best effort, holt beim nächsten Start nach. Zusätzlich holt das Öffnen der Rezeptansicht online das Detail einer Listenzeile (`loadCompleteRecipe`, heute schon). Ein Kennzeichen „offline verfügbar“ je Karte ist nicht nötig.
- Die Revision im Detail-Cache liegt neben dem Rezept, siehe 3.2 „Nicht ins JSONB“. **Festgelegt in 12.3:** Hülle `{ recipe, revision }` unter `recipe:<uuid>` (`RecipeDetailEntry` in `js/offlineCache.ts`). Ein eigenes Feld am `Recipe` hätte jeder Kopie (Editor, Vormerkung, Entwurf) die Revision mitgegeben und O16 verletzt; die Hülle lässt das `Recipe` frei. Altformat (nacktes `Recipe`) gilt als ohne Revision.
- `storage.persist()` (3.3) schützt auch den Detail-Cache.

Die Vormerkung selbst ist immer vollständig (`setRecipe` lehnt `listOnly` ab, unverändert).

**Tags an der Karte offline** (O12, Befund 10): Die Karte kennt nur die Listenzeile, eine Vormerkung nach W-A braucht die vollständige Fassung.

| Option | Bewertung |
|---|---|
| T-A eigener Eintragstyp „nur Tags“ | widerspricht W-A, braucht eigenen Übertragungs- und Abgleichszweig; spätere Vollbearbeitung müsste zwei Eintragsarten zusammenführen. |
| **T-B vollständige Fassung aus Vormerkung bzw. Detail-Cache holen, Tags setzen, als normalen W-A-Eintrag vormerken** (Basis = Detail-Cache-Fassung mit Revision). Ohne vollständige Fassung offline → `failed` wie heute. Online bleibt der Tag-PUT ohne `data`, aber mit Basis. | ein Eintragstyp; eine spätere Vollbearbeitung ersetzt nur `recipe`, die Basis bleibt; der Abgleich behandelt Tags als Menge, ein Tag-Eintrag kollidiert also praktisch nie. |
| T-C weiter gesperrt | ehrlich, aber Bruch: Inhalt offline bearbeitbar, Tags an der Karte nicht. |

**Empfehlung T-B.**

### 3.8 Backend-Änderungen

| Änderung | Migration |
|---|---|
| Spalte `recipes.revision UUID NOT NULL DEFAULT gen_random_uuid()` (Migration 009, ohne App-Import, Downgrade entfernt die Spalte) | **ja** (klein, kein Backfill: Default füllt) |
| `RecipeUpdate`: optional `base_revision`, `revision` (UUID). Mit `base_revision`: `SELECT … FOR NO KEY UPDATE`, Prüfung wie K-B, 409 mit `detail.code = "conflict"` und `current`. Ohne: wie heute, neue Revision. Prüfung vor jeder Änderung am Objekt (wie die Leeren-Sperre W.40), vor `adopt_linked_image_on_save` und `sync_tags`; 422 bei `base_revision` ohne `revision` oder `revision == base_revision`. | — |
| `RecipeResponse` und `RecipeListItem` um `revision`; `revision` nie in `data` (Schema verwirft es) | — |
| Neue Revision bei allen Schreibern (3.2 Tabelle), zentral per `before_update` plus `sync_tags` (R-B) | — |
| Foto-Endpunkte unverändert (O7) | — |
| OpenAPI: 409 unter `responses` des PUT | — |
| Rule `backend-db.md`: Revision, Pflicht für Core-Updates und Datenmigrationen | — |

**Deploy und Rückweg** (Befund 14): Ein Rollback per `IMAGE_TAG` auf einen Stand vor 009 startet nicht, weil das alte Backend die neuere Alembic-Revision nicht kennt (README „Rollback“). Rückweg ohne Backup: **vor** dem Rollback im laufenden neuen Backend-Container `alembic downgrade 008_times_as_minutes` ausführen (entfernt nur die Spalte, kein Datenverlust), dann `IMAGE_TAG` setzen. Den genauen Aufruf im Container (Arbeitsverzeichnis, `uv run` ja/nein) prüft 12.2 lokal und trägt ihn in README und Bericht ein. Sonst wie dokumentiert: Backup von vor dem Update einspielen.

## 4 Umsetzungspunkte

**Zuschnitt** (Befund 15, O18): Der frühere Punkt „Vormerkung von Änderungen“ (L) ist in drei Punkte geteilt. Leitlinie: **Jeder Punkt ist für sich mergebar und deploybar** (jeder Merge auf `main` wird deployt). Die neue Vormerkung entsteht zuerst ungenutzt (12.5), aktiviert wird sie erst in 12.6, zusammen mit Überlagerung und Kennzeichen. Das Minimal-Sheet aus 12.4 genügt für den Betrieb: Es überschreibt nichts still, es fragt nur gröber als der Abgleich in 12.7. Damit ist kein Punkt an einen gemeinsamen Merge gebunden.

Reihenfolge: 12.2 → 12.3 → 12.4 → 12.5 → 12.6 → 12.7 → (12.8, 12.9 parallel) → 12.10.

| ID | Inhalt | Aufwand | Abhängig | Tests |
|---|---|---|---|---|
| **12.2** ✓ | **Backend: Revision und bedingter PUT** (erledigt 2026-11-24, d09e1d6) (3.2, 3.8): Migration 009; Schema (`base_revision`, `revision`, `revision` nie in `data`); `update_recipe` mit Sperre, Idempotenz, 409 mit `current`; Revision in Antworten und Liste; neue Revision zentral (`before_update`, `sync_tags`); Rückweg-Befehl geprüft und in README; Rule `backend-db.md`. Ohne Frontend-Änderung wirkungslos für Nutzer (PUT ohne Basis wie bisher). | M | — | DB-Tests: Migration up/down/up; PUT mit passender Basis → 200 + neue Revision; abweichend → 409 mit `current`, nichts geändert; Wiederholung mit gleicher `revision` → 200 ohne zweite Änderung; ohne Basis wie bisher, aber neue Revision; Gleichzeitigkeit zweier PUTs mit gleicher Basis (einer 409, Muster `test_admin_users.py`); Wächtertest: POST, PUT, `image-from-url`, `POST /tags`, `migrate-images`, `strip-image-ids`, ZIP-Import erneuern die Revision; 409 vor `adopt_linked_image_on_save`; `revision` in `data` wird nicht gespeichert. |
| **12.3** ✓ | **Details offline mit Revision** (erledigt 2026-11-24, Hülle `{ recipe, revision }`) (3.7): Detail-Cache trägt die Revision (neben dem Rezept); Prefetch vergleicht Revision statt `lastUpdated`, holt Einträge ohne Revision neu; `isComplete` entfällt; verwaiste Details aufräumen. | S | 12.2 | `recipeStore.spec` (Eintrag ohne Revision wird neu geholt, gleiche Revision nicht; Rezept ohne Mengen nicht bei jedem Start); `offlineCache.spec` (Revision nie im Rezept, Altformat lesbar); `idbCleanup.spec` (verwaiste Details nur nach API-Liste). |
| **12.4** ✓ | **Basis im Editor, bedingtes Speichern online** (erledigt 2026-11-24, Abweichungen in 3.2 „Umgesetzt in 12.4“): Revision im Editor-Zustand, nicht im `Recipe`; `recipeToPayload` schließt `revision` aus; API-Client mit geparstem `detail` bzw. `ConflictError`; `saveChange` online mit Basis; Minimal-Sheet bei 409 im Editor (Meine übernehmen / Meine verwerfen); Entwurf mit `baseRevision`, Basis in IDB `draftBase:` (E-B), Aufräumen; `Edit.vue` setzt `lastUpdated` nur an der gesendeten Kopie; Tag-PUT der Karte mit Basis; Altentwürfe ohne Revision nach 3.2. Wirkt sofort gegen stilles Überschreiben online (zweiter Tab, anderer Bearbeiter). | M | 12.2, 12.3 | `recipeMapping.spec` (Nutzlast ohne `revision`); `client.spec` (409 mit JSON-`detail`); `Edit.spec` (409 öffnet Sheet, „Meine übernehmen“ sendet mit `current.revision`, Basis aus Snapshot statt `lastUpdated`, `lastUpdated` am Entwurf unverändert nach `failed`); `useDraft.spec` (Revision im Entwurf, Altformat); `draftImages`/`idbCleanup.spec` (`draftBase:` mit Entwurf weg, verwaist aufgeräumt); `RecipeCard.spec` (Tag-409 → Meldung). |
| **12.5** ✓ | **Vormerkung und Übertragung von Änderungen, noch inaktiv** (erledigt 2026-11-24, Abweichungen in 3.1 „Umgesetzt in 12.5“) (3.1): `store/pendingUpdates.ts` mit `update()`-Transaktionen; Übertragung in `transferPending` nach den Anlagen; ganzer Lauf unter `navigator.locks` (`ifAvailable`); `sentChangeIds`; `settle`-Muster; Fehlerfälle 403 (`rejected`, Rolle neu laden), 404 (`gone`), 409 (`conflict` bzw. eigener Stand), 422; `held` → nicht senden, Löschen nimmt Eintrag mit; `settle`-PUTs nach dem Anlegen mit Revision aus der POST-Antwort; `idbCleanup`-Bleibe-Regel für Upload-Vormerkungen mit offenem Eintrag. `saveChange` schreibt noch nicht hinein (nur Specs und die Anlage-PUTs nutzen den Weg). | M | 12.4 | `pendingUpdates.spec.ts` (Zusammenfassen, Basis bleibt, `changeId` neu je Bearbeitung, Lesefehler werfen, fremder `sub` unsichtbar, zweiter Tab per `vi.resetModules` schreibt ohne Verlust); `recipeStore.spec` (Übertragung Erfolg/Ausfall/403/404/409/422; **verlorene Antwort + Weiterbearbeitung → genau ein PUT mit Basis c1, kein `conflict`**; während des PUT bearbeitet; zum Löschen vorgemerkt → kein PUT; zweiter Tab mit Lock-Fake überspringt; Anlage-PUT mit Basis, 409 → `conflict`); `idbCleanup.spec` (`gone` behält Upload-Vormerkung). |
| **12.6** ✓ | **Offline speichern aktivieren** (erledigt 2026-11-26, Abweichungen in 3.1/3.2 „Umgesetzt in 12.6“): `saveChange` → `local` bei offline/Ausfall (Online-Timeout behält `changeId`); Überlagerung in Liste, Ansicht, Editor (`loadCompleteRecipe` bevorzugt den Eintrag), Prefetch überschreibt nicht; Kennzeichen `changed`/`conflict`/`gone`/`rejected`; Minimal-Sheet für `conflict` und `gone` (Wieder anlegen / Verwerfen) aus Karte und Ansicht; Uploads warten auf offenen Eintrag; Texte (Toast, Editor-Status, `TransferNotice`), Glossar 6.6 und `glossary.spec.ts`; Rules `frontend.md` Speichern/Vormerkung. | M | 12.5 | `recipeStore.spec` (offline speichern → `local`, Liste und Ansicht zeigen lokale Fassung, Prefetch überschreibt nicht, Verwerfen zeigt Serverstand); `Edit.spec` (Status, Toast, Timeout → Vormerkung mit gleicher `changeId`); `imageUploads.spec` (Skip bei offenem Eintrag, Upload nach PUT, verworfen bei „Meine verwerfen“); `LocalStatusBadge`/`RecipeCard`/`TransferNotice`-Specs; Glossar-Spec; Screenshot-Szenarien Kennzeichen (iPhone hell/dunkel). |
| ~~**12.7**~~ verworfen 2026-11-24 (O5 geändert) | **Abgleich je Block** (3.2 L-B): `js/recipeMerge.ts`; automatischer Abgleich in der Übertragung und beim Online-Speichern; Voll-Sheet mit Vergleich je Block, „Meine als Kopie behalten“ samt Umschlüsseln der Upload-Vormerkung; Basis ohne Revision mit Cache-Basis. | L | 12.6 | `recipeMerge.spec.ts` als Tabelle (nur lokal, nur Server, beide gleich, beide verschieden je Block; Abschnitte umbenannt; Tags als Menge; leere Felder; normalisiertes Server-Detail wie 7.1 Nacharbeit 2; unsichere Basis → kein automatisches Übernehmen); `recipeStore.spec` (zusammengeführt → PUT mit neuer Basis; echter Konflikt → `conflict`); Sheet-Spec (Auswahl je Block, Fokus, Texte); `imageUploads.spec` (Umschlüsseln bei Kopie); Screenshot-Szenario Konflikt. |
| **12.8** ✓ | **Fotos und Speicher** (erledigt 2026-11-26, Details Rule `frontend.md` „Fotos nach dem Speichern“): vorgemerktes Foto in Ansicht, Karte, Editor (`store.queuedPhotos`, ersetzt `committedPhoto`); `storage.persist()`/`estimate()` mit Hinweis. **Prüfpunkt für 12.10:** Konsolenzeile `[Storage] dauerhaft: …` bzw. `navigator.storage.persisted()` in der installierten PWA ablesen. | S | 12.6 | Spec der Foto-Anzeige (Object-URL freigegeben, „entfernt“ als Platzhalter); Spec Speicherhinweis (estimate gemockt). |
| **12.9** ✓ | **Sitzung und Tags offline** (erledigt 2026-11-26, Details Rule `frontend.md` „Offline speichern“ und „Rechte in der Oberfläche“; Abweichung: ohne offene Einträge bleibt die bisherige Rückfrage „Abmelden?“, mit offenen Einträgen „Trotzdem abmelden?“ mit Zahl): Abmelde-Rückfrage mit offenen Vormerkungen; Tags an der Karte offline nach T-B. | S | 12.6 | Profil-/Logout-Spec (Rückfrage nur mit offenen Einträgen, Einträge bleiben); `recipeStore.spec` (Tag offline mit Detail → `local`, ohne Detail → `failed`; spätere Vollbearbeitung behält Basis); `RecipeCard.spec` (Tag bleibt mit Kennzeichen). |
| **12.10** | **Gerätetest iPhone (installierte PWA)**: Flugmodus bearbeiten, App schließen, Tage später öffnen; Konflikt mit zweitem Gerät; verlorene Antwort (Netz während des Speicherns trennen); Login nach abgelaufener Sitzung mit offenen Änderungen; `storage.persisted()` protokollieren; Fotos ~5 MB. Ergebnis in Rule und Bericht. | S | 12.6–12.9 deployt | manuell, Checkliste im Auftrag |

**PoC:** Keine blockierende technische Unsicherheit. Die einzige offene Frage (hält iOS die IDB einer Home-Screen-PWA über Wochen, gewährt es `persist()`?) ändert das Konzept nicht, nur die Dringlichkeit des Hinweises; sie wird in 12.10 am Gerät geklärt. Wer es vorher wissen will: 12.3 um eine Protokollzeile von `persist()`/`persisted()` ergänzen und nach Deploy mitlesen.

## 5 Außerhalb von 12 (Folgepunkte)

- ~~**Favoriten offline** (Befund 1.2): eigene kleine Vormerkung oder beim nächsten Laden mit Netz Differenz senden · S~~ **Erledigt mit W.54** (eigene Vormerkung, letzter Zustand gewinnt)
- ~~**`pendingCreates`/`pendingDeletes` tabsicher schreiben** (1.2): Schreibzugriffe auf `update()`-Transaktionen umstellen; das doppelte Übertragen behebt schon der Lock aus 12.5 · S~~ **Erledigt mit W.55**, samt dem Übertragungs-Lock (vorgezogen aus 12.5)
- Entwürfe geräteübergreifend, Echtzeit-Zusammenarbeit: laut Auftrag nicht Teil.
- Background Sync für Chromium: nicht empfohlen (1.4).

## 6 Entscheidungen

| Nr. | Frage | Optionen | Empfehlung |
|---|---|---|---|
| **O1** | Wo liegen vorgemerkte Änderungen? | Q-A eigene `pendingUpdates` · Q-B `pendingCreates` erweitern · Q-C neue gemeinsame Warteschlange | **Q-A** (Invarianten von `pendingCreates` bleiben unberührt) |
| **O2** | Was steht in einer Vormerkung? | W-A ganzes Rezept, letzter Stand ersetzt · W-B Operationen | **W-A** mit fester Basis |
| **O3** | Woran erkennt der Server einen Konflikt? | K-A Basis-`updated_at` (keine Migration) · K-B Revision als UUID mit Idempotenz (Migration 009) · K-C Ganzzahl-Version | **K-B**, zusammen mit `sentChangeIds` im Client: kein Selbstkonflikt nach verlorener Antwort, auch nicht nach Weiterbearbeitung |
| **O4** | Wie wird die Basis übertragen? | Body-Felder + 409 · `If-Match`/`ETag` + 412 | **Body + 409** |
| **O5** | Wie wird ein Konflikt gelöst? | L-A immer fragen · L-B Abgleich je Block, nur echte Konflikte fragen · L-C letzter gewinnt + Kopie | **L-B**, mit L-A (Minimal-Sheet) als erster Stufe ab 12.4 **Geändert 2026-11-24 (PO): L-A genügt**, Minimal-Sheet mit „Meine als Kopie behalten“ (12.6), kein Abgleich je Block; Häufigkeit echter Konflikte wird gemessen (W.74), bei Bedarf neu schneiden. |
| **O6** | Wie fein sind die Blöcke? | Inhalt (Abschnitte + Zutaten + Schritte) als ein Block · Zutaten und Schritte getrennt · zeilenweise | **ein Block Inhalt**, getrennt nur bei unveränderten Abschnitten |
| **O7** | Fotos bei gleichzeitiger Änderung? | letzter Upload gewinnt · Foto-Endpunkte mit Vorbedingung | **letzter gewinnt**, Upload erst nach erfolgreichem PUT |
| **O8** | Auf dem Server gelöschtes Rezept mit offener Änderung? | Wieder anlegen mit gleicher ID · mit neuer ID · nur verwerfen | **gleiche ID** oder verwerfen, Nutzer wählt |
| **O9** | Abmelden mit offenen Vormerkungen? | still abmelden · Rückfrage · Abmelden sperren | **Rückfrage**, Einträge bleiben beim `sub` |
| **O10** | Offline herabgestuft, Änderung abgelehnt? | Eintrag verwerfen · als `rejected` behalten bis Verwerfen/erneute Bearbeitung | **behalten** |
| **O11** | Begriffe | „Geändert auf diesem Gerät“, „Konflikt“, „Auf dem Server gelöscht“, „übertragen“ · eigene Vorschläge | **Vorschlag** übernehmen, ins Glossar 6.6 |
| **O12** | Tags an der Karte offline? | T-A eigener Eintragstyp · T-B vollständige Fassung aus Cache vormerken · T-C weiter gesperrt | **T-B** (12.9) |
| **O13** | Mehrere Tabs? | je Tab wie heute · Schreiben per IDB-Transaktion (`update()`) und ganzer Übertragungslauf unter `navigator.locks` | **`update()` + Lock über den ganzen Lauf** (`ifAvailable`), Idempotenz als zweite Absicherung |
| **O14** | Wer erneuert die Revision? | R-A jeder Endpunkt selbst · R-B zentral per `before_update` + `sync_tags` | **R-B** mit Wächtertest und Regel für Core-Updates/Migrationen |
| **O15** | Wo liegt die Basis eines Entwurfs? | E-A im localStorage-Entwurf · E-B `baseRevision` im Entwurf, Fassung in IDB `draftBase:` · E-C aus dem Detail-Cache | **E-B** |
| **O16** | Revision am Frontend-Rezept? | Feld am `Recipe` (dann in `recipeToPayload` ausschließen) · nur daneben (Editor-Zustand, Vormerkung, Cache-Hülle) | **daneben**; zusätzlich in `recipeToPayload` und im Backend-Schema ausschließen |
| **O17** | Basis ohne Revision (Altentwurf, alter Cache)? | wie normale Basis behandeln · Cache-Basis ohne automatisches Übernehmen, sonst jede Abweichung als Konflikt · Serverfassung als Basis | **Cache-Basis ohne automatisches Übernehmen** (Serverfassung als Basis überschriebe fremde Änderungen still) |
| **O18** | Zuschnitt und Deploy | ein Punkt L „Vormerkung“ · Teilung mit gemeinsamem Merge · Teilung, jeder Punkt einzeln deploybar (Vormerkung erst inaktiv, Aktivierung in 12.6, Minimal-Sheet genügt) | **einzeln deploybar** (12.2–12.10 wie Abschnitt 4) |

## Quellen extern

- [caniuse: Background sync](https://caniuse.com/wf-background-sync), [web-features: Background sync](https://web-platform-dx.github.io/web-features-explorer/features/background-sync) (Safari iOS nicht unterstützt, Stand 2026-11)
- [WebKit: Updates to Storage Policy](https://webkit.org/?p=14403) (Quoten, `persist()` nach Heuristik)
- IndexedDB: readwrite-Transaktionen mit überlappendem Bereich laufen nacheinander, auch über Verbindungen hinweg (W3C Indexed Database API, Abschnitt „Transaction scheduling“); `idb-keyval` `update()` liest und schreibt in einer Transaktion (Quelltext idb-keyval). Verhalten in WebKit am Gerät nicht geprüft.
