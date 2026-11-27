/**
 * Änderung an einem bestehenden Rezept speichern, ohne die Liste anzufassen.
 *
 * Der Store übernimmt die Änderung erst nach `saved` bzw. `local` in Liste
 * und Cache; bei `failed` bleibt alles beim alten Stand und der Aufrufer
 * meldet den Grund (`saveFailedMessage`).
 */

import {
  ApiError,
  ConflictError,
  isClientError,
  OfflineError,
} from "@/api/client";
import { detailToRecipe, IncompleteRecipeError } from "@/js/recipeMapping";
import { readRecipeDetailEntry } from "@/js/offlineCache";
import { sameRecipeContent } from "@/js/recipeCompare";
import {
  recipeApi,
  type RecipeDetail,
  type RecipeUpdatePayload,
} from "@/api/recipes";
import {
  currentUserSub,
  ensureAuth,
  loginFollows,
  type AuthState,
} from "@/auth/session";
import {
  LocalReadError,
  LocalSaveError,
  updatePending,
} from "@/store/pendingCreates";
import {
  queueTagsEntry,
  queueUpdateEntry,
  readPendingUpdate,
  type SentRevisions,
  type UpdateBase,
  type UpdateState,
} from "@/store/pendingUpdates";
import type { Recipe } from "@/types/recipe";

/**
 * Vorgemerkte Änderung eines Serverrezepts (12.6, `pendingUpdates`):
 * `changeId` ist die Revision, die der Server nach der Übertragung trägt
 * (Basis des Editors), `state` die Markierung danach (`conflict`, `gone`
 * bleiben bei einer Bearbeitung).
 */
export interface LocalUpdate {
  changeId: string;
  state?: UpdateState;
  /** `added`: neu vorgemerkt (offline, Ausfall); `edited`: Eintrag war offen */
  queued: "added" | "edited";
  /** Wird jetzt übertragen (Sitzung, Eintrag war offen; setzt der Store) */
  sending?: boolean;
  /**
   * Vorgemerkte vollständige Fassung (nur Tag-Änderung an der Karte, T-B,
   * 12.9): Die Liste zeigt sie statt der Listenzeile (Überlagerung)
   */
  recipe?: Recipe;
}

/**
 * Nur die Tags einer Listenzeile ändern (Karte, `setRecipeTags`, 12.9 T-B).
 * Online geht `payload` (nur `tags`) raus. Vorgemerkt wird nie die
 * Listenzeile, sondern die vollständige Fassung mit diesen Tags: offener
 * Eintrag, sonst Detail-Cache mit Revision (Basis). Ohne beides `failed`.
 */
export interface TagChange {
  tags: readonly string[];
}

/**
 * Ergebnis von `setRecipe` bzw. `setRecipeTags`:
 * - `saved`: Der Server hat die Änderung (`detail` ist seine Antwort)
 * - `local`: nur auf diesem Gerät gespeichert, wird übertragen: ein
 *   vorgemerktes Rezept (nur in der Vormerkung geändert; `stillRejected`:
 *   fremdes 409, die Ablehnung bleibt trotz Bearbeitung) bzw. seit 12.6 eine
 *   vorgemerkte Änderung eines Serverrezepts (`update`)
 * - `failed`: nicht gespeichert (`ApiError` 4xx, 401 bei abgelehnter
 *   Sitzung, `LocalReadError`, `LocalSaveError`; ohne Verbindung nur, wenn
 *   nichts vorgemerkt werden kann: `OfflineError`, `ApiTimeoutError`,
 *   `TypeError`, 5xx; beim bedingten Speichern `ConflictError` mit der
 *   aktuellen Fassung, 12.4)
 */
export type SaveResult =
  | { status: "saved"; detail?: RecipeDetail }
  | { status: "local"; stillRejected?: boolean; update?: LocalUpdate }
  | { status: "failed"; error: unknown };

/**
 * Ergebnis von `saveChange`: `saved` trägt immer die Antwort des `PUT`
 * (der Detail-Cache braucht deren Revision, 12.3).
 */
export type SaveChangeResult =
  | { status: "saved"; detail: RecipeDetail }
  | Exclude<SaveResult, { status: "saved" }>;

