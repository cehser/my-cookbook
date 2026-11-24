# Auftrag W.72: Nährwerte schätzen liefert 500 (MissingGreenlet nach Rollback)

> Erstellt 2026-11-24 vom Master · Roadmap: `ROADMAP.md` Punkt W.72 · Basis: `main@36cc77c` · Aufwand: XS · Modell: Opus · Start: auto · Exklusiv: nein

## Ziel
„Nährwerte schätzen“ (13.2) speichert die Schätzung, statt mit 500 abzubrechen. Die Tests sollen den Fall künftig fangen.

## Befund (Master, lokales Backend-Log 2026-11-24)
- Die Schätzung gelingt („Nährwerte geschätzt (… Versuch 1, 19 Zutaten … Abweichung KI 0.0 %)“).
- Danach bricht der Request ab: `sqlalchemy.exc.MissingGreenlet` in `backend/app/routes/nutrition.py` Z. 88 `recipe.updated_by = user.oidc_sub`.
- Ursache: `await db.rollback()` vor dem KI-Aufruf (Z. ~68) lässt alle Objekte der Session verfallen, auch `user` aus `get_current_user`. Der spätere Attributzugriff lädt synchron nach, und das scheitert in async.
- Die DB-Tests fangen das nicht: `tests/db/conftest.py` Z. ~117 überschreibt `get_current_user` mit einem `AppUser` außerhalb der Session.

## Auftrag
1. **Fix:** Alles, was nach dem Rollback gebraucht wird (`user.oidc_sub` usw.), vorher in lokale Variablen übernehmen. Kein `expire_on_commit`-Umbau, kein zweites Laden des Nutzers.
2. **Regressionstest (DB):** Ein Testfall bzw. eine Fixture-Variante, bei der der Nutzer aus derselben Session kommt wie im Betrieb (echte Abhängigkeit `get_current_user` mit Token-Mock, oder Nutzer in der Test-Session laden). Ohne den Fix muss der Test rot sein.
3. **Gleiches Muster suchen:** Überall, wo zwischen Laden und späterem Attributzugriff ein `rollback()`/`commit()` liegt (`grep -n "rollback\|commit" backend/app`), prüfen, ob danach auf ORM-Attribute zugegriffen wird. Fundstellen im Bericht; echte Fehler gleich mitbeheben, gleiche Testart.
4. **Rule `backend-db.md`:** Fallstrick ergänzen: Nach `rollback()` sind alle ORM-Objekte der Session verfallen; vorher Werte übernehmen. Die Test-Fixture mit losgelöstem Nutzer verdeckt das.

## Nicht in diesem Auftrag
- Änderungen am Ablauf der Schätzung

## Entscheidungen, die ich treffe
- keine

## Fallstricke
- Den Fix nicht durch `await db.refresh(user)` lösen; das kostet eine Abfrage und verdeckt das Muster.
- DB-Tests nur mit `DB_NAME=test…` auf freiem Port (Projekt-CLAUDE.md).

## Checkpoints
- keine

## Abnahme
- Ein DB-Test mit Nutzer aus derselben Session belegt, dass die Schätzung speichert; ohne den Fix ist er rot.
- Weitere Fundstellen geprüft und im Bericht genannt.
- Verifikation gemäß Projekt-CLAUDE.md (Backend inkl. DB-Tests).
