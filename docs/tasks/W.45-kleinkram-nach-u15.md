# Auftrag W.45: Kleinkram nach U.15, Nutzerwechsel offline

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt W.45 · Basis: `main@e9d0f11` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Meldet sich auf einem Gerät ein anderer Nutzer an, zeigt die App bis zur ersten Server-Antwort und offline weder die Rolle noch die Favoriten des Vorgängers. Die Admin-Sichtbarkeiten aus U.15 sind getestet. Der Pre-commit-Hook prüft denselben Typecheck wie `npm run typecheck`.

## Erst lesen
1. `docs/tasks/U.15.bericht.md`: Abschnitt „Rollenquelle“ und „Offen und Folgepunkte“
2. `js/offlineCache.ts` (`readSettings`/`writeSettings`, `readFavorites`/`writeFavorites`), `store/recipeStore.ts` (`showCachedData`, `loadSettings`, Favoriten laden)
3. `auth/oidc.ts` (`logout`, `clearStoredRole`), `auth/session.ts` (`currentUserSub`), `auth/role.ts` (`sameUser`, `readStoredRole`): So ist die gespeicherte Rolle schon an `sub` gebunden.
4. `store/pendingCreates.ts`: Muster für Einträge je Nutzer (`sub`, `sameUser`)

## Auftrag
1. **Cache je Nutzer:**
   - Settings und Favoriten im IDB-Cache tragen den `sub` des Nutzers. Beim Lesen gelten sie nur für denselben Nutzer (`sameUser`), sonst wie „kein Cache“. Ohne angemeldeten Nutzer gibt es keinen Cache-Treffer.
   - Altbestand ohne `sub` gilt als fremd. Er wird nicht übernommen, die erste Server-Antwort überschreibt ihn.
   - Zusätzlich leert `logout()` Settings und Favoriten im Cache. Das gilt nicht für Rezeptliste und Details, die sind für alle Rollen gleich.
2. **Tests:**
   - Nutzer A cacht `editor`, Nutzer B startet offline: `canEdit` ist `false`, und die Favoriten von A sind nicht sichtbar.
   - Derselbe Nutzer offline: Rolle und Favoriten kommen aus dem Cache.
   - Altbestand ohne `sub` wird nicht übernommen.
   - Nach `logout()` sind Settings und Favoriten im Cache leer.
3. **Admin-Tests:**
   - „Rohantwort (JSON) anzeigen“ in `AIRecipeImport` nur für `admin`, nicht für `editor`
   - YAML-Import und YAML-Export je Rezept in `AdminRecipes` nur für `admin`
4. **Hook:** `frontend/.husky/pre-commit` ruft `npm run typecheck` statt `npx vue-tsc --noEmit` auf, prüft also auch `scripts/shots`. Die Aussagen in CLAUDE.md („Verifikation“) und `docs/DEVELOPMENT-GUIDELINES.md` (10.1) entsprechend nachziehen.
5. **Kommentare entfernen:** den verwaisten `// Computed` in `views/SearchView.vue` und „HTTPS disabled …“ in `frontend/vite.config.js` (`basicSsl()` ist aktiv).
6. **Rule** `frontend.md`: Absatz zur Rollenquelle um „Cache je Nutzer“ ergänzen.

## Ablage
- `js/offlineCache.ts`: Die Bindung an `sub` gehört dorthin, die Aufrufer bleiben schlank. `recipeStore.ts` (748 Zeilen) soll nicht wachsen.
- `auth/oidc.ts`: nur der Aufruf zum Leeren
- Specs neben den Modulen

## Nicht in diesem Auftrag
- Rezeptliste und Details je Nutzer trennen
- Profil-Umbau (U.8), Verwaltung (U.9)
- Rechte im Backend

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- **`currentUserSub` ist asynchron** und offline nach einem Kaltstart nur verfügbar, solange die OIDC-Sitzung im Speicher liegt. Ist kein `sub` ermittelbar, gilt der sichere Vorgabewert (`readonly`, keine Favoriten), kein Fehler. `showCachedData` darf dadurch den Start nicht spürbar verzögern.
- **`sameUser` normalisiert** die IDs. Nicht mit `===` vergleichen.
- **IDB-Schema:** Es gibt keine Migration und keinen neuen Store. Den Wert als `{ sub, data }` unter dem bisherigen Schlüssel ablegen oder unter neuem Schlüssel; dann den alten Schlüssel einmal löschen.
- **Hook:** `npm run typecheck` dauert länger als `vue-tsc` allein. Die Zeit vorher und nachher im Bericht nennen.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- Tests für Nutzerwechsel offline, denselben Nutzer, Altbestand und Logout grün; Admin-Tests für Rohantwort und YAML grün
- Hook ruft `npm run typecheck` auf, nachweislich bei einem Probe-Commit; Doku nachgezogen
- beide Kommentare entfernt, Rule ergänzt
- Verifikation gemäß Projekt-CLAUDE.md (Frontend)
