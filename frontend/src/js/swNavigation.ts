/**
 * Navigationen, die der Service Worker nicht mit `index.html` beantwortet
 * (W.70, `navigateFallbackDenylist` in vite.config.js). Ohne das lieferte der
 * SPA-Rückfall von `generateSW` auch für `/api/…` die App, etwa für ein Bild
 * (`/api/v1/images/<id>`), das im neuen Tab geöffnet wird: leere Seite statt
 * Bild. Danach greifen die übrigen Routen (Bilder CacheFirst) bzw. das Netz.
 */
export const NAVIGATE_FALLBACK_DENYLIST: RegExp[] = [/^\/api\//];

/** Beantwortet der SW eine Navigation zu `pathname` mit der App? */
export function usesAppShell(pathname: string): boolean {
  return !NAVIGATE_FALLBACK_DENYLIST.some((re) => re.test(pathname));
}
