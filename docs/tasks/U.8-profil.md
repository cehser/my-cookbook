# Auftrag U.8: Profil nach Konzept

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.8 · Basis: `main@12debaf` · Aufwand: S · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Das Profil zeigt, wer angemeldet ist: Name, E-Mail und Rolle auf Deutsch; bei `pending` „Wartet auf Freigabe“. Darstellung ist erkennbar „nur dieses Gerät“. Admins sehen die Zeile „Verwaltung“ mit Untertitel. Kommen neue Nutzer hinzu, die auf Freigabe warten, sehen Admins deren Zahl am Profil-Tab und an dieser Zeile. Die Verwaltung selbst bleibt unverändert (U.9).

## Erst lesen
1. `docs/plans/konzept-profil-verwaltung.md`: 3.1 (Skizze), 3.3, 3.4, 5 (E7, E8), 6.2
2. `docs/plans/ux-audit.md`: P-02 bis P-05; X-06 (Rollenbegriffe)
3. Bestand:
   - `views/ProfileView.vue` (nach U.15 ohne Schalter)
   - `components/layout/BottomNav.vue`
   - `auth/role.ts` (`refreshRoleOnce` als Muster für den Abruf je Seitenaufruf)
   - Backend `routes/me.py`, `schemas/user.py` (`CurrentUserResponse`), `routes/admin.py` (`GET /admin/users`)

## Auftrag
1. **`/me` um `email` erweitern** (E7), additiv und optional (`str | None`). Test im Backend; README-Tabelle unverändert, weil sich nur die Antwort erweitert.
2. **Kopf:**
   - Initialen, Name (`display_name`), E-Mail und Rolle auf Deutsch, neutral gefärbt
   - Rollenbegriffe nach dem Glossarvorschlag in X-06: „Wartet auf Freigabe / Lesen / Bearbeiten / Verwalten“. Die Abbildung steht an einer Stelle (z. B. `auth/role.ts`), damit U.9 und U.10 sie übernehmen.
   - Ohne Netz: Name und E-Mail aus der letzten Antwort, sonst ohne die Zeile.
3. **Darstellung** (Hell/Dunkel/System) mit dem Hinweis „Gilt nur auf diesem Gerät.“
4. **Zeile „Verwaltung“** nur für `admin`, Untertitel „Nutzer, KI, Freigaben, Wartung“ (P-05), mit Zähler.
5. **Zähler wartender Nutzer** (P-04, E8), nur für `admin`:
   - Anzahl `pending` aus `GET /admin/users`, einmal je Seitenaufruf mit gültiger Sitzung und bei Rückkehr in den Vordergrund; offline kein Zähler
   - Anzeige am Profil-Tab in `BottomNav` und an der Zeile „Verwaltung“; Tipp führt in die Verwaltung zum Abschnitt „Nutzer“ (Anker oder Route, so wie die Verwaltung es heute zulässt)
   - Fehler beim Abruf: kein Zähler, keine Meldung
6. **Tests:**
   - Backend: `/me` liefert `email`.
   - Frontend: Rolle je Wert einschließlich `pending` und unbekannter Rolle; Zähler nur für `admin`, 0 nicht angezeigt, Abruffehler ohne Zähler; Verwaltungszeile nur für `admin`
7. **Screenshots** per `npm run shots`, iPhone hell: Profil als Editor und als Admin mit Zähler, dazu `pending`.
8. **Doku:** Konzept 6.2 „umgesetzt mit U.8“; Rule `frontend.md`, falls die Rollenabbildung oder der Zähler eine Regel braucht.

## Ablage
- Zähler-Logik als Composable (z. B. `composables/usePendingUsers.ts`), nicht im `recipeStore` (748 Zeilen)
- Rollenbegriffe in `auth/role.ts` oder einem kleinen Modul daneben
- `ProfileView.vue`, `BottomNav.vue`, Backend `schemas/user.py` (+ `routes/me.py`, falls nötig), Specs daneben

## Nicht in diesem Auftrag
- Verwaltung umbauen, Anker oder Unterseiten einführen (U.9). Existiert kein Anker, führt der Tipp auf die Verwaltung.
- Mail- oder Push-Benachrichtigung wartender Nutzer
- Glossar app-weit anwenden (U.10); hier nur Profil und Tab
- Textgröße bzw. Zoom (X-05)

## Entscheidungen, die ich treffe
- keine (E7, E8 entschieden)

## Fallstricke
- **U.11 läuft parallel** und ersetzt in `ProfileView.vue` das `confirm()` in `handleLogout`. Lass `handleLogout` unverändert und ändere das Template; dann gibt es keinen Konflikt.
- **W.45 läuft parallel** und bindet den Settings-Cache an `sub`. Name und E-Mail bitte nicht in denselben Cache-Schlüssel legen. Willst du sie offline zeigen: Wie die Rolle in `role.ts` an `sub` gebunden ablegen.
- **`GET /admin/users`** ist für Nicht-Admins 403. Den Abruf daher nur mit Admin-Rolle auslösen, nicht auf Verdacht.
- **Rollenquelle** nach U.15: Sichtbarkeit nur aus `store.settings.role` (Rule `frontend.md`), keine zweite Quelle.

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- `/me` mit `email`, Test grün
- Profil zeigt Name, E-Mail und Rolle deutsch, `pending` als „Wartet auf Freigabe“; Hinweis „nur dieses Gerät“; Verwaltungszeile mit Untertitel nur für Admin
- Zähler am Tab und an der Zeile nur für Admin, mit Tests; Screenshots im Bericht
- Verifikation gemäß Projekt-CLAUDE.md (Frontend, Backend mit DB-Tests)
