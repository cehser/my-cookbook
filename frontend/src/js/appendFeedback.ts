/**
 * Meldungen und Ziel-ID nach `recipeStore.appendRecipe` für alle Aufrufer,
 * dazu die Meldungen nach der Übertragung vorgemerkter Rezepte und nach
 * einem gescheiterten Löschen oder Speichern.
 */

import {
  ApiError,
  ApiTimeoutError,
  ConflictError,
  OfflineError,
  serverDetail,
} from "@/api/client";
import { IncompleteRecipeError } from "@/js/recipeMapping";
import type { AppendResult } from "@/store/recipeStore";
import {
  ExistingRecipeError,
  LocalReadError,
  LocalSaveError,
  NotSignedInError,
} from "@/store/pendingCreates";
import type { TransferReport } from "@/store/createTransfer";
import { LostAnswerError } from "@/store/saveRecipe";
import type { Recipe } from "@/types/recipe";
import type { ConfirmOptions } from "@/composables/useConfirm";

/**
 * Vorgemerkt: wird übertragen, sobald eine gültige Sitzung besteht (beim
 * Start, wieder online, App im Vordergrund; Konzept 12 3.6).
 */
export const LOCAL_PENDING_TEXT =
  "Auf diesem Gerät gespeichert, wird übertragen, sobald eine Verbindung besteht.";

/**
 * Bearbeitung einer vorgemerkten Änderung mit Konflikt bzw. auf dem Server
 * gelöscht (12.6): bleibt auf diesem Gerät, bis entschieden ist.
 */
export const LOCAL_DECISION_TEXT =
  "Auf diesem Gerät gespeichert. Übertragen wird erst nach deiner " +
  "Entscheidung (Kennzeichen am Rezept).";

/**
 * Bearbeitung mit offenem Eintrag bei bestehender Verbindung (Nacharbeit 1):
 * Der Eintrag geht gleich raus; „sobald eine Verbindung besteht“ wäre falsch.
 */
export const LOCAL_SENDING_TEXT =
  "Auf diesem Gerät gespeichert, wird jetzt übertragen.";

/**
 * Geöffnetes Rezept durch eine neuere Fassung vom Server ersetzt (W.87,
 * Nacharbeit 1): nur bei anderem Inhalt, neutral (`info`).
 */
export const RECIPE_UPDATED_TEXT = "Rezept wurde aktualisiert.";

/**
 * Klartext-`detail` einer Backend-Antwort (FastAPI: `{"detail": "…"}`), etwa
 * die 422 „Zutaten und Schritte würden geleert …“. Validierungsfehler haben
 * eine Liste als `detail` und ergeben `null`.
 */
function serverReason(body: unknown): string | null {
  const detail = serverDetail(body);
  if (typeof detail === "string" && detail.trim()) {
    return detail.trim().replace(/\.+$/, "");
  }
  return null;
}

/** Grund bei `ConflictError` (Glossar 6.6: „inzwischen geändert“). */
const CONFLICT_REASON =
  "Es wurde inzwischen geändert, angezeigt ist jetzt der aktuelle Stand";

/** Grund einer Ablehnung durch das Backend bzw. einer abgelaufenen Sitzung. */
function rejectReason(error: unknown): string {
  if (error instanceof LocalSaveError) {
    return "konnte auf diesem Gerät nicht gespeichert werden";
  }
  if (error instanceof LocalReadError) {
    return "auf diesem Gerät nicht lesbar";
  }
  if (error instanceof NotSignedInError) return "Bitte anmelden";
  if (error instanceof ExistingRecipeError) {
    return "ein Rezept mit dieser ID gibt es schon, es wurde inzwischen bearbeitet";
  }
  if (error instanceof IncompleteRecipeError) {
    return "Rezept nicht vollständig geladen";
  }
  if (error instanceof LostAnswerError) {
    return "die Antwort des Servers ging wiederholt verloren, bitte erneut speichern";
  }
  if (
    error instanceof OfflineError ||
    error instanceof ApiTimeoutError ||
    error instanceof TypeError
  ) {
    return "keine Verbindung zum Server";
  }
  if (!(error instanceof ApiError)) return "unbekannter Fehler";
  // Bedingtes Speichern (12.4): Ein anderer hat inzwischen gespeichert
  if (error instanceof ConflictError) return CONFLICT_REASON;
  if (error.status === 401) return "Bitte neu anmelden";
  if (error.status === 403) return "keine Berechtigung";
  if (error.status === 409) return "ID bereits vergeben";
  if (error.status === 422)
    return serverReason(error.detail) ?? "Rezeptdaten ungültig";
  return `Fehler ${error.status}`;
}

