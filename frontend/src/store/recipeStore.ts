import { defineStore } from "pinia";
import { loadYamlCookbook, loadSample } from "@/js/recipes";
import { deepCopyJSON } from "@/js/deepCopy";
import {
  detailToRecipe,
  IncompleteRecipeError,
  listItemToRecipe,
  looksLikeListRow,
  recipeToPayload,
  withoutListOnly,
} from "@/js/recipeMapping";
import {
  readFavorites,
  readRecipeDetail,
  readRecipes,
  readSettings,
  writeFavorites,
  writeRecipeDetail,
  writeRecipes,
  writeSettings,
} from "@/js/offlineCache";
import { api, ApiError, isClientError } from "@/api/client";
import { recipeApi, type RecipeDetail } from "@/api/recipes";
import { favoritesApi } from "@/api/favorites";
import { canDeleteRecipe, canEdit } from "@/auth/role";
import {
  currentUserSub,
  ensureAuth,
  isAuthenticated,
  loginFollows,
} from "@/auth/session";
import {
  addPending,
  createWithClientId,
  deleteOnServer,
  listPending,
  LocalReadError,
  markDeleted,
  readPending,
  transferPending,
  type TransferReport,
} from "@/store/pendingCreates";
import { heldDeletions } from "@/store/pendingDeletes";
import {
  noteFavorite,
  readPendingFavorites,
  sendFavorite,
  transferFavorites,
  withPendingFavorites,
  type FavoriteAction,
} from "@/store/pendingFavorites";
import { withTransferLock } from "@/store/transferLock";
import { scheduleIdbCleanup } from "@/store/idbCleanup";
import { forgetRecipeImages } from "@/js/draftImages";
import {
  uploadQueuedImages,
  type ImageUploadReport,
} from "@/store/imageUploads";
import {
  commitDelete,
  flushDueDeletes,
  scheduleDelete,
  undoDelete,
  withoutHeld,
  type DeleteHost,
  type DeleteRejected,
  type ScheduleResult,
  type UndoResult,
} from "@/store/scheduledDeletes";
import { saveChange, sessionError, type SaveResult } from "@/store/saveRecipe";
import {
  markListRows,
  mergeFetched,
  noteCreated,
  noteDeleted,
  startListFetch,
  withPending,
} from "@/store/listSync";
import type { Recipe } from "@/types/recipe";
import type { Settings } from "@/types/settings";

/**
 * Herkunft der geladenen Daten: noch nichts, API (auch eine verbindliche
 * Ablehnung wie 403 für `pending`) oder Offline-Cache (vorläufig oder Ersatz).
 * `cache` nur, wenn tatsächlich Daten aus dem Cache gelesen wurden.
 */
export type DataSource = "none" | "api" | "cache";

/**
 * Ergebnis von `appendRecipe`:
 * - `created`: vom Backend angelegt (`detail.id` ist die Backend-ID); mit
 *   `updateError`: angelegt, aber die letzte Änderung abgelehnt
 * - `local`: auf diesem Gerät vorgemerkt (offline, Timeout, 5xx); wird beim
 *   nächsten Laden mit gültiger Sitzung übertragen (`store/pendingCreates.ts`)
 * - `failed`: vom Backend abgelehnt (4xx, z. B. fehlende Rolle, 422),
 *   Sitzung abgelaufen (401, Login folgt), ohne angemeldeten Nutzer
 *   (`NotSignedInError`), Vormerkung nicht speicherbar
 *   (`LocalSaveError`) oder nur eine Listenzeile (`IncompleteRecipeError`);
 *   nicht gespeichert
 */
export type AppendResult =
  | { status: "created"; detail: RecipeDetail; updateError?: unknown }
  | { status: "local" }
  | { status: "failed"; error: unknown };

/**
 * Ergebnis von `deleteRecipe`. `failed`: Das Rezept bleibt in der Liste
 * (`ApiError`, `OfflineError`, Netzfehler, `LocalReadError`).
 */
export type DeleteResult =
  { status: "deleted" } | { status: "failed"; error: unknown };

// Bis die Rolle feststeht: keine Bearbeiten-Elemente (sicherer Vorgabewert)
const default_settings: Settings = {
  role: "readonly",
};

// Single-Flight für loadAll(): Anfragen während eines Laufs lösen genau einen
// weiteren Lauf aus, falls der laufende keine API-Daten geliefert hat.
let loadAllInFlight: Promise<void> | null = null;
let loadAllRerun = false;

/** Login folgt: nichts speichern, der Aufrufer meldet „Bitte neu anmelden“. */
function sessionExpired(): AppendResult {
  return { status: "failed", error: new ApiError(401, "Sitzung abgelaufen") };
}

