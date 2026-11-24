/**
 * Basis eines Entwurfs (12.4, Konzept 12 E-B/O15): die Serverfassung, auf
 * der die Änderungen im Entwurf beruhen, samt ihrer Revision. Der Entwurf
 * selbst (localStorage, `useDraft`) trägt nur `baseRevision`; die Fassung
 * liegt in der IndexedDB unter `draftBase:<sub>:<uuid>`, neben den
 * Entwurfsfotos (`js/draftImages.ts`) und mit gleichem Lebenszyklus:
 * geschrieben mit dem ersten Entwurf, gelöscht mit dem Entwurf, verwaist
 * aufgeräumt von `store/idbCleanup.ts`. Gebraucht wird die Fassung für den
 * Abgleich je Block (12.7); bis dahin entscheidet allein die Revision.
 *
 * Lesefehler ergeben `null`, Schreib- und Löschfehler bleiben still (nur
 * protokolliert): Fehlt die Basis, gilt beim Abgleich „Basis ohne Revision“.
 */

import { del, get, keys, set } from "idb-keyval";
import { sameUser } from "@/auth/userId";
import type { Recipe } from "@/types/recipe";

export interface DraftBase {
  revision: string;
  recipe: Recipe;
}

interface StoredBase extends DraftBase {
  sub: string;
  uuid: string;
  /** Zeitpunkt des Schreibens (ms), für das Aufräumen wie bei den Fotos */
  savedAt: number;
}

export const DRAFT_BASE_PREFIX = "draftBase:";
const baseKey = (sub: string, uuid: string) =>
  `${DRAFT_BASE_PREFIX}${sub}:${uuid}`;

/** Basis des Entwurfs; `null` ohne Eintrag, für andere Nutzer, bei Lesefehler. */
export async function readDraftBase(
  sub: string,
  uuid: string,
): Promise<DraftBase | null> {
  try {
    const entry = (await get(baseKey(sub, uuid))) as StoredBase | undefined;
    if (!entry || !sameUser(entry.sub, sub)) return null;
    return { revision: entry.revision, recipe: entry.recipe };
  } catch (e) {
    console.warn("[DraftBase] Lesen fehlgeschlagen", e);
    return null;
  }
}

/** Basis ablegen (ersetzt eine ältere); Fehler nur protokolliert. */
export async function writeDraftBase(
  sub: string,
  uuid: string,
  base: DraftBase,
): Promise<void> {
  const entry: StoredBase = {
    sub,
    uuid,
    revision: base.revision,
    recipe: base.recipe,
    savedAt: Date.now(),
  };
  try {
    await set(baseKey(sub, uuid), entry);
  } catch (e) {
    console.warn("[DraftBase] Schreiben fehlgeschlagen", e);
  }
}

/** Basis mit dem Entwurf löschen; Fehler nur protokolliert. */
export async function deleteDraftBase(
  sub: string,
  uuid: string,
): Promise<void> {
  try {
    await del(baseKey(sub, uuid));
  } catch (e) {
    console.warn("[DraftBase] Löschen fehlgeschlagen", e);
  }
}

/** Eintrag ohne Inhalt fürs Aufräumen (tatsächlicher Schlüssel). */
export interface StoredBaseInfo {
  key: string;
  uuid: string;
  savedAt?: number;
}

/**
 * Basen eines Nutzers, ohne die Rezepte zurückzugeben. Wirft bei Fehlern der
 * IndexedDB (der Aufrufer räumt dann nichts auf).
 */
export async function listDraftBases(sub: string): Promise<StoredBaseInfo[]> {
  const result: StoredBaseInfo[] = [];
  for (const key of await keys()) {
    if (typeof key !== "string" || !key.startsWith(DRAFT_BASE_PREFIX)) continue;
    const entry = (await get(key)) as StoredBase | undefined;
    if (!entry || !sameUser(entry.sub, sub)) continue;
    result.push({ key, uuid: entry.uuid, savedAt: entry.savedAt });
  }
  return result;
}

/** Von `listDraftBases` gefundenen Eintrag löschen (Fehler nur protokolliert). */
export async function deleteStoredBase(info: StoredBaseInfo): Promise<void> {
  try {
    await del(info.key);
  } catch (e) {
    console.warn(`[DraftBase] Löschen von "${info.key}" fehlgeschlagen`, e);
  }
}
