/**
 * Workbox-Plugin-Callback `cacheWillUpdate` für den Runtime-Cache
 * `pdf-export` (vite.config.js): nur Antworten mit passendem Typ cachen.
 * Liefert der Server für eine alte Chunk-URL `index.html` (SPA-Fallback),
 * darf das nie unter der Chunk-URL im CacheFirst-Cache landen.
 *
 * Wird von `generateSW` per `toString()` in den Service Worker kopiert:
 * keine Importe, keine Bezüge nach außen.
 */
export async function assetCacheWillUpdate({
  request,
  response,
}: {
  request: Request;
  response: Response;
}): Promise<Response | null> {
  if (response.status !== 200) return null;
  const type = (response.headers.get("content-type") || "").toLowerCase();
  if (type.startsWith("text/html")) return null;
  const path = new URL(request.url).pathname;
  if (path.endsWith(".js"))
    return type.includes("javascript") ? response : null;
  return response;
}
