# Auftrag U.9: Verwaltung nach Konzept

> Erstellt 2026-11-23 vom Master · Roadmap: `ROADMAP.md` Punkt U.9 · Basis: `main@1ca3aa6` · Aufwand: M · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
Die Verwaltung ist eine gegliederte Seite für Admins, die sie selten nutzen (Persona P3):
- Nutzer, Freigaben, Export/Import, KI-Import und Wartung als Abschnitte
- auf dem iPhone bedienbar und im Dunkelmodus lesbar
- Einstellungen speichern sofort, nur die KI-Modelle per „Speichern und prüfen“
- Löschendes oder Herabstufendes fragt vorher nach

Rezeptbearbeitung gibt es hier nicht mehr.

## Erst lesen
1. `docs/plans/konzept-profil-verwaltung.md`: 3.2 (Skizzen), 3.3, 3.4, 4 (Speichermodell), 5 (E4–E6, E9), **6.3 mit dem Abschnitt „Zuschnitt laut Roadmap“ – der ist maßgeblich** (eine Seite statt Unterseiten)
2. `docs/plans/ux-audit.md`: V-02 bis V-07
3. `docs/tasks/U.8.bericht.md`: „Offen und Folgepunkte“ (Anker „Nutzer“, `roleLabel`)
4. Code:
   - `views/Administration.vue`, `components/admin/*`
   - `auth/role.ts` (`roleLabel`, `ROLE_LABELS`), `composables/usePendingUsers.ts`, `views/ProfileView.vue` (Zeile „Verwaltung“)
   - Overlays und Rückfragen aus U.11 (`AppSheet`, `AppMenu`, `useConfirm`, Rule `frontend.md`)
   - Backend `routes/admin.py`, `routes/admin_images.py`

## Auftrag
1. **Gliederung (E4, V-05, V-06):**
   - eine Seite mit Abschnitten Nutzer, Freigaben, Export und Import, KI-Import, Wartung
   - Kopfzeile mit Zurück zum Profil
   - Anker je Abschnitt; Profilzeile und Zähler aus U.8 springen zu `#nutzer`
2. **Nutzer (V-02, V-03):**
   - Wartende oben mit „Freischalten als …“, danach die Mitglieder als Liste statt Tabelle
   - Rollen über `roleLabel`
   - Rolle sofort speichern; Rückfrage bei Herabstufung und beim eigenen Konto (`useConfirm`)
   - Farben über Tokens, im Dunkelmodus lesbar
3. **Freigaben (V-07, E4):**
   - Karten mit Rezept, Ersteller, Ablauf, „Link kopieren“ und „Widerrufen“ (mit Rückfrage)
   - abgelaufene und widerrufene Freigaben eingeklappt
   - „Max. Laufzeit“ hierher verschieben, speichert sofort (1–365)
   - Tippziele mindestens 44 pt
4. **Export und Import:**
   - Gesamtexport (11.1) und der YAML-Import für Admins bleiben bis 11.2
   - Der YAML-Export je Rezept entfällt hier; ihn gibt es im ⋮-Menü der Rezeptansicht.
5. **KI-Import (E9):**
   - Status des Schlüssels anzeigen
   - Modelle mit einem Knopf „Speichern und prüfen“, Ergebnis je Modell
   - `POST /admin/ai/test` nutzen, Speichern und Test zusammenlegen
6. **Wartung (V-04, E6):**
   - jede Aktion mit Rückfrage und Ergebnis
   - Anzahl der Rezepte mit externer Bild-URL anzeigen; den Sammelknopf „Bilder übernehmen“ bei 0 ausblenden
   - Fehlt dafür ein Zählwert, einen lesenden Admin-Endpunkt ergänzen (OpenAPI, Test)
7. **Entfernen (E5):**
   - Rezeptliste, „Neues Rezept“, „Beispielrezept“, IndexedDB-„Speichern“ (Strg+S)
   - `AdminRecipes.vue` schrumpft auf Export/Import oder geht in einer neuen Komponente auf
   - „Einstellungen“ als Sammelbecken entfällt
8. **Tests:**
   - Abschnitte und Anker
   - Rückfragen beim Herabstufen und beim eigenen Konto
   - sofortiges Speichern mit Fehlerfall (Rücksetzen und Meldung)
   - „Speichern und prüfen“
   - Wartung bei 0 ohne Knopf
   - Nicht-Admins sehen die Seite nicht (Guard unverändert)
   - Backend-Test für einen neuen Endpunkt
9. **Screenshots** per `npm run shots`: iPhone hell und dunkel, Nutzer mit einem wartenden Nutzer, Freigaben, KI-Import nach dem Prüfen.
10. **Doku:**
    - Konzept 6.3: „umgesetzt mit U.9“, mit Abweichungen
    - README, falls sich Admin-Endpunkte ändern
    - Rule `frontend.md`, falls nötig

## Ablage
- `Administration.vue` als Gerüst mit den Abschnitten
- je Abschnitt eine Komponente unter `components/admin/`; die bestehenden umbauen statt daneben neue anlegen
- Backend nur, falls ein Zählwert nötig ist: `routes/admin_images.py`

## Nicht in diesem Auftrag
- Hinweis „Bild nur verlinkt“ mit „Bild übernehmen“ für Bearbeiter in Editor oder ⋮-Menü (E6, zweiter Teil). Er berührt Editor und Rezeptansicht, an denen U.5 und U.4 laufen, und braucht vermutlich einen Endpunkt je Rezept. Im Bericht als Folgepunkt vorschlagen.
- Import aus ZIP (11.2)
- Profil (U.8, erledigt)
- Rechte im Backend

## Entscheidungen, die ich treffe
- keine (E4–E6, E9 entschieden; „eine Seite“ laut 6.3)

## Fallstricke
- **Das Konzept ist in 3.2 veraltet:** Die Skizzen zeigen Unterseiten. Entschieden ist eine Seite mit Abschnitten (6.3, „Zuschnitt laut Roadmap“). Die Inhalte der Skizzen gelten, die Navigation nicht.
- **Parallel laufen U.5 (Editor) und U.4 (Rezeptansicht).** Keine gemeinsamen Dateien erwartet; `Recipe.vue`, `Edit.vue` und `recipeStore.ts` nicht anfassen.
- **Eigenes Konto herabstufen:** Danach darf die Seite nicht weiter Admin-Elemente zeigen. Die Rolle kommt aus `store.settings.role` (Rule `frontend.md`), also nach der Änderung neu laden.
- **Sofort speichern:** Bei einem Fehler auf den vorigen Wert zurücksetzen, nicht still behalten (Konzept 4).
- **Testreihenfolge:** Specs setzen ihren Zustand selbst zurück (`vi.resetAllMocks`, Rule `frontend.md`).

## Checkpoints
- keine: ohne Halt bis zum Bericht

## Abnahme
- eine gegliederte Seite mit Ankern; Zähler und Profilzeile springen zu „Nutzer“
- Nutzer, Freigaben, KI-Import und Wartung nach Auftrag, mit Rückfragen und Speichermodell nach Konzept 4
- Rezeptliste, Beispiel, „Neues Rezept“ und IndexedDB-„Speichern“ entfernt
- Tests und Screenshots wie oben
- Verifikation gemäß Projekt-CLAUDE.md (Frontend; Backend mit DB-Tests, falls Backend geändert)