export const useRecipeStore = defineStore("recipe", {
  state: () => ({
    recipes: [] as Recipe[],
    settings: { ...default_settings } as Settings,
    /**
     * Rolle aus Server oder Cache bekannt? Bis dahin gilt der Vorgabewert
     * `readonly` nur für die Rechte; anzeigen (Profil) erst danach.
     */
    roleKnown: false,
    favorites: [] as string[],
    dataSource: "none" as DataSource,
    /**
     * Quelle der zuletzt verbindlich geladenen Rezeptliste (nach `loadRecipes`
     * in `loadAllOnce`, nicht der vorläufige Cache-Stand); `null` bis dahin.
     * Erst damit darf die Ansicht „Rezept nicht gefunden“ melden (R-09).
     */
    recipeListSource: null as DataSource | null,
    /** Ergebnis der letzten Übertragung vorgemerkter Rezepte (für Toasts) */
    transferReport: null as TransferReport | null,
    /** IDs der vorgemerkten (nur auf diesem Gerät gespeicherten) Rezepte */
    pendingIds: [] as string[],
    /** Davon vom Server abgelehnt (bis zur nächsten Bearbeitung) */
    rejectedIds: [] as string[],
    /** `sub` der Sitzung (auch abgelaufen), für Rechte in der Oberfläche */
    userSub: null as string | null,
    /** Zuletzt abgelehnte verzögerte Löschung (für Toasts) */
    deleteRejected: null as DeleteRejected | null,
    /** Letzter Upload vorgemerkter Fotos mit verworfenen Einträgen (für Toasts, 7.1) */
    imageUploadReport: null as ImageUploadReport | null,
  }),

  getters: {
    /**
     * Bearbeiten-Elemente zeigen? Allein aus der Rolle (`settings.role`, von
     * `/me/settings`, offline aus dem Cache). Regel in `auth/role.ts`.
     */
    canEdit: (state): boolean => canEdit(state.settings.role),
    /** Lösch-Knopf zeigen? Regel in `auth/role.ts` (wie im Backend). */
    canDelete:
      (state) =>
      (recipe: Recipe): boolean =>
        canDeleteRecipe({
          role: state.settings.role,
          sub: state.userSub,
          createdBy: recipe.created_by,
          pending: state.pendingIds.includes(recipe.recipe_uuid),
        }),
    /** Kennzeichnung „nur auf diesem Gerät“ bzw. „abgelehnt“ an der Karte */
    localStatus:
      (state) =>
      (uuid: string): "pending" | "rejected" | null =>
        state.rejectedIds.includes(uuid)
          ? "rejected"
          : state.pendingIds.includes(uuid)
            ? "pending"
            : null,
  },

  actions: {
    // --- Laden (Start, Login, Token-Erneuerung, wieder online) ---

    /**
     * Lädt Settings, Rezepte und Favoriten. Beim ersten Laden zeigt der
     * Cache sofort vorläufige Daten (Quelle „cache“). Nach geklärtem
     * Auth-Zustand: gültig → API (Cache nur bei Ausfall, nicht bei 4xx),
     * offline → Cache, abgelehnt → Login folgt (ohne Netz: Cache). Quelle
     * `cache` nur mit tatsächlich gelesenen Cache-Daten, sonst `none`.
     */
    loadAll(): Promise<void> {
      if (loadAllInFlight) {
        loadAllRerun = true;
        return loadAllInFlight;
      }
      loadAllInFlight = (async () => {
        try {
          do {
            loadAllRerun = false;
            await this.loadAllOnce();
          } while (loadAllRerun && this.dataSource !== "api");
        } finally {
          loadAllInFlight = null;
          loadAllRerun = false;
        }
      })();
      return loadAllInFlight;
    },

    /** Lädt neu, wenn die Daten (noch) nicht von der API stammen. */
    async reloadIfStale(): Promise<void> {
      if (this.dataSource !== "api") return this.loadAll();
      // Daten aktuell, aber vielleicht noch Vorgemerktes (z. B. nach 5xx)
      if (await isAuthenticated()) await this.transferPending();
    },

    /**
     * Vorgemerktes übertragen (nur mit gültiger Sitzung aufrufen): erst
     * abgelaufene Löschungen, dann Anlagen (ohne die zum Löschen
     * vorgemerkten), dann Favoriten, zuletzt Fotos. Der ganze Lauf steht
     * unter dem Übertragungs-Lock (`store/transferLock.ts`): Läuft er schon
     * (anderer Tab), wird übersprungen.
     */
    async transferPending(): Promise<void> {
      await withTransferLock(() => this.transferPendingLocked());
    },

    /** Lauf von `transferPending`, nur unter dem Lock aufrufen. */
    async transferPendingLocked(): Promise<void> {
      await this.flushDueDeletes();
      const report = await transferPending({
        onCreated: (detail) => this.insertCreated(detailToRecipe(detail)),
        held: await heldDeletions(),
      });
      // Mit `navigator.locks` kehrt ein paralleler Aufruf ohne Lauf zurück
      // (`withTransferLock`). Ohne Locks teilen parallele Aufrufer den Lauf
      // der Anlagen (Single-Flight) und damit dasselbe Objekt: Die zweite
      // Zuweisung ändert nichts, der Toast erscheint einmal.
      if (report.transferred > 0 || report.rejected.length > 0) {
        this.transferReport = report;
      }
      // Ablehnungen kennzeichnen (die Vormerkung kennt die IDs)
      if (report.rejected.length > 0) this.notePending(await listPending());
      await this.transferFavorites();
      // Danach Fotos der inzwischen angelegten Rezepte (7.1); verworfene melden
      const uploads = await this.uploadQueuedImages();
      if (uploads.dropped > 0) this.imageUploadReport = { ...uploads };
    },

    /**
     * Vorgemerkte Favoriten übertragen (`store/pendingFavorites.ts`), nach
     * den Anlagen. Favoriten noch vorgemerkter bzw. gelöschter Rezepte
     * warten. Fehler bleiben still (Vormerkung bleibt).
     */
    async transferFavorites(): Promise<void> {
      const sub = await this.knownSub();
      if (!sub) return;
      const { pending, deleted } = await readPending();
      const wait = new Set([
        ...deleted,
        ...pending.map((p) => p.recipe.recipe_uuid),
        ...this.pendingIds,
      ]);
      try {
        await transferFavorites(sub, wait);
      } catch (e) {
        console.warn("Transfer of pending favorites failed", e);
      }
    },

    /** `sub` aus dem Store, vor `loadAllOnce` aus der Sitzung. */
    async knownSub(): Promise<string | null> {
      return this.userSub ?? (await currentUserSub().catch(() => null));
    },

    /**
     * Vorgemerkte Bildänderungen hochladen (`store/imageUploads.ts`), nur für
     * Rezepte, die der Server hat. Nur mit gültiger Sitzung aufrufen; ohne
     * `sub` geschieht nichts.
     */
    async uploadQueuedImages(): Promise<ImageUploadReport> {
      const none: ImageUploadReport = { uploaded: 0, dropped: 0, remaining: 0 };
      const sub = this.userSub ?? (await currentUserSub().catch(() => null));
      if (!sub) return none;
      // Vorgemerkte (noch nicht angelegte) und gelöschte Rezepte warten
      const { pending, deleted } = await readPending();
      const skip = new Set([
        ...deleted,
        ...pending.map((p) => p.recipe.recipe_uuid),
      ]);
      try {
        return await uploadQueuedImages({
          sub,
          skip,
          onPhoto: (uuid, imageId) => {
            const recipe = this.recipes.find((r) => r.recipe_uuid === uuid);
            if (recipe) recipe.first_image_id = imageId;
          },
        });
      } catch (e) {
        console.warn("Upload of queued images failed", e);
        return none;
      }
    },

    async loadAllOnce() {
      // Vorläufige Daten, damit bei hängender Verbindung nicht bis zum
      // Timeout eine leere Liste steht. Läuft parallel zur Auth-Klärung.
      const preliminary =
        this.dataSource === "none" ? this.showCachedData() : undefined;
      const auth = await ensureAuth();
      await preliminary;
      this.userSub = await currentUserSub().catch(() => null);
      if (loginFollows(auth)) {
        // Login folgt (Guard bzw. onRejected): kein Offline-Banner.
        if (this.dataSource === "cache") this.dataSource = "none";
        return;
      }
      const useApi = auth === "valid";
      const sources = await Promise.all([
        this.loadSettings(useApi),
        this.loadRecipes(useApi),
        this.loadFavorites(useApi),
      ]);
      this.recipeListSource = sources[1];
      this.dataSource = sources.every((s) => s === "api")
        ? "api"
        : sources.includes("cache")
          ? "cache"
          : "none";
      if (useApi && sources[1] === "api") await this.transferPending();
      // Verwaiste Fotos und Upload-Vormerkungen (W.53): erst jetzt, mit
      // bekanntem `sub` und nach der Übertragung; im Leerlauf, ohne Warten
      if (this.userSub) {
        void scheduleIdbCleanup({
          sub: this.userSub,
          listFromApi: sources[1] === "api",
          recipeIds: () => this.recipes.map((r) => r.recipe_uuid),
        });
      }
    },

    /** Zeigt vorhandene Cache-Daten als vorläufigen Stand. */
    async showCachedData() {
      const [settings, recipes, favorites, pending, held, pendingFavorites] =
        await Promise.all([
          readSettings(),
          readRecipes(),
          readFavorites(),
          listPending(),
          heldDeletions(),
          this.ownPendingFavorites(),
        ]);
      if (!settings && !recipes && !favorites) return;
      // Nur übernehmen, solange nichts Verbindliches geladen ist
      if (this.dataSource !== "none") return;
      if (settings) {
        this.settings = settings;
        this.roleKnown = true;
      }
      if (recipes) {
        this.recipes = withoutHeld(markListRows(recipes, pending), held);
      }
      if (favorites) {
        this.favorites = withPendingFavorites(favorites, pendingFavorites);
      }
      this.dataSource = "cache";
    },

    // --- Settings ---
    async loadSettings(useApi: boolean): Promise<DataSource> {
      if (useApi) {
        try {
          // Nur die Rolle übernehmen; Altfelder der Antwort nicht cachen
          const { role } = await api.get<Settings>("/me/settings");
          const settings: Settings = { role };
          this.settings = settings;
          this.roleKnown = true;
          void writeSettings(settings);
          return "api";
        } catch (e) {
          if (isClientError(e)) {
            // verbindliche Ablehnung: Standardwerte statt Cache
            // (Vorgabewert, die Rolle selbst ist damit nicht bekannt)
            this.settings = { ...default_settings };
            this.roleKnown = false;
            return "api";
          }
          console.warn(
            "Failed to load settings from API, falling back to IDB",
            e,
          );
        }
      }
      const val = await readSettings();
      if (!val) return "none";
      this.settings = val;
      this.roleKnown = true;
      return "cache";
    },

    // --- Recipes ---
    async loadRecipes(useApi: boolean): Promise<DataSource> {
      if (useApi) {
        try {
          await this.loadRecipesFromApi();
          return "api";
        } catch (e) {
          if (isClientError(e)) {
            // z. B. 403 für `pending`: verbindlich keine Rezepte, kein Cache
            this.recipes = [];
            return "api";
          }
          console.warn("API load failed, falling back to IDB", e);
        }
      }

      console.warn("Read recipes from idb");
      const val = await readRecipes();
      if (val) {
        const pending = await listPending();
        const held = await heldDeletions();
        this.recipes = withoutHeld(
          this.withPendingIds(markListRows(val, pending), pending),
          held,
        );
        return "cache";
      }
      console.warn("Fallback to localstorage");
      let recipes: Recipe[];
      let source: DataSource;
      const recipesStr = localStorage.getItem("recipes");

      if (recipesStr) {
        recipes = loadYamlCookbook(recipesStr);
        localStorage.removeItem("recipes");
        source = "cache";
      } else {
        // Das Beispielrezept sind keine gelesenen Daten
        console.warn("Fallback to sample");
        recipes = [loadSample()];
        source = "none";
      }

      recipes = this.withPendingIds(recipes, await listPending());
      recipes = withoutHeld(recipes, await heldDeletions());
      void writeRecipes(recipes);
      this.recipes = recipes;
      return source;
    },

    saveRecipes() {
      const saved = deepCopyJSON(this.recipes);
      writeRecipes(saved).then(() => {
        this.recipes = [...this.recipes]; // trigger reactivity
      });
    },

    /** Vorgemerkte Rezepte übernehmen und ihre IDs merken. */
    withPendingIds(
      recipes: Recipe[],
      pending: readonly { recipe: Recipe; rejected?: number }[],
    ): Recipe[] {
      this.notePending(pending);
      return withPending(recipes, pending);
    },

    /** IDs der vorgemerkten und der abgelehnten Rezepte merken. */
    notePending(pending: readonly { recipe: Recipe; rejected?: number }[]) {
      this.pendingIds = pending.map((e) => e.recipe.recipe_uuid);
      this.rejectedIds = pending
        .filter((e) => e.rejected !== undefined)
        .map((e) => e.recipe.recipe_uuid);
    },

    /**
     * Löscht ein Rezept, Ergebnis siehe `DeleteResult`. Aus der Liste
     * verschwindet es erst nach Erfolg; scheitert das Löschen, bleibt es und
     * der Aufrufer meldet den Fehler. Unbekannter Index bzw. ID: `failed`.
     * - vorgemerkt: Löschung vormerken (`markDeleted`), mit gültiger Sitzung
     *   sofort `DELETE` (eine Übertragung kann es schon angelegt haben);
     *   scheitert es, wiederholt die nächste Übertragung
     * - Vormerkung nicht lesbar: bei einem bekannt vorgemerkten Rezept
     *   Fehler, sonst wie nicht vorgemerkt
     * - sonst `DELETE` nur mit gültiger Sitzung (offline nicht möglich,
     *   12.1); 404 gilt als gelöscht
     */
    async deleteRecipe(idOrIndex: string | number): Promise<DeleteResult> {
      const uuid =
        typeof idOrIndex === "string"
          ? idOrIndex
          : this.recipes[idOrIndex]?.recipe_uuid;
      if (!uuid) {
        return { status: "failed", error: new Error("Rezept nicht gefunden") };
      }

      let wasPending: "none" | "removed" | "marked";
      try {
        wasPending = await markDeleted(uuid);
      } catch (e) {
        // Ohne lesbare Vormerkung wüsste die API nichts von dem Rezept
        if (this.pendingIds.includes(uuid)) {
          return { status: "failed", error: new LocalReadError(e) };
        }
        wasPending = "none";
      }
      if (wasPending !== "none") {
        this.forgetRecipe(uuid);
        // Fotos erst, wenn die Löschung erledigt ist (Ausfall: bleibt
        // vorgemerkt; die Upload-Vormerkung verwirft sich später per 404)
        const done =
          wasPending === "removed" ||
          ((await isAuthenticated()) && (await deleteOnServer(uuid)));
        if (done) await this.forgetImages(uuid);
        return { status: "deleted" };
      }

      const auth = await ensureAuth();
      if (auth !== "valid")
        return { status: "failed", error: sessionError(auth) };
      try {
        await recipeApi.delete(uuid);
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) {
          console.warn("Failed to delete recipe via API", e);
          return { status: "failed", error: e };
        }
      }
      this.forgetRecipe(uuid);
      await this.forgetImages(uuid);
      return { status: "deleted" };
    },

    /**
     * Fotos im Entwurf und vorgemerkte Uploads eines gelöschten Rezepts (7.1).
     * Vor `loadAllOnce` ist `userSub` noch `null`: dann die Sitzung lesen.
     */
    async forgetImages(uuid: string): Promise<void> {
      const sub = this.userSub ?? (await currentUserSub().catch(() => null));
      if (sub) await forgetRecipeImages(sub, uuid);
    },

    /** Gelöschtes Rezept aus Liste, Vormerk-IDs und Listen-Abgleich tilgen. */
    forgetRecipe(uuid: string) {
      noteDeleted(uuid);
      this.pendingIds = this.pendingIds.filter((id) => id !== uuid);
      this.rejectedIds = this.rejectedIds.filter((id) => id !== uuid);
      const index = this.recipes.findIndex((r) => r.recipe_uuid === uuid);
      if (index >= 0) this.recipes.splice(index, 1);
      this.saveRecipes();
    },

    // --- Löschen mit Rückgängig (U.18, Ablauf in `store/scheduledDeletes.ts`) ---

    /** Zustand und Rückrufe für `store/scheduledDeletes.ts` */
    deleteHost(): DeleteHost {
      return {
        recipes: () => this.recipes,
        saveRecipes: () => this.saveRecipes(),
        deleteRecipe: (uuid) => this.deleteRecipe(uuid),
        commitDelete: (uuid) => this.commitDelete(uuid),
        onRejected: (rejected) => {
          this.deleteRejected = rejected;
        },
      };
    },

    /** Sofort ausblenden, nach Ablauf (`dueAt`) senden, auch offline. */
    scheduleDelete(uuid: string): Promise<ScheduleResult> {
      return scheduleDelete(this.deleteHost(), uuid);
    },

    /** Rückgängig bis `dueAt`, siehe `UndoResult`. */
    undoDelete(uuid: string): Promise<UndoResult> {
      return undoDelete(this.deleteHost(), uuid);
    },

    /** Vorgemerkte Löschung über `deleteRecipe` senden. */
    commitDelete(uuid: string): Promise<void> {
      return commitDelete(this.deleteHost(), uuid);
    },

    /** Abgelaufene Löschungen senden (vor den Anlagen). */
    flushDueDeletes(): Promise<void> {
      return flushDueDeletes(this.deleteHost());
    },

    /**
     * Legt ein Rezept mit seiner `recipe_uuid` als Backend-ID an, Ergebnis
     * siehe `AppendResult`. Nach dem Anlegen kommt das Rezept aus der Antwort
     * direkt in die Liste (kein Neuladen). Nur Ausfälle (offline, Timeout,
     * 5xx) merken das Rezept zur Übertragung vor; eine Ablehnung (4xx) oder
     * eine abgelaufene Sitzung (Login folgt) speichert nichts. `onlyNew`
     * (neues Rezept im Editor, 7.1): ein 409 überschreibt nie ein vorhandenes
     * Rezept, auch nicht bei der späteren Übertragung.
     */
    async appendRecipe(
      recipe: Recipe,
      { onlyNew = false }: { onlyNew?: boolean } = {},
    ): Promise<AppendResult> {
      // Kopie einer Listenzeile (Duplizieren, Export) wäre ein leeres Rezept
      if (recipe.listOnly) {
        return { status: "failed", error: new IncompleteRecipeError() };
      }
      const recipeCopy = deepCopyJSON(recipe);
      // Ersteller setzt das Backend (Duplikat, Import: nicht übernehmen)
      delete recipeCopy.created_by;
      const auth = await ensureAuth();
      if (loginFollows(auth)) return sessionExpired();
      if (auth === "valid") {
        try {
          const outcome = await createWithClientId(recipeCopy, { onlyNew });
          if (outcome.status === "rejected") {
            console.warn("Recipe rejected by API, not saved", outcome.error);
            return { status: "failed", error: outcome.error };
          }
          this.insertCreated(detailToRecipe(outcome.detail));
          return outcome;
        } catch (e) {
          // 401 nach gescheiterter Erneuerung: neu anmelden statt vormerken
          if (
            e instanceof ApiError &&
            e.status === 401 &&
            loginFollows(await ensureAuth())
          ) {
            return sessionExpired();
          }
          console.warn("Failed to create recipe via API, saving locally", e);
        }
      }
      try {
        await addPending(recipeCopy, { onlyNew });
      } catch (e) {
        // Ohne Nutzer oder IndexedDB gescheitert: nicht als „gespeichert“
        return { status: "failed", error: e };
      }
      if (!this.pendingIds.includes(recipeCopy.recipe_uuid)) {
        this.pendingIds.push(recipeCopy.recipe_uuid);
      }
      if (!this.recipes.some((r) => r.recipe_uuid === recipeCopy.recipe_uuid)) {
        this.recipes.push(recipeCopy);
      }
      this.saveRecipes();
      return { status: "local" };
    },

    /** Vom Backend angelegtes Rezept in Liste und Cache übernehmen. */
    insertCreated(recipe: Recipe) {
      this.pendingIds = this.pendingIds.filter(
        (id) => id !== recipe.recipe_uuid,
      );
      this.rejectedIds = this.rejectedIds.filter(
        (id) => id !== recipe.recipe_uuid,
      );
      void writeRecipeDetail(recipe);
      noteCreated(recipe);
      const index = this.recipes.findIndex(
        (r) => r.recipe_uuid === recipe.recipe_uuid,
      );
      // Ein übertragenes Rezept ersetzt seine lokale Fassung (gleiche ID)
      if (index < 0) this.recipes.push(recipe);
      else this.recipes.splice(index, 1, recipe);
      this.saveRecipes();
    },

    /**
     * Speichert ein geändertes Rezept, Ergebnis siehe `SaveResult`. Liste und
     * Cache übernehmen die Änderung erst nach Erfolg; `failed` lässt alles
     * beim alten Stand. Eine Listenzeile (`listOnly`) geht nie als `data`
     * raus: Das Backend ersetzt `data` vollständig, Zutaten und Schritte
     * wären weg (`failed` mit `IncompleteRecipeError`, unabhängig vom
     * Aufrufer).
     */
    async setRecipe(recipe: Recipe): Promise<SaveResult> {
      if (recipe.listOnly) {
        return { status: "failed", error: new IncompleteRecipeError() };
      }
      const copy = deepCopyJSON(recipe);
      const result = await saveChange(
        copy,
        recipeToPayload(copy),
        this.pendingIds.includes(copy.recipe_uuid),
      );
      if (result.status === "failed") return result;
      if (result.status === "saved") void writeRecipeDetail(copy);
      this.applySaved(copy.recipe_uuid, () => copy, result);
      return result;
    },

    /**
     * Speichert nur die Tags (`PUT` ohne `data`: Die Listenzeile kennt
     * Zutaten und Schritte nicht). Ergebnis wie `setRecipe`.
     */
    async setRecipeTags(uuid: string, tags: string[]): Promise<SaveResult> {
      const current = this.recipes.find((r) => r.recipe_uuid === uuid);
      if (!current) {
        return { status: "failed", error: new Error("Rezept nicht gefunden") };
      }
      // Vorgemerkt: Die Listenzeile ist das vollständige Rezept
      const changed = { ...deepCopyJSON(current), tags: [...tags] };
      const result = await saveChange(
        changed,
        { tags: [...tags] },
        this.pendingIds.includes(uuid),
      );
      if (result.status === "failed") return result;
      if (result.status === "saved" && result.detail) {
        void writeRecipeDetail(detailToRecipe(result.detail));
      }
      this.applySaved(uuid, (r) => ({ ...r, tags: [...tags] }), result);
      return result;
    },

    /**
     * Verlinktes Bild übernehmen (`POST /recipes/{id}/image-from-url`). Nach
     * Erfolg tragen Liste und Detail-Cache das neue Foto (`first_image_id`,
     * neue ID, nichts überschrieben) und kein `imageurl` mehr. 409 (U.25:
     * Rezept hat schon ein Foto oder der Link wurde inzwischen geändert, etwa
     * aus einem anderen Tab) gilt als Erfolg ohne neues Foto (`conflict`): Das
     * Rezept wird neu geladen, damit der Stand des Servers erscheint;
     * scheitert das Neuladen, bleibt es still bei `recipe: null`. Andere
     * Fehler werden geworfen (`ApiError` mit Klartext, `OfflineError`,
     * Timeout); dann bleibt alles unverändert.
     */
    async adoptLinkedImage(
      uuid: string,
    ): Promise<{ recipe: Recipe | null; conflict: ApiError | null }> {
      let recipe: Recipe | null;
      let conflict: ApiError | null = null;
      try {
        recipe = detailToRecipe(await recipeApi.adoptImage(uuid));
        void writeRecipeDetail(recipe);
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 409)) throw e;
        conflict = e;
        recipe = await this.loadRecipeDetailFromApi(uuid).catch(() => null);
        if (!recipe) return { recipe, conflict };
      }
      // Listenzeile bleibt Listenzeile: nur Bildfelder und Zeitstempel
      this.applySaved(
        uuid,
        (r) => ({
          ...r,
          imageurl: recipe.imageurl ?? undefined,
          first_image_id: recipe.first_image_id,
          lastUpdated: recipe.lastUpdated,
        }),
        { status: "saved" },
      );
      return { recipe, conflict };
    },

    /** Gespeicherte Änderung in die Liste übernehmen (nicht gelöschte). */
    applySaved(
      uuid: string,
      update: (current: Recipe) => Recipe,
      result: SaveResult,
    ) {
      // Eine Bearbeitung hebt die Ablehnung auf (`updatePending`), außer bei
      // fremdem 409
      if (result.status === "local" && !result.stillRejected) {
        this.rejectedIds = this.rejectedIds.filter((id) => id !== uuid);
      }
      const index = this.recipes.findIndex((r) => r.recipe_uuid === uuid);
      if (index < 0) return;
      this.recipes.splice(index, 1, update(this.recipes[index]));
      this.saveRecipes();
    },

    // --- Favoriten (Vormerkung in `store/pendingFavorites.ts`, W.54) ---

    /**
     * Favoriten aus API bzw. Cache, überlagert mit den offenen Vormerkungen
     * des Nutzers: Ein noch nicht übertragener Stern bleibt sichtbar.
     */
    async loadFavorites(useApi: boolean): Promise<DataSource> {
      if (useApi) {
        try {
          const favorites = await favoritesApi.list();
          const pending = await this.ownPendingFavorites();
          this.favorites = withPendingFavorites(favorites, pending);
          void writeFavorites([...this.favorites]);
          return "api";
        } catch (e) {
          if (isClientError(e)) {
            this.favorites = [];
            return "api";
          }
          console.warn(
            "Failed to load favorites from API, falling back to IDB",
            e,
          );
        }
      }
      const val = await readFavorites();
      if (!val) return "none";
      this.favorites = withPendingFavorites(
        val,
        await this.ownPendingFavorites(),
      );
      return "cache";
    },

    /** Vorgemerkte Favoriten des Nutzers; ohne `sub` oder nicht lesbar: leer. */
    async ownPendingFavorites() {
      const sub = await this.knownSub();
      if (!sub) return [];
      try {
        return await readPendingFavorites(sub);
      } catch (e) {
        console.warn("Pending favorites not readable", e);
        return [];
      }
    },

    addFavorite(uuid: string): Promise<void> {
      if (!this.favorites.includes(uuid)) this.favorites.push(uuid);
      return this.saveFavorite(uuid, "add");
    },

    removeFavorite(uuid: string): Promise<void> {
      const idx = this.favorites.indexOf(uuid);
      if (idx > -1) this.favorites.splice(idx, 1);
      return this.saveFavorite(uuid, "remove");
    },

    /**
     * Stern (schon im Store gesetzt) vormerken und mit gültiger Sitzung
     * senden. Ein vorgemerktes (nicht angelegtes) Rezept wartet auf die
     * Übertragung. Fehler bleiben still: Ohne `sub` bzw. IndexedDB gilt der
     * Stern nur, bis die nächste Serverliste kommt (wie vor W.54).
     */
    async saveFavorite(uuid: string, action: FavoriteAction): Promise<void> {
      // Aus dem Store, nicht aus dem Cache: Der kann fremd oder leer sein
      void writeFavorites([...this.favorites]);
      const sub = await this.knownSub();
      if (sub) {
        try {
          await noteFavorite(sub, uuid, action);
        } catch (e) {
          console.warn("Favorite not persisted", e);
        }
      }
      if (this.pendingIds.includes(uuid) || !(await isAuthenticated())) return;
      try {
        await sendFavorite(sub, uuid, action);
      } catch (e) {
        console.warn("Sent favorite not cleared", e);
      }
    },

    // --- API-backed actions ---
    async loadRecipesFromApi() {
      const seq = startListFetch();
      const items = await recipeApi.listAll();
      const { pending, deleted } = await readPending();
      // Zum Löschen vorgemerkte (Rückgängig, ausstehend) nicht wieder zeigen;
      // zuletzt gelesen, danach läuft alles ohne `await` bis zur Zuweisung
      const held = await heldDeletions();
      // Gelöschte Vorgemerkte, deren `DELETE` aussteht, nicht wieder zeigen
      const fromApi = items
        .map(listItemToRecipe)
        .filter((r) => !deleted.has(r.recipe_uuid));
      const merged = mergeFetched(seq, fromApi);
      if (!merged) return;
      // Vorgemerkte (noch nicht übertragene) Rezepte bleiben sichtbar.
      this.recipes = withoutHeld(this.withPendingIds(merged, pending), held);
      void writeRecipes(deepCopyJSON(this.recipes));
      this.prefetchRecipeDetails(fromApi);
    },

    /**
     * Vollständige Fassung zum Bearbeiten, Duplizieren oder Exportieren:
     * Listenzeile (`listOnly`, ohne Zutaten) → Detail von der API, sonst aus
     * dem Detail-Cache. `null`, wenn eine Listenzeile nicht vervollständigt
     * werden kann; nie die Listenzeile selbst.
     */
    async loadCompleteRecipe(recipe: Recipe): Promise<Recipe | null> {
      if (!recipe.listOnly && recipe.ingredients?.length) return recipe;
      if (navigator.onLine && (await isAuthenticated())) {
        try {
          return await this.loadRecipeDetailFromApi(recipe.recipe_uuid);
        } catch {
          // API nicht erreichbar: Detail-Cache
        }
      }
      const cached = await readRecipeDetail(recipe.recipe_uuid);
      // Ein leerer Cache-Eintrag kann eine früher gespeicherte Listenzeile
      // sein (Tag-Fehler vor W.37): nicht als vollständig nehmen
      if (cached && !(recipe.listOnly && looksLikeListRow(cached))) {
        return withoutListOnly(cached);
      }
      // Vorgemerkt bzw. neu ohne Zutaten: ist bereits vollständig
      return recipe.listOnly ? null : recipe;
    },

    async loadRecipeDetailFromApi(id: string) {
      const recipe = detailToRecipe(await recipeApi.get(id));
      void writeRecipeDetail(recipe);
      return recipe;
    },

    async prefetchRecipeDetails(recipes: Recipe[]) {
      let fetched = 0;
      const batchSize = 5;
      for (let i = 0; i < recipes.length; i += batchSize) {
        const batch = recipes.slice(i, i + batchSize);
        await Promise.allSettled(
          batch.map(async (r) => {
            try {
              const cached = await readRecipeDetail(r.recipe_uuid);
              const isComplete = cached?.ingredients?.some(
                (i) => i.amounts?.length > 0,
              );
              if (
                cached &&
                cached.lastUpdated === r.lastUpdated &&
                isComplete
              ) {
                fetched++;
                return;
              }
              const full = detailToRecipe(await recipeApi.get(r.recipe_uuid));
              await writeRecipeDetail(full);
              fetched++;
            } catch {
              // Best-effort — skip on error
            }
          }),
        );
      }
      console.warn(
        `Prefetched ${fetched}/${recipes.length} recipe details for offline use`,
      );
    },
  },
});