/**
 * Bedingtes Speichern (12.4): `baseRevision` ist die Revision, auf der die
 * Änderung beruht, `revision` die neue (frisch je Versuch). `baseRevision`
 * `null`: Basis ohne Revision (Altentwurf, Detail-Cache vor 12.3, O17).
 */
export interface SaveCondition {
  baseRevision: string | null;
  revision: string;
  /**
   * Seit der Basis gesendete Revisionen des Editors, einschließlich
   * `revision` (12.6): Geht der PUT verloren, übernimmt sie die Vormerkung.
   */
  sent?: readonly string[];
  /** Fassung zur Basis (Vormerkung offline, 12.6); fehlt: Detail-Cache */
  baseRecipe?: Recipe | null;
}

/** Was `saveChange` über das Rezept schon weiß (Store-Zustand). */
export interface KnownState {
  /** Vorgemerkte Anlage (`pendingIds`) */
  pending: boolean;
  /** Offene vorgemerkte Änderung (`updateStates`, 12.6) */
  update?: boolean;
}

/**
 * Speichern abgebrochen: Auch der letzte von drei PUTs traf auf
 * die eigene, früher gesendete Revision (Antworten gingen wiederholt
 * verloren). Kein Konflikt; die Basis ist danach der Stand des Servers.
 */
export class LostAnswerError extends Error {
  constructor() {
    super("Antwort des Servers wiederholt verloren");
    this.name = "LostAnswerError";
  }
}
/** Fehler ohne gültige Sitzung: Login folgt → 401, sonst offline. */
export function sessionError(auth: AuthState): Error {
  return loginFollows(auth)
    ? new ApiError(401, "Sitzung abgelaufen")
    : new OfflineError();
}

/**
 * Vorgemerkt: nur die Vormerkung ändern (das Backend kennt das Rezept noch
 * nicht). Ist die Vormerkung nicht lesbar, scheitert das nur für ein bekannt
 * vorgemerktes Rezept (`known.pending`), sonst geht es zur API.
 *
 * Offene vorgemerkte Änderung (12.6): Die Bearbeitung ändert nur den
 * Eintrag (`local` mit `update`), ohne PUT; übertragen wird in der Reihe der
 * Übertragung (Basis des Eintrags). Ist `pendingUpdates` nicht lesbar,
 * scheitert das nur bei bekannt offenem Eintrag (`known.update`).
 *
 * Sonst `PUT` mit `payload`, nur mit gültiger Sitzung. Mit `condition`
 * bedingt (12.4): Der PUT trägt `base_revision` und `revision`; hat der
 * Server inzwischen eine andere Revision, `failed` mit `ConflictError`
 * (aktuelle Fassung in `current`). Ohne Basis-Revision holt er zuerst die
 * Serverfassung: Weicht ihr Inhalt von `recipe` ab, gilt das als Konflikt
 * (`ConflictError` ohne PUT); sonst wird gegen ihre Revision gespeichert.
 * `nutrition` bleibt in jedem Fall beim Server (13.2).
 *
 * **Offline speichern** (12.6, Konzept 12 3.1): Sitzung `offline` (bzw.
 * `rejected` ohne Netz) oder Ausfall des PUT (Timeout, 5xx, `TypeError`) →
 * Vormerkung in `pendingUpdates` mit der Basis aus `condition`, `local`. Ging
 * der PUT schon raus, übernimmt der Eintrag dieselbe Revision (`sent`).
 * Vorgemerkt wird nur ein vollständiges Rezept mit Basis-Revision; sonst
 * (Listenzeile, Basis ohne Revision, ohne `sub`) bleibt es bei `failed` mit
 * dem Grund. `rejected` mit Netz → `failed` (401, Login folgt). Ist die
 * Vormerkung nicht schreibbar, `failed` mit `LocalSaveError`.
 *
 * `tagChange` (Karte, 12.9 T-B): `recipe` ist die Listenzeile; vorgemerkt
 * wird statt ihrer die vollständige Fassung (`TagChange`).
 */