/**
 * Fehlermeldung, wenn das Anlegen scheiterte (4xx, Sitzung abgelaufen,
 * Vormerkung nicht speicherbar).
 */
export function appendFailedMessage(error: unknown): string {
  return `Rezept nicht angelegt: ${rejectReason(error)}.`;
}

/**
 * Angelegt, aber der PUT der letzten Änderung wurde abgelehnt. Traf er auf
 * einen fremden Stand, bleibt die Änderung als Konflikt auf diesem Gerät
 * (12.5/12.6) und wartet auf die Entscheidung.
 */
function updateRejectedMessage(error: unknown, name?: string): string {
  const what = name ? `Rezept „${name}“` : "Rezept";
  if (error instanceof ConflictError) {
    return (
      `${what} angelegt, letzte Änderung nicht übertragen: Es wurde ` +
      "inzwischen geändert. Deine Fassung bleibt auf diesem Gerät " +
      "(Kennzeichen „Konflikt“) und wartet auf deine Entscheidung."
    );
  }
  return `${what} angelegt, letzte Änderung nicht übertragen: ${rejectReason(error)}.`;
}

/** Rückfrage vor dem Widerrufen eines geteilten Links (Rezeptansicht, Verwaltung). */
export function revokeShareConfirmOptions(
  name: string | undefined,
): ConfirmOptions {
  return {
    title: name ? `Link für „${name}“ widerrufen?` : "Link widerrufen?",
    text: "Wer den Link hat, kann das Rezept danach nicht mehr öffnen.",
    confirmLabel: "Widerrufen",
    cancelLabel: "Behalten",
    danger: true,
  };
}

/**
 * Rückfrage beim Abmelden (12.9, O9). `open`: noch nicht übertragene
 * Vormerkungen des Nutzers (`store.pendingSummary`); sie bleiben in jedem
 * Fall auf diesem Gerät beim Nutzer.
 */
export function logoutConfirmOptions(open: number): ConfirmOptions {
  const labels = {
    confirmLabel: "Abmelden",
    cancelLabel: "Angemeldet bleiben",
  };
  if (open <= 0) return { title: "Abmelden?", ...labels };
  const text =
    open === 1
      ? "1 Änderung ist noch nicht übertragen. Sie bleibt auf diesem Gerät erhalten."
      : `${open} Änderungen sind noch nicht übertragen. Sie bleiben auf diesem Gerät erhalten.`;
  return { title: "Trotzdem abmelden?", text, ...labels };
}

/** Fehlermeldung, wenn das Löschen scheiterte; das Rezept bleibt. */
export function deleteFailedMessage(error: unknown, name?: string): string {
  const what = name ? `Rezept „${name}“` : "Rezept";
  return `${what} nicht gelöscht: ${rejectReason(error)}.`;
}

/** Fehlermeldung, wenn `setRecipe` bzw. `setRecipeTags` scheiterte. */
export function saveFailedMessage(error: unknown): string {
  // Offline nicht vormerkbar (12.6, Konzept 12 3.6)
  if (error instanceof LocalSaveError) {
    return (
      "Rezept nicht gespeichert: Speicher auf diesem Gerät nicht verfügbar. " +
      "Der Entwurf bleibt erhalten."
    );
  }
  if (error instanceof IncompleteRecipeError) {
    return (
      "Rezept nicht gespeichert: Es ist nur unvollständig geladen " +
      "(ohne Zutaten und Schritte). Bitte neu laden und erneut bearbeiten."
    );
  }
  return `Rezept nicht gespeichert: ${rejectReason(error)}.`;
}

/**
 * Toast-Variante zu `saveFailedMessage`: „inzwischen geändert“ ist kein
 * Fehler, sondern ein Hinweis (`warning`), sonst `danger`.
 */
export function saveFailedVariant(error: unknown): "warning" | "danger" {
  return error instanceof ConflictError ? "warning" : "danger";
}

/**
 * Fehlermeldung, wenn „Bild übernehmen“ scheiterte; `imageurl` bleibt. Das
 * Backend nennt den Grund als Klartext (422: kein Bild, zu groß, internes
 * Ziel; 502: nicht erreichbar).
 */
export function adoptImageFailedMessage(error: unknown): string {
  if (
    error instanceof ApiError &&
    (error.status === 409 || error.status === 422 || error.status === 502)
  ) {
    const reason = serverReason(error.detail);
    if (reason) return `Bild nicht übernommen: ${reason}.`;
  }
  return `Bild nicht übernommen: ${rejectReason(error)}.`;
}

/**
 * Nährwerte nicht geschätzt (13.2): Grund vom Server (409 inzwischen
 * geändert, 422 ohne Zutaten, 429/502/503/504 von der KI), sonst wie beim
 * Speichern.
 */
