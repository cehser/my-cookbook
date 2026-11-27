/**
 * Lesen, ändern und schreiben **oder löschen** eines Schlüssels in einer
 * IDB-readwrite-Transaktion (W.86). `update()` aus `idb-keyval` schreibt
 * immer (auch `undefined`, der Schlüssel bliebe stehen); Schlüssel, deren
 * Dasein etwas bedeutet (`imageUploads:<sub>:<uuid>`, gezählt über die
 * Schlüssel, 12.9), brauchen das Löschen in derselben Transaktion, sonst
 * löschte ein nachgezogenes `del` eine dazwischen geschriebene Änderung.
 *
 * Gleiche Datenbank wie die Standardfunktionen von `idb-keyval`
 * (`keyval-store`/`keyval`, eigene Verbindung). Die Änderungsfunktion ist
 * synchron: ein `await` darin beendete die Transaktion.
 */

import { createStore, promisifyRequest, type UseStore } from "idb-keyval";

let store: UseStore | undefined;

/** Wie die Standardablage von `idb-keyval`, erst beim ersten Gebrauch geöffnet */
function keyvalStore(): UseStore {
  store ??= createStore("keyval-store", "keyval");
  return store;
}

/**
 * `fn` erhält den gespeicherten Wert (`undefined` ohne Eintrag) und liefert
 * den neuen; `undefined` löscht den Schlüssel. Wirft bei Fehlern der
 * IndexedDB und von `fn` (dann ist nichts geschrieben).
 */
export function updateOrDelete<T>(
  key: string,
  fn: (old: T | undefined) => T | undefined,
): Promise<void> {
  return keyvalStore()(
    "readwrite",
    (objectStore) =>
      new Promise<void>((resolve, reject) => {
        const request = objectStore.get(key);
        request.onsuccess = () => {
          try {
            const next = fn(request.result as T | undefined);
            if (next === undefined) objectStore.delete(key);
            else objectStore.put(next, key);
            promisifyRequest(objectStore.transaction).then(
              () => resolve(),
              reject,
            );
          } catch (e) {
            objectStore.transaction.abort();
            reject(e);
          }
        };
        request.onerror = () => reject(request.error);
      }),
  );
}