export async function saveChange(
  recipe: Recipe,
  payload: RecipeUpdatePayload,
  known: KnownState,
  condition?: SaveCondition,
  tagChange?: TagChange,
): Promise<SaveChangeResult> {
  const uuid = recipe.recipe_uuid;
  if (!uuid) return { status: "failed", error: new Error("Rezept ohne ID") };
  try {
    const updated = await updatePending(recipe);
    if (updated) {
      return updated.stillRejected
        ? { status: "local", stillRejected: true }
        : { status: "local" };
    }
  } catch (e) {
    if (known.pending) {
      return { status: "failed", error: new LocalReadError(e) };
    }
  }
  const sub = await currentUserSub().catch(() => null);
  const open = await openUpdate(sub, uuid, known.update === true);
  if (open instanceof LocalReadError) return { status: "failed", error: open };
  if (open && sub) {
    return tagChange
      ? queueTags(sub, uuid, tagChange, null, new LocalSaveError(null))
      : queueLocal(sub, recipe, null);
  }
  const auth = await ensureAuth();
  if (auth !== "valid") {
    const error = sessionError(auth);
    if (loginFollows(auth)) return { status: "failed", error };
    return tagChange
      ? queueTagsOffline(sub, uuid, tagChange, condition, error)
      : queueOffline(sub, recipe, condition, error);
  }
  let sent = false;
  try {
    let body = payload;
    if (condition) {
      let base = condition.baseRevision;
      if (base === null) {
        const server = await recipeApi.get(uuid);
        if (!sameRecipeContent(detailToRecipe(server), recipe)) {
          return {
            status: "failed",
            error: new ConflictError(null, server, true),
          };
        }
        base = server.revision;
      }
      body = { ...payload, base_revision: base, revision: condition.revision };
    }
    sent = true;
    return { status: "saved", detail: await recipeApi.update(uuid, body) };
  } catch (e) {
    console.warn("Failed to update recipe via API", e);
    if (!sent || !isOutage(e)) return { status: "failed", error: e };
    // 401 nach gescheiterter Erneuerung: neu anmelden statt vormerken
    if (
      e instanceof ApiError &&
      e.status === 401 &&
      loginFollows(await ensureAuth())
    ) {
      return { status: "failed", error: e };
    }
    return tagChange
      ? queueTagsOffline(sub, uuid, tagChange, condition, e, true)
      : queueOffline(sub, recipe, condition, e, true);
  }
}

/** Ausfall statt Ablehnung: offline, Timeout, 5xx, `TypeError`, 401/408/429. */
function isOutage(e: unknown): boolean {
  return !(e instanceof ConflictError) && !isClientError(e);
}

/**
 * Offener Eintrag in `pendingUpdates`? Lesefehler: `LocalReadError`, wenn
 * der Eintrag bekannt offen ist (`known`), sonst wie ohne Eintrag.
 */
async function openUpdate(
  sub: string | null,
  uuid: string,
  known: boolean,
): Promise<boolean | LocalReadError> {
  if (!sub) return known ? new LocalReadError(null) : false;
  try {
    return (await readPendingUpdate(sub, uuid)) !== null;
  } catch (e) {
    return known ? new LocalReadError(e) : false;
  }
}

/** In `pendingUpdates` vormerken; `failed` mit `LocalSaveError` bei Fehlern. */
async function queueLocal(
  sub: string,
  recipe: Recipe,
  base: UpdateBase | null,
  sent?: SentRevisions,
): Promise<SaveChangeResult> {
  try {
    const queued = await queueUpdateEntry(sub, recipe, base, Date.now(), sent);
    if (queued.outcome === "missing" || !queued.changeId) {
      // Eintrag inzwischen weg und keine Basis: nicht gespeichert
      return { status: "failed", error: new LocalSaveError(null) };
    }
    const update: LocalUpdate = {
      changeId: queued.changeId,
      queued: queued.outcome,
    };
    if (queued.state) update.state = queued.state;
    return { status: "local", update };
  } catch (e) {
    console.warn("Change not kept on this device", e);
    const error =
      e instanceof IncompleteRecipeError ? e : new LocalSaveError(e);
    return { status: "failed", error };
  }
}

/**
 * Ohne Verbindung bzw. nach Ausfall des PUT vormerken (12.6). Ohne
 * vollständiges Rezept, Basis-Revision oder `sub` `failed` mit `error`.
 * `afterSend`: Der PUT ging raus, seine Revision geht in den Eintrag.
 */
