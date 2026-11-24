/**
 * Favoriten im Store: Liste laden und Stern speichern (W.54).
 *
 * Die Vormerkung selbst liegt in `store/pendingFavorites.ts`, ihre
 * Übertragung in `store/transferRun.ts`. Der Store reicht Liste, `sub` und
 * Vormerk-IDs über `FavoriteHost` herein und hat nur dünne Aktionen.
 */

import { isClientError } from "@/api/client";
import { favoritesApi } from "@/api/favorites";
import { isAuthenticated } from "@/auth/session";
import { readFavorites, writeFavorites } from "@/js/offlineCache";
import {
  noteFavorite,
  readPendingFavorites,
  sendFavorite,
  withPendingFavorites,
  type FavoriteAction,
  type PendingFavorite,
} from "@/store/pendingFavorites";
import type { DataSource } from "@/store/recipeStore";

export interface FavoriteHost {
  /** Aktuelle Favoriten des Stores */
  favorites: () => string[];
  setFavorites: (favorites: string[]) => void;
  /** `recipeStore.knownSub` */
  knownSub: () => Promise<string | null>;
  /** Rezept vorgemerkt (noch nicht angelegt)? Dann wartet der Stern. */
  isPending: (uuid: string) => boolean;
}

/** Vorgemerkte Favoriten des Nutzers; ohne `sub` oder nicht lesbar: leer. */
export async function ownPendingFavorites(
  host: FavoriteHost,
): Promise<PendingFavorite[]> {
  const sub = await host.knownSub();
  if (!sub) return [];
  try {
    return await readPendingFavorites(sub);
  } catch (e) {
    console.warn("Pending favorites not readable", e);
    return [];
  }
}

/**
 * Favoriten aus API bzw. Cache, überlagert mit den offenen Vormerkungen
 * des Nutzers: Ein noch nicht übertragener Stern bleibt sichtbar.
 */
export async function loadFavorites(
  host: FavoriteHost,
  useApi: boolean,
): Promise<DataSource> {
  if (useApi) {
    try {
      const favorites = await favoritesApi.list();
      const pending = await ownPendingFavorites(host);
      host.setFavorites(withPendingFavorites(favorites, pending));
      void writeFavorites([...host.favorites()]);
      return "api";
    } catch (e) {
      if (isClientError(e)) {
        host.setFavorites([]);
        return "api";
      }
      console.warn("Failed to load favorites from API, falling back to IDB", e);
    }
  }
  const val = await readFavorites();
  if (!val) return "none";
  host.setFavorites(withPendingFavorites(val, await ownPendingFavorites(host)));
  return "cache";
}

/**
 * Stern (schon im Store gesetzt) vormerken und mit gültiger Sitzung
 * senden. Ein vorgemerktes (nicht angelegtes) Rezept wartet auf die
 * Übertragung. Fehler bleiben still: Ohne `sub` bzw. IndexedDB gilt der
 * Stern nur, bis die nächste Serverliste kommt (wie vor W.54).
 */
export async function saveFavorite(
  host: FavoriteHost,
  uuid: string,
  action: FavoriteAction,
): Promise<void> {
  // Aus dem Store, nicht aus dem Cache: Der kann fremd oder leer sein
  void writeFavorites([...host.favorites()]);
  const sub = await host.knownSub();
  if (sub) {
    try {
      await noteFavorite(sub, uuid, action);
    } catch (e) {
      console.warn("Favorite not persisted", e);
    }
  }
  if (host.isPending(uuid) || !(await isAuthenticated())) return;
  try {
    await sendFavorite(sub, uuid, action);
  } catch (e) {
    console.warn("Sent favorite not cleared", e);
  }
}
