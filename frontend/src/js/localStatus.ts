/**
 * Kennzeichen lokaler Stände an Karte und Rezeptkopf (`LocalStatusBadge`,
 * Quelle `store.localStatus`). Begriffe nach Glossar 6.6 (O11).
 *
 * - `pending`/`rejected`: vorgemerkte Anlage (nie übertragen) bzw. vom Server
 *   abgelehnt (`pendingCreates`)
 * - `changed`/`conflict`/`gone`/`updateRejected`: vorgemerkte Änderung eines
 *   Serverrezepts (`pendingUpdates`, 12.6)
 */
export type LocalStatus =
  "pending" | "rejected" | "changed" | "conflict" | "gone" | "updateRejected";

export const LOCAL_STATUS_TEXT: Record<LocalStatus, string> = {
  pending: "Nur auf diesem Gerät",
  rejected: "Vom Server abgelehnt",
  changed: "Geändert auf diesem Gerät",
  conflict: "Konflikt",
  gone: "Auf dem Server gelöscht",
  updateRejected: "Vom Server abgelehnt",
};

/**
 * Kurztexte an der Karte (Nacharbeit 1, Master-Vorgabe): passen auf schmale
 * Karten ohne Kürzen; voller Text und Grund im Rezeptkopf und im Sheet.
 */
export const LOCAL_STATUS_SHORT_TEXT: Record<LocalStatus, string> = {
  pending: "Nur auf diesem Gerät",
  rejected: "Abgelehnt",
  changed: "Geändert",
  conflict: "Konflikt",
  gone: "Gelöscht",
  updateRejected: "Abgelehnt",
};

/** Braucht eine Entscheidung im Sheet (Kennzeichen als Knopf, 12.6). */
export function needsDecision(status: LocalStatus | null | undefined): boolean {
  return (
    status === "conflict" || status === "gone" || status === "updateRejected"
  );
}

/** Rot statt gelb: abgelehnt bzw. Entscheidung nötig. */
export function isAlertStatus(status: LocalStatus): boolean {
  return status === "rejected" || needsDecision(status);
}

/** Vorgemerkte Änderung eines Serverrezepts (nicht: vorgemerkte Anlage). */
export function isChangeStatus(
  status: LocalStatus | null | undefined,
): boolean {
  return (
    status === "changed" ||
    status === "conflict" ||
    status === "gone" ||
    status === "updateRejected"
  );
}