async function queueOffline(
  sub: string | null,
  recipe: Recipe,
  condition: SaveCondition | undefined,
  error: unknown,
  afterSend = false,
): Promise<SaveChangeResult> {
  const revision = condition?.baseRevision;
  if (!sub || !revision || recipe.listOnly) return { status: "failed", error };
  // Ohne echte Basis (weder aus dem Editor noch im Detail-Cache) nie die
  // eigene Fassung als Serverstand ausgeben: als unbekannt markieren,
  // „Meine verwerfen“ lädt dann vom Server (Nacharbeit 1)
  const known =
    condition.baseRecipe ??
    (await readRecipeDetailEntry(recipe.recipe_uuid).catch(() => null))?.recipe;
  const base: UpdateBase = known
    ? { recipe: known, revision }
    : { recipe, revision, unknown: true };
  return queueLocal(sub, recipe, base, sentOf(condition, afterSend));
}

/** Ging der PUT raus, übernimmt der Eintrag seine Revision (12.6). */
function sentOf(
  condition: SaveCondition | undefined,
  afterSend: boolean,
): SentRevisions | undefined {
  if (!afterSend || !condition) return undefined;
  return {
    changeId: condition.revision,
    sent: [...(condition.sent ?? []), condition.revision],
  };
}

/**
 * Tag-Änderung an der Karte vormerken (12.9, T-B): Tags in der vollständigen
 * Fassung setzen (Eintrag bzw. `base`, `queueTagsEntry`). `missing`: weder
 * Eintrag noch Basis, `failed` mit `missing`.
 */
async function queueTags(
  sub: string,
  uuid: string,
  { tags }: TagChange,
  base: UpdateBase | null,
  missing: unknown,
  sent?: SentRevisions,
): Promise<SaveChangeResult> {
  try {
    const queued = await queueTagsEntry(
      sub,
      uuid,
      tags,
      base,
      Date.now(),
      sent,
    );
    if (queued.outcome === "missing" || !queued.changeId) {
      return { status: "failed", error: missing };
    }
    const update: LocalUpdate = {
      changeId: queued.changeId,
      queued: queued.outcome,
    };
    if (queued.state) update.state = queued.state;
    if (queued.recipe) update.recipe = queued.recipe;
    return { status: "local", update };
  } catch (e) {
    console.warn("Tag change not kept on this device", e);
    const error =
      e instanceof IncompleteRecipeError ? e : new LocalSaveError(e);
    return { status: "failed", error };
  }
}

/**
 * Tag-Änderung ohne Verbindung bzw. nach Ausfall des Tag-PUT vormerken (12.9,
 * T-B). Basis ist die Fassung im Detail-Cache samt deren Revision (nicht die
 * der Listenzeile: Inhalt und Revision gehören zusammen). Ohne Detail mit
 * Revision (fehlt, Altformat, O17) und ohne offenen Eintrag `failed` mit
 * `error`, wie vor 12.9.
 *
 * Ging der Tag-PUT raus (`afterSend`, Nacharbeit 1):
 * - ohne `condition` (Zeile ohne Revision, PUT unbedingt) nicht vormerken,
 *   `failed` wie vor 12.9: Kam der PUT an, endete die Übertragung sonst in
 *   einem Konflikt mit der eigenen Änderung
 * - seine Revision geht nur dann als gesendet in den Eintrag, wenn er auf
 *   derselben Basis beruhte (`baseRevision` = Detail-Revision). Sonst wäre ein
 *   409 mit dieser Revision kein Beweis für den eigenen Stand: Dazwischen kann
 *   eine fremde Änderung liegen (Detail älter als die Zeile), die das
 *   erneute Senden still überschriebe. Ohne `sent` wird es ein `conflict`.
 */
async function queueTagsOffline(
  sub: string | null,
  uuid: string,
  change: TagChange,
  condition: SaveCondition | undefined,
  error: unknown,
  afterSend = false,
): Promise<SaveChangeResult> {
  if (!sub || (afterSend && !condition)) return { status: "failed", error };
  const cached = await readRecipeDetailEntry(uuid).catch(() => undefined);
  const base: UpdateBase | null = cached?.revision
    ? { recipe: cached.recipe, revision: cached.revision }
    : null;
  const sameBase = base !== null && base.revision === condition?.baseRevision;
  return queueTags(
    sub,
    uuid,
    change,
    base,
    error,
    sameBase ? sentOf(condition, afterSend) : undefined,
  );
}
