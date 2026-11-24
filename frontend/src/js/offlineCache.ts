/**
 * Offline-Cache in IndexedDB für Rezepte, Rezeptdetails, Settings und Favoriten,
 * dazu die Vormerkung lokal angelegter Rezepte (`pendingCreates`, Änderungen
 * nur über `updatePendingCreates`).
 *
 * Einziger Zugriffspunkt auf diese Schlüssel. Der Cache ist Ersatz für die API
 * bei Offline oder API-Ausfall, keine eigene Datenquelle. Lesefehler (z. B.
 * IndexedDB im privaten Modus gesperrt) liefern `undefined`, Schreibfehler
 * werden nur protokolliert.
 *
 * Werte müssen per Structured Clone speicherbar sein: keine reaktiven
 * Vue-Proxies übergeben, sondern Kopien (`deepCopyJSON`). Das Kennzeichen
 * `listOnly` wird nie gespeichert; der Store leitet es beim Lesen der
 * Rezeptliste neu ab.
 *
 * Settings (Rolle) und Favoriten gehören einem Nutzer: Sie tragen dessen
 * `sub` und gelten beim Lesen nur für denselben angemeldeten Nutzer, sonst
 * wie „kein Cache“; `logout()` verwirft sie (`clearUserData`). Rezeptliste
 * und Details sind für alle Rollen gleich und bleiben.
 */

import { delMany, get, set, update } from "idb-keyval";
import { sameUser } from "@/auth/userId";
import { currentUserSub } from "@/auth/userManager";
import { withoutListOnly } from "@/js/recipeMapping";
import { normalizeRecipeTimes } from "@/js/recipeTime";
import type { Recipe } from "@/types/recipe";
import type { Settings } from "@/types/settings";

const KEY_RECIPES = "recipes";
const KEY_SETTINGS = "settings";
const KEY_FAVORITES = "favorites";
const KEY_PENDING_CREATES = "pendingCreates";
const recipeDetailKey = (uuid: string) => `recipe:${uuid}`;

async function read<T>(key: string): Promise<T | undefined> {
  try {
    return (await get(key)) as T | undefined;
  } catch (e) {
    console.warn(`[OfflineCache] Lesen von "${key}" fehlgeschlagen`, e);
    return undefined;
  }
}

async function write(key: string, value: unknown): Promise<void> {
  try {
    await set(key, value);
  } catch (e) {
    console.warn(`[OfflineCache] Schreiben von "${key}" fehlgeschlagen`, e);
  }
}

let knownRecipes = false;

/** Rezeptliste (Kopfdaten, Details separat). */
export async function readRecipes(): Promise<Recipe[] | undefined> {
  const recipes = await read<Recipe[]>(KEY_RECIPES);
  // Zeiten alter Stände als Text (vor U.20) in Minuten
  recipes?.forEach(normalizeRecipeTimes);
  return recipes;
}

export function writeRecipes(recipes: Recipe[]): Promise<void> {
  knownRecipes = true;
  return write(KEY_RECIPES, recipes.map(withoutListOnly));
}

/** Liegt eine Rezeptliste im Cache? (einmal gelesen, danach gemerkt) */
export async function hasCachedRecipes(): Promise<boolean> {
  if (!knownRecipes) knownRecipes = (await readRecipes()) !== undefined;
  return knownRecipes;
}

/** Vollständiges Rezept (Zutaten, Schritte) für die Offline-Anzeige. */
export async function readRecipeDetail(
  uuid: string,
): Promise<Recipe | undefined> {
  const recipe = await read<Recipe>(recipeDetailKey(uuid));
  return recipe ? normalizeRecipeTimes(recipe) : recipe;
}

export function writeRecipeDetail(recipe: Recipe): Promise<void> {
  return write(recipeDetailKey(recipe.recipe_uuid), withoutListOnly(recipe));
}

// --- Je Nutzer: Settings (Rolle) und Favoriten ---

/**
 * Eintrag eines Nutzers unter dem bisherigen Schlüssel. Altbestand (die
 * Settings bzw. die Favoritenliste ohne Hülle) hat kein `sub` und gilt als
 * fremd; die erste Server-Antwort überschreibt ihn.
 */
interface UserEntry<T> {
  sub: string;
  data: T;
}

function isUserEntry(value: unknown): value is UserEntry<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { sub?: unknown }).sub === "string" &&
    "data" in value
  );
}

/** `sub` der Sitzung; nicht lesbar zählt wie „nicht angemeldet“. */
function sessionSub(): Promise<string | null> {
  return currentUserSub().catch(() => null);
}

/** Nur für den angemeldeten Nutzer; sonst wie „kein Cache“. */
async function readOwn<T>(key: string): Promise<T | undefined> {
  const [sub, value] = await Promise.all([sessionSub(), read<unknown>(key)]);
  if (!isUserEntry(value) || !sameUser(value.sub, sub)) return undefined;
  return value.data as T;
}

/**
 * Logout hat die Nutzerdaten verworfen: Bis zum Seitenwechsel (bzw.
 * `unlockUserData`) schreibt nichts sie neu, auch kein noch laufendes Laden
 * von Settings oder Favoriten.
 */
let userDataLocked = false;

