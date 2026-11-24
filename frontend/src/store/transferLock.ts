/**
 * Ein Übertragungslauf zur Zeit über alle Tabs (W.55, Konzept 12 3.1 O13).
 *
 * `recipeStore.transferPending` läuft ganz (fällige Löschungen, Anlagen,
 * Favoriten, Uploads; ab 12.5 auch Änderungen) unter dem exklusiven Web Lock
 * `my-cookbook-transfer`. Hält ein anderer Tab (oder ein früherer Aufruf in
 * diesem Tab) den Lock, wird nicht gewartet, sondern übersprungen
 * (`ifAvailable`): Der laufende Lauf erledigt es, der nächste Auslöser
 * versucht es erneut. Ohne `navigator.locks` (iOS < 15.4, happy-dom) läuft
 * `fn` direkt, wie vor W.55. Eine Exception in `fn` gibt den Lock frei
 * (Web-Locks-Semantik) und wird weitergereicht. Muster: `withRenewLock` in
 * `auth/session.ts`.
 */

/** Web-Lock-Name: ein Übertragungslauf zur Zeit über alle Tabs. */
export const TRANSFER_LOCK = "my-cookbook-transfer";

/** `ran: false`: Lock war belegt, `fn` lief nicht. */
export type LockedRun<T> = { ran: true; value: T } | { ran: false };

/** Führt `fn` unter dem Übertragungs-Lock aus oder überspringt. */
export async function withTransferLock<T>(
  fn: () => Promise<T>,
): Promise<LockedRun<T>> {
  const locks = (navigator as Navigator & { locks?: LockManager | null }).locks;
  if (!locks?.request) return { ran: true, value: await fn() };
  return locks.request(
    TRANSFER_LOCK,
    { mode: "exclusive", ifAvailable: true },
    async (lock): Promise<LockedRun<T>> =>
      lock ? { ran: true, value: await fn() } : { ran: false },
  );
}
