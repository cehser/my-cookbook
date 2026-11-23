/**
 * Vergleich von Nutzer-IDs. Ohne Importe, damit auch Module unterhalb der
 * Auth-Schicht (`js/offlineCache.ts`) ihn ohne Importzyklus nutzen können;
 * `auth/role.ts` exportiert beides weiter.
 */

/**
 * Nutzer-ID für den Vergleich `sub` ↔ `created_by`: klein geschrieben, ohne
 * Bindestriche und geschweifte Klammern (das Backend gibt `created_by` als
 * kanonische UUID aus, der IdP liefert den `sub` womöglich anders).
 */
export function normalizeUserId(id: string): string {
  return id.toLowerCase().replace(/[-{}]/g, "");
}

/** Gleicher Nutzer? Beide IDs vorhanden und normalisiert gleich. */
export function sameUser(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return !!a && !!b && normalizeUserId(a) === normalizeUserId(b);
}