/** Ohne angemeldeten Nutzer und während des Logouts wird nichts gespeichert. */
async function writeOwn(key: string, data: unknown): Promise<void> {
  if (userDataLocked) return;
  const sub = await sessionSub();
  // Erneut prüfen: Der Logout kann während des Lesens begonnen haben
  if (!sub || userDataLocked) return;
  const entry: UserEntry<unknown> = { sub, data };
  await write(key, entry);
}

export function readSettings(): Promise<Settings | undefined> {
  return readOwn<Settings>(KEY_SETTINGS);
}

export function writeSettings(settings: Settings): Promise<void> {
  return writeOwn(KEY_SETTINGS, settings);
}

export function readFavorites(): Promise<string[] | undefined> {
  return readOwn<string[]>(KEY_FAVORITES);
}

export function writeFavorites(favorites: string[]): Promise<void> {
  return writeOwn(KEY_FAVORITES, favorites);
}

/**
 * Beim Logout: Settings und Favoriten verwerfen und weitere Schreibvorgänge
 * sperren (`unlockUserData` hebt das auf). Rezeptliste und Details bleiben
 * (für alle Rollen gleich). Fehler werden nur protokolliert.
 */
export async function clearUserData(): Promise<void> {
  userDataLocked = true;
  try {
    await delMany([KEY_SETTINGS, KEY_FAVORITES]);
  } catch (e) {
    console.warn("[OfflineCache] Löschen der Nutzerdaten fehlgeschlagen", e);
  }
}

/** Logout gescheitert bzw. Rückkehr per Zurück (bfcache): wieder schreiben. */
export function unlockUserData(): void {
  userDataLocked = false;
}

/**
 * Nur auf diesem Gerät angelegtes Rezept, das noch zum Backend muss.
 * - `sub`: angemeldeter Nutzer beim Anlegen; nur dessen Sitzung überträgt
 *   und zeigt den Eintrag
 * - `rejected`: HTTP-Status, mit dem das Backend die Übertragung abgelehnt
 *   hat (4xx außer 401/408/429, oder 409 eines fremden Rezepts); dann wird
 *   es nicht automatisch erneut gesendet
 * - `foreign`: 409, die ID gehört einem anderen Nutzer. Anders als
 *   `rejected` hebt eine Bearbeitung das nicht auf, und Löschen sendet nie
 *   ein `DELETE` (Altbestand: `rejected === 409`)
 */
export interface PendingCreate {
  recipe: Recipe;
  sub: string | null;
  rejected?: number;
  foreign?: true;
  /** Gelöscht; bleibt vorgemerkt, bis der Server das `DELETE` bestätigt. */
  deleted?: true;
  /**
   * Neues Rezept aus dem Editor (7.1): Ein 409 überschreibt nie ein
   * vorhandenes Rezept (`createWithClientId` mit `onlyNew`).
   */
  onlyNew?: true;
}

/**
 * Vormerkung, getrennt von der Rezeptliste aus der API. Anders als der
 * übrige Cache **wirft** sie Lese- und Schreibfehler: Ein Lesefehler darf
 * nicht als leere Liste gelten (sonst überschreibt der nächste Schreibvorgang
 * die Vormerkung), ein Schreibfehler nicht als gespeichert.
 */
export async function readPendingCreates(): Promise<PendingCreate[]> {
  try {
    const entries = ((await get(KEY_PENDING_CREATES)) as PendingCreate[]) ?? [];
    for (const entry of entries) {
      if (entry?.recipe) normalizeRecipeTimes(entry.recipe);
    }
    return entries;
  } catch (e) {
    console.warn(`[OfflineCache] Lesen der Vormerkung fehlgeschlagen`, e);
    throw e;
  }
}

const storablePending = (entries: PendingCreate[]) =>
  entries.map((e) => ({ ...e, recipe: withoutListOnly(e.recipe) }));

/**
 * Ergebnis einer Änderung der Vormerkung: `next` ist die neue Liste
 * (fehlt: nichts schreiben), `result` gibt `updatePendingCreates` zurück.
 */
export interface PendingChange<T> {
  next?: PendingCreate[];
  result: T;
}

/**
 * Vormerkung in **einer** IDB-readwrite-Transaktion lesen, ändern und
 * schreiben (`idb-keyval` `update()`, W.55): IndexedDB führt solche
 * Transaktionen auch über Tabs hinweg nacheinander aus, keine Änderung geht
 * verloren. `change` muss synchron sein (ein `await` beendete die
 * Transaktion); alles Asynchrone vorher auflösen. Lese- und Schreibfehler
 * sowie Ausnahmen aus `change` werden geworfen, dann wird nichts
 * geschrieben.
 */
export async function updatePendingCreates<T>(
  change: (entries: PendingCreate[]) => PendingChange<T>,
): Promise<T> {
  let outcome: PendingChange<T> | undefined;
  try {
    await update(KEY_PENDING_CREATES, (old: unknown) => {
      const entries = (old as PendingCreate[] | undefined) ?? [];
      for (const entry of entries) {
        if (entry?.recipe) normalizeRecipeTimes(entry.recipe);
      }
      outcome = change(entries);
      return outcome.next ? storablePending(outcome.next) : old;
    });
  } catch (e) {
    console.warn(`[OfflineCache] Änderung der Vormerkung fehlgeschlagen`, e);
    throw e;
  }
  return outcome!.result;
}