export function nutritionFailedMessage(error: unknown): string {
  if (error instanceof ApiTimeoutError) {
    return "Nährwerte nicht geschätzt: Die KI braucht zu lange, bitte erneut versuchen.";
  }
  if (
    error instanceof ApiError &&
    [409, 422, 429, 502, 503, 504].includes(error.status)
  ) {
    const reason = serverReason(error.detail);
    if (reason) return `Nährwerte nicht geschätzt: ${reason}.`;
  }
  return `Nährwerte nicht geschätzt: ${rejectReason(error)}.`;
}

/**
 * Bearbeitung eines vorgemerkten Rezepts, das der Server als fremd abgelehnt
 * hat (`stillRejected`): bleibt nur auf diesem Gerät, wird nicht übertragen.
 */
export const LOCAL_REJECTED_TEXT =
  "Nur auf diesem Gerät gespeichert. Der Server hat das Rezept abgelehnt " +
  "(ID gehört einem anderen Rezept), es wird nicht übertragen.";

/** Toasts nach einer Übertragung: Erfolg gesammelt, Ablehnung je Rezept. */
export function transferToasts(
  report: TransferReport,
): { message: string; variant: "success" | "warning" }[] {
  const toasts: { message: string; variant: "success" | "warning" }[] = [];
  if (report.transferred > 0) {
    const n = report.transferred;
    toasts.push({
      message: n === 1 ? "1 Rezept übertragen." : `${n} Rezepte übertragen.`,
      variant: "success",
    });
  }
  for (const { recipe_name, error } of report.rejected) {
    toasts.push({
      message:
        `Rezept „${recipe_name}“ nicht übertragen: ${rejectReason(error)}. ` +
        "Es bleibt auf diesem Gerät; nach einer Bearbeitung wird es erneut versucht.",
      variant: "warning",
    });
  }
  for (const { recipe_name, error } of report.updateRejected) {
    toasts.push({
      message: updateRejectedMessage(error, recipe_name),
      variant: "warning",
    });
  }
  return toasts;
}

/** Zähler der Übertragung vorgemerkter Änderungen (12.6). */
export interface UpdateCounts {
  transferred: number;
  rejected: number;
  conflicts: number;
  gone: number;
}

/**
 * Toasts nach der Übertragung vorgemerkter Änderungen (12.6, 3.6):
 * übertragen, abgelehnt, Entscheidung nötig (`decide`: Knopf „Ansehen“).
 */
export function updateTransferToasts(report: UpdateCounts): {
  message: string;
  variant: "success" | "warning";
  decide?: boolean;
}[] {
  const count = (n: number) => (n === 1 ? "1 Änderung" : `${n} Änderungen`);
  const toasts: {
    message: string;
    variant: "success" | "warning";
    decide?: boolean;
  }[] = [];
  if (report.transferred > 0) {
    toasts.push({
      message: `${count(report.transferred)} übertragen.`,
      variant: "success",
    });
  }
  if (report.rejected > 0) {
    toasts.push({
      message:
        `${count(report.rejected)} abgelehnt. ` +
        (report.rejected === 1 ? "Sie bleibt" : "Sie bleiben") +
        " auf diesem Gerät (Kennzeichen „Vom Server abgelehnt“).",
      variant: "warning",
    });
  }
  const decide = report.conflicts + report.gone;
  if (decide > 0) {
    toasts.push({
      message:
        decide === 1
          ? "1 Änderung braucht deine Entscheidung."
          : `${decide} Änderungen brauchen deine Entscheidung.`,
      variant: "warning",
      decide: true,
    });
  }
  return toasts;
}

/** Toast zum Ergebnis: Erfolg, Hinweis „nur auf diesem Gerät“ oder Fehler. */
export function appendToast(
  result: AppendResult,
  successText: string,
): { message: string; variant: "success" | "warning" | "danger" } {
  switch (result.status) {
    case "created":
      if (result.updateError !== undefined) {
        return {
          message: updateRejectedMessage(result.updateError),
          variant: "warning",
        };
      }
      return { message: successText, variant: "success" };
    case "local":
      return {
        message: `${successText} ${LOCAL_PENDING_TEXT}`,
        variant: "warning",
      };
    case "failed":
      return { message: appendFailedMessage(result.error), variant: "danger" };
  }
}

/**
 * ID für Navigation und Upload: bei `created` die Backend-ID, sonst die
 * lokale UUID; bei `failed` `null` (nicht navigieren).
 */
export function appendedId(
  result: AppendResult,
  recipe: Recipe,
): string | null {
  if (result.status === "created") return result.detail.id;
  if (result.status === "local") return recipe.recipe_uuid;
  return null;
}
