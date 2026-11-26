# Ideensammlung – Weiterentwicklung

> Stand 2026-11-14: Idee 1 steht als S.1, Idee 2 als S.2 in der [Roadmap](../ROADMAP.md).

## 1. Rezept-Tracking: Beliebt & Zuletzt geöffnet

> **Teilweise umgesetzt:** „Zuletzt geöffnet“ gibt es clientseitig (localStorage, `useRecentRecipes`, Sektion in HomeView), also je Gerät statt je User. Offen: serverseitige Erfassung und „Beliebt“.

**Idee:** Das System erfasst, wann ein User ein Rezept öffnet. Daraus ergeben sich zwei Features:

- **Zuletzt geöffnet (pro User):** Zeigt dem angemeldeten User seine zuletzt angesehenen Rezepte (z.B. die letzten 10).
- **Beliebt (alle User):** Aggregiert die Aufrufe aller User und zeigt die meistgesehenen Rezepte.

### Backend

- Neue Tabelle `recipe_views` (user_id, recipe_id, viewed_at)
- Eintrag bei jedem Rezept-Aufruf (GET /recipes/{id})
- Endpoints:
  - `GET /me/recent-recipes` → zuletzt geöffnete Rezepte des aktuellen Users
  - `GET /recipes/popular` → meistgeöffnete Rezepte (Zeitraum konfigurierbar?)

### Frontend

- Anzeige auf dem Dashboard (siehe Idee 2)
- Karussell oder kompakte Kachelansicht

---

## 2. Dashboard statt Galerie

> **Teilweise umgesetzt (UX-2, 04/2026):** HomeView ersetzt die Galerie und enthält „Zuletzt geöffnet“, „Entwürfe“ und „Alle Rezepte“; Favoriten haben einen eigenen Tab. Offen: „Beliebt“, „Zuletzt hinzugefügt“, saisonale Vorschläge.

**Idee:** Die aktuelle Galerie-Ansicht wird durch ein Dashboard ersetzt (oder ergänzt), das verschiedene Sektionen bietet:

- **Zuletzt geöffnet** – persönliche History (→ Idee 1)
- **Beliebt** – meistgeöffnete Rezepte aller User (→ Idee 1)
- **Zuletzt hinzugefügt** – neueste Rezepte
- **Favoriten** – Schnellzugriff auf markierte Rezepte
- **Saisonale Vorschläge?** – optional, je nach Aufwand

### Offene Fragen

- Galerie komplett ersetzen oder als Tab/Ansicht behalten?
- Dashboard als neue Startseite?
- Welche Sektionen sind MVP, welche optional?

---

## 3. Zutatenliste einfügen mit Zerlegung

> Quelle: [Konzept Editor](plans/konzept-editor.md) (U.13), Stand 2026-11-19.

**Idee:** Im Editor eine kopierte Zutatenliste (Webseite, Nachricht) als Block einfügen; der Editor zerlegt jede Zeile in Menge, Einheit und Name, wie die einzeilige Zutatzeile aus dem Konzept. Ergänzt KI-Import für den Fall „nur die Zutaten“.

---

## 4. Tag-Schreibweisen vereinheitlichen

> Quelle: [Konzept Editor](plans/konzept-editor.md) (U.13), Stand 2026-11-19.

**Idee:** Das Backend legt Tags case-sensitiv an (`_sync_tags`), „Kuchen“ und „kuchen“ sind zwei Tags. Bestand einmalig vereinheitlichen und neue Tags case-insensitiv zuordnen. Berührt U.14 (Tag-Bedienung) und das Tag-Sheet aus U.5.

---

## 5. Brüche in der Rezeptansicht → U.26

> Quelle: [Konzept Editor](plans/konzept-editor.md) (U.13), Stand 2026-11-19. Umgesetzt in U.26 (Ansicht und PDF, [Bericht](tasks/U.26.bericht.md)).

**Idee:** Mengen wie 0,5 oder 0,25 in der Rezeptansicht als ½ bzw. ¼ anzeigen, auch nach dem Umrechnen der Portionen. Der Editor nimmt Brüche und Komma an (E-04, Mengen-Parser in U.6).

---

## 6. Nährwerte aus den Zutaten → 13

> Quelle: PO 2026-11-24. Auf der Roadmap als Abschnitt 13, zuerst Konzept 13.1.

**Idee:** Nährwerte je Portion (kcal, Eiweiß, Fett, Kohlenhydrate, ggf. Ballaststoffe, Salz) aus der Zutatenliste ermitteln und in der Ansicht und im PDF zeigen; mit dem Portionsrechner skaliert.

**Wege (Bewertung vorläufig, Lizenzen unbestätigt):**
- **A – KI schätzt direkt** aus Zutaten und Mengen: wenig Aufwand, aber nicht nachvollziehbar und schwankend zwischen Läufen.
- **B – KI ordnet zu, Rechnung deterministisch:** KI bzw. Regeln ordnen jede Zutat einem Eintrag einer Nährwert-Datenbank zu und rechnen Menge/Einheit in Gramm um (Dose, EL, „1 Zwiebel“); die Summe rechnet der Server. Nachvollziehbar, Zuordnung im Editor korrigierbar. Kandidaten: Bundeslebensmittelschlüssel (BLS, deutsch), USDA FoodData Central, Open Food Facts (eher Fertigprodukte).
- Ergebnis speichern (mit Revision, Neuberechnung bei Zutatenänderung) oder bei jedem Öffnen berechnen; Kennzeichnung als Schätzung.

**Offene Fragen:** Lizenz und Bezug der Datenbank; Umgang mit Zutaten ohne Menge („Salz“, „Öl zum Braten“); Rohgewicht vs. Garverlust; Kosten je Berechnung; Anzeige nur auf Wunsch?

---

## 7. Push-Mitteilungen

> Quelle: PO 2026-11-26. Nicht geschnitten; erst festlegen, welche Ereignisse eine Mitteilung auslösen.

**Idee:** Die installierte PWA bekommt Mitteilungen auch bei geschlossener App (Web Push, iOS ab 16.4 nur als Home-Bildschirm-App; seit iOS 18.4 auch „Declarative Web Push“ ohne Service-Worker-Code, Quellen: WebKit-Blog „Web Push for Web Apps on iOS and iPadOS“ und „Meet Declarative Web Push“, WWDC25 Session 235).

**Bausteine:**
- Frontend: Schalter „Mitteilungen“ in den Einstellungen (Erlaubnis nur nach Tipp), `pushManager.subscribe()` mit öffentlichem VAPID-Schlüssel, Abo ans Backend; `push`-Handler im Service Worker (oder deklarativ).
- Backend: Tabelle der Abos je Nutzer und Gerät (Migration), VAPID-Schlüsselpaar in `.env`, Versand per Web-Push-Protokoll (z. B. `pywebpush`, neue Abhängigkeit), abgelaufene Abos (410) löschen.
- Kein Apple-Entwicklerkonto nötig; Server braucht ausgehend Zugriff auf die Push-Dienste.

**Kandidaten für Ereignisse:** neues Rezept von jemand anderem; Rezept geändert, das ich favorisiert habe; neuer Nutzer wartet auf Freigabe (Admins); Erinnerungen mit Zeitplan (z. B. „Teig ansetzen“, braucht Scheduler).

**Aufwand:** Grundgerüst mit einem Ereignis etwa M; jedes weitere Ereignis klein.

**Offene Fragen:** welche Ereignisse; Bündelung bzw. Ruhezeiten; je Nutzer abschaltbar je Ereignisart?
