/**
 * Löschpfad vorgemerkter Rezepte (aus `store/pendingCreates.ts` gelöst,
 * W.77): vorgemerkte Löschung (`deleted`, gesetzt von `markDeleted`) an den
 * Server senden, mit Ersteller-Abgleich vor dem `DELETE`, und den Eintrag
 * danach entfernen. Aufrufer: `recipeStore.deleteRecipe` und die Übertragung
 * (`store/createTransfer.ts`: erst Löschungen, dann Anlagen; Löschung
 * während eines POST).
 */

import { ApiError, isClientError } from "@/api/client";
import { recipeApi } from "@/api/recipes";
import { updatePendingCreates, type PendingCreate } from "@/js/offlineCache";
import { noteDeleted } from "@/store/listSync";
import { isForeign, isTransferring, setDeleting } from "@/store/pendingCreates";
import { serverCreator } from "@/store/serverCreator";

/** Eintrag endgültig entfernen. */
function dropEntry(uuid: string): Promise<void> {
  return updatePendingCreates((entries) => {
    const rest = entries.filter((e) => e.recipe.recipe_uuid !== uuid);
    return {
      next: rest.length !== entries.length ? rest : undefined,
      result: undefined,
    };
  });
}

/**
 * Vorgemerkte Löschung an den Server senden (nur mit gültiger Sitzung).
 * Bestätigt (204, 404) oder endgültig abgelehnt (übrige 4xx): Markierung
 * entfernen, `true`. Ausfall (offline, Timeout, 5xx, 401): bleibt
 * vorgemerkt, die nächste Übertragung sendet erneut, `false`. Läuft gerade
 * die Übertragung dieses Rezepts, sendet erst sie das `DELETE` (`false`):
 * Nur sie weiß, ob ihr POST das Rezept angelegt hat oder die ID fremd ist.
 *
 * Ohne bestätigte Anlage (`knownOwn`) prüft vorher ein GET den Ersteller
 * (`serverCreator`): Die ID kann einem fremden Rezept gehören, das ein
 * Admin sonst löschte. Fehlt es (404) oder ist es fremd, entfällt der
 * Eintrag ohne `DELETE`.
 */
export async function deleteOnServer(
  uuid: string,
  { fromTransfer = false, knownOwn = false } = {},
): Promise<boolean> {
  if (!fromTransfer && isTransferring(uuid)) return false;
  setDeleting(uuid, true);
  try {
    if (!knownOwn) {
      const creator = await creatorBeforeDelete(uuid);
      if (creator === "outage") return false;
      if (creator !== "own") {
        // Fremd: kein `noteDeleted` hier, das Serverrezept bleibt bestehen.
        // Aus `deleteRecipe` kommend hat `forgetRecipe` es schon aus der
        // Liste genommen (samt `noteDeleted`): Es fehlt bis zum nächsten
        // Listenabruf, danach erscheint es wieder.
        if (creator === "missing") noteDeleted(uuid);
        await dropAfterDeletion(uuid);
        return true;
      }
    }
    try {
      await recipeApi.delete(uuid);
    } catch (e) {
      if (!isClientError(e)) {
        console.warn("Delete of pending recipe failed, will retry", e);
        return false;
      }
      if (!(e instanceof ApiError && e.status === 404)) {
        console.warn("Delete of pending recipe rejected", e);
      }
    }
    // Abrufe, die vor der Bestätigung begannen, zeigen es nicht wieder
    noteDeleted(uuid);
    await dropAfterDeletion(uuid);
    return true;
  } finally {
    setDeleting(uuid, false);
  }
}

/**
 * Ersteller vor dem `DELETE`; `outage` bei Ausfall (Markierung bleibt). Ein
 * abgelehntes GET (übrige 4xx) gibt die Löschung auf: ohne Bestätigung nie
 * `DELETE`.
 */
async function creatorBeforeDelete(
  uuid: string,
): Promise<"missing" | "own" | "foreign" | "outage"> {
  try {
    const creator = await serverCreator(uuid);
    if (creator === "foreign") {
      console.warn("Pending recipe id belongs to another user, no DELETE");
    }
    return creator;
  } catch (e) {
    if (!isClientError(e)) {
      console.warn("Creator check before delete failed, will retry", e);
      return "outage";
    }
    console.warn("Creator check before delete rejected, giving up", e);
    return "missing";
  }
}

/** Eintrag nach erledigter Löschung entfernen. */
async function dropAfterDeletion(uuid: string): Promise<void> {
  // Eine danach gestartete Übertragung prüft den Eintrag vor dem POST
  try {
    await dropEntry(uuid);
  } catch (e) {
    // Markierung bleibt: nächste Übertragung prüft erneut und entfernt
    console.warn("Pending deletion not cleared", e);
  }
}

/** Vorgemerkte Löschung im Übertragungslauf abschließen; `false` bei Ausfall. */
export async function finishDeletion(entry: PendingCreate): Promise<boolean> {
  const uuid = entry.recipe.recipe_uuid;
  // Abgelehnt (auch während der Löschung): Der Server hat es nicht bzw.
  // es gehört einem anderen (fremdes 409): nie `DELETE`
  if (entry.rejected !== undefined || isForeign(entry)) {
    await dropEntry(uuid);
    return true;
  }
  return deleteOnServer(uuid, { fromTransfer: true });
}

/** Während der Anfrage gelöscht: auf dem Server löschen; wirft bei Ausfall. */
export async function deleteAfterTransfer(uuid: string): Promise<"skipped"> {
  const confirmed = await deleteOnServer(uuid, {
    fromTransfer: true,
    knownOwn: true,
  });
  if (!confirmed) throw new Error("Löschen nach Übertragung nicht bestätigt");
  return "skipped";
}
