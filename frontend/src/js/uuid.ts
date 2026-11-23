const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Gültige UUID als Rezept-ID; die Nil-UUID lehnt das Backend ab (422). */
export function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" && UUID_RE.test(value) && !/^[0-]+$/.test(value)
  );
}

/**
 * Generate a UUID v4 (random UUID); without `crypto.randomUUID` a fallback
 * based on `Math.random`.
 * Public Domain/MIT
 */
export function generateUUID(): string {
  // Kryptografisch zufällig, wo verfügbar (sicherer Kontext, also HTTPS)
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  let d = new Date().getTime();

  if (
    typeof performance !== "undefined" &&
    typeof performance.now === "function"
  ) {
    d += performance.now(); // use high-precision timer if available
  }

  const newGuid = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
    /[xy]/g,
    (c) => {
      const r = ((d + Math.random() * 16) % 16) | 0;
      d = Math.floor(d / 16);
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    },
  );

  return newGuid;
}
