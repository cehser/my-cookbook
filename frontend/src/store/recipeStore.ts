import { defineStore } from "pinia";
import { loadYamlCookbook, loadSample } from "@/js/recipes";
import { deepCopyJSON } from "@/js/deepCopy";
import {
  detailToRecipe,
  IncompleteRecipeError,
  listItemToRecipe,
  recipeToPayload,
} from "@/js/recipeMapping";
import {
  readFavorites,
  readRecipes,
  readSettings,
  writeRecipeDetail,
  writeRecipes,
  writeSettings,
} from "@/js/offlineCache";
import { api, ApiError, ConflictError, isClientError } from "@/api/client";
import { generateUUID } from "@/js/uuid";
import { recipeApi, type RecipeDetail } from "@/api/recipes";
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
  type TransferReport,
} from "@/store/pendingCreates";
import { heldDeletions } from "@/store/pendingDeletes";
import {
  withPendingFavorites,
  type FavoriteAction,
  type PendingFavorite,
} from "@/store/pendingFavorites";
import {
  loadFavorites,
  ownPendingFavorites,
  saveFavorite,
  type FavoriteHost,
} from "@/store/favorites";
import { withTransferLock } from "@/store/transferLock";
import {
  runTransfer,
  transferOwnFavorites,
  uploadOwnImages,
  type TransferHost,
} from "@/store/transferRun";
import {
  loadCompleteEntry,
  loadCompleteRecipe,
  loadRecipeDetailFromApi,
  prefetchRecipeDetails,
  type CompleteEntry,
} from "@/store/recipeDetails";
import { scheduleIdbCleanup } from "@/store/idbCleanup";
import { forgetRecipeImages } from "@/js/draftImages";
import type { ImageUploadReport } from "@/store/imageUploads";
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
import {
  saveChange,
  sessionError,
  type SaveCondition,
  type SaveResult,
} from "@/store/saveRecipe";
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
    /**
     * Revision je Listenzeile (12.4), neben dem `Recipe` (O16): aus der
     * API-Liste und aus jeder Serverantwort, die die Zeile zugleich angleicht.
     * Nur im Speicher; Zeilen aus dem Cache haben keine (Tag-PUT dann ohne
     * Basis wie vor 12.4).
     */
    listRevisions: {} as Record<string, string>,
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

    /**
     * Lauf von `transferPending`, nur unter dem Lock aufrufen. Ablauf in
     * `store/transferRun.ts` (`runTransfer`).
     */
    transferPendingLocked(): Promise<void> {
      return runTransfer(this.transferHost());
    },

    /** Zustand und Rückrufe für `store/transferRun.ts` */
    transferHost(): TransferHost {
      return {
        flushDueDeletes: () => this.flushDueDeletes(),
        onCreated: (detail) => this.insertCreated(detail),
        onTransferReport: (report) => {
          this.transferReport = report;
        },
        notePending: (pending) => this.notePending(pending),
        transferFavorites: () => this.transferFavorites(),
        uploadQueuedImages: () => this.uploadQueuedImages(),
        onImageUploadReport: (report) => {
          this.imageUploadReport = report;
        },
      };
    },

    /**
     * Vorgemerkte Favoriten übertragen (`transferOwnFavorites`), nach den
     * Anlagen. Fehler bleiben still (Vormerkung bleibt).
     */
    async transferFavorites(): Promise<void> {
      await transferOwnFavorites(await this.knownSub(), () => this.pendingIds);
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
      return uploadOwnImages(await this.knownSub(), (uuid, imageId) => {
        const recipe = this.recipes.find((r) => r.recipe_uuid === uuid);
        if (recipe) recipe.first_image_id = imageId;
      });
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
        this.listRevisions = {};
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
            this.listRevisions = {};
            return "api";
          }
          console.warn("API load failed, falling back to IDB", e);
        }
      }

      console.warn("Read recipes from idb");
      // Zeilen ohne Serverantwort: keine Revision (Tag-PUT ohne Basis)
      this.listRevisions = {};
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
      const sub = await this.knownSub();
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
          this.insertCreated(outcome.detail);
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
    insertCreated(detail: RecipeDetail) {
      const recipe = detailToRecipe(detail);
      this.pendingIds = this.pendingIds.filter(
        (id) => id !== recipe.recipe_uuid,
      );
      this.rejectedIds = this.rejectedIds.filter(
        (id) => id !== recipe.recipe_uuid,
      );
      void writeRecipeDetail(recipe, detail.revision);
      this.listRevisions[recipe.recipe_uuid] = detail.revision;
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
     *
     * `condition` (Editor, 12.4): bedingt speichern, siehe `saveChange`. Bei
     * `ConflictError` übernehmen Liste und Detail-Cache die aktuelle Fassung
     * des Servers (`noteServerVersion`).
     */
    async setRecipe(
      recipe: Recipe,
      condition?: SaveCondition,
    ): Promise<SaveResult> {
      if (recipe.listOnly) {
        return { status: "failed", error: new IncompleteRecipeError() };
      }
      const copy = deepCopyJSON(recipe);
      const result = await saveChange(
        copy,
        recipeToPayload(copy),
        this.pendingIds.includes(copy.recipe_uuid),
        condition,
      );
      if (result.status === "failed") {
        if (result.error instanceof ConflictError) {
          this.noteServerVersion(result.error.current);
        }
        return result;
      }
      // Detail-Cache aus der Antwort: Inhalt und Revision gehören zusammen
      if (result.status === "saved") {
        void writeRecipeDetail(
          detailToRecipe(result.detail),
          result.detail.revision,
        );
        this.listRevisions[copy.recipe_uuid] = result.detail.revision;
      }
      this.applySaved(copy.recipe_uuid, () => copy, result);
      return result;
    },

    /**
     * Speichert nur die Tags (`PUT` ohne `data`: Die Listenzeile kennt
     * Zutaten und Schritte nicht). Ergebnis wie `setRecipe`. Mit Revision der
     * Listenzeile bedingt (12.4): Bei 409 zeigt die Liste danach den Stand
     * des Servers (`failed` mit `ConflictError`); ohne Revision unbedingt.
     */
    async setRecipeTags(uuid: string, tags: string[]): Promise<SaveResult> {
      const current = this.recipes.find((r) => r.recipe_uuid === uuid);
      if (!current) {
        return { status: "failed", error: new Error("Rezept nicht gefunden") };
      }
      // Vorgemerkt: Die Listenzeile ist das vollständige Rezept
      const changed = { ...deepCopyJSON(current), tags: [...tags] };
      const baseRevision = this.listRevisions[uuid];
      const result = await saveChange(
        changed,
        { tags: [...tags] },
        this.pendingIds.includes(uuid),
        baseRevision ? { baseRevision, revision: generateUUID() } : undefined,
      );
      if (result.status === "failed") {
        if (result.error instanceof ConflictError) {
          this.noteServerVersion(result.error.current, { listRow: true });
        }
        return result;
      }
      if (result.status === "saved") {
        void writeRecipeDetail(
          detailToRecipe(result.detail),
          result.detail.revision,
        );
      }
      this.applySaved(uuid, (r) => ({ ...r, tags: [...tags] }), result);
      // Die Zeile gleicht dem Server nur, wenn sie ihn vorher kannte (Basis)
      if (result.status === "saved" && baseRevision) {
        this.listRevisions[uuid] = result.detail.revision;
      }
      return result;
    },

    /**
     * Fassung aus einer Serverantwort (409 beim bedingten Speichern, Bild
     * übernommen, Nährwerte; 12.4) samt Revision in Detail-Cache und Liste
     * übernehmen. `listRow`: Die Liste hält eine
     * Listenzeile (Karte), sie bleibt eine; sonst die vollständige Fassung
     * wie nach `setRecipe`.
     */
    noteServerVersion(detail: RecipeDetail, { listRow = false } = {}) {
      const recipe = detailToRecipe(detail);
      void writeRecipeDetail(recipe, detail.revision);
      const index = this.recipes.findIndex(
        (r) => r.recipe_uuid === recipe.recipe_uuid,
      );
      if (index < 0) return;
      const row = this.recipes[index];
      const next =
        listRow || row.listOnly
          ? listItemToRecipe({
              id: detail.id,
              recipe_name: detail.recipe_name,
              author: recipe.author ?? null,
              subtitle: recipe.subtitle ?? null,
              tags: detail.tags,
              imageurl: recipe.imageurl ?? null,
              first_image_id: detail.first_image_id,
              updated_at: detail.updated_at,
              created_by: detail.created_by,
              revision: detail.revision,
            })
          : recipe;
      this.listRevisions[recipe.recipe_uuid] = detail.revision;
      this.recipes.splice(index, 1, next);
      this.saveRecipes();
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
     * Timeout); dann bleibt alles unverändert. `revision` (12.4) nur nach
     * Erfolg: Revision des Servers nach der Übernahme (der Editor nimmt sie
     * als Basis, das Speichern danach ist kein Konflikt mit sich selbst).
     */
    async adoptLinkedImage(uuid: string): Promise<{
      recipe: Recipe | null;
      conflict: ApiError | null;
      revision?: string;
    }> {
      let recipe: Recipe | null;
      let conflict: ApiError | null = null;
      try {
        const detail = await recipeApi.adoptImage(uuid);
        // Liste und Detail-Cache auf den Stand der Antwort, samt Revision
        this.noteServerVersion(detail);
        return {
          recipe: detailToRecipe(detail),
          conflict,
          revision: detail.revision,
        };
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 409)) throw e;
        conflict = e;
        recipe = await this.loadRecipeDetailFromApi(uuid).catch(() => null);
        if (!recipe) return { recipe, conflict };
      }
      // Ohne Revision der Antwort gleicht die Zeile nicht mehr sicher dem
      // Server: Tag-PUT wieder ohne Basis
      delete this.listRevisions[uuid];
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

    /**
     * Nährwerte schätzen (13.2, `POST /ai/recipes/{id}/nutrition`). Nach
     * Erfolg gehen Detail-Cache (mit der Revision der Antwort) und Liste
     * (Zeitstempel; Listenzeilen bleiben Listenzeilen) mit; geliefert wird das
     * Rezept laut Server. Fehler werden geworfen, dann bleibt alles, wie es ist.
     */
    async estimateNutrition(uuid: string): Promise<Recipe> {
      const detail = await recipeApi.estimateNutrition(uuid);
      // Liste (Listenzeile bleibt Listenzeile) und Detail-Cache samt Revision
      this.noteServerVersion(detail);
      return detailToRecipe(detail);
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

    // --- Favoriten (Ablauf in `store/favorites.ts`, Vormerkung in
    // `store/pendingFavorites.ts`, W.54) ---

    /** Zustand und Rückrufe für `store/favorites.ts` */
    favoriteHost(): FavoriteHost {
      return {
        favorites: () => this.favorites,
        setFavorites: (favorites) => {
          this.favorites = favorites;
        },
        knownSub: () => this.knownSub(),
        isPending: (uuid) => this.pendingIds.includes(uuid),
      };
    },

    /** Favoriten aus API bzw. Cache samt offener Vormerkungen. */
    loadFavorites(useApi: boolean): Promise<DataSource> {
      return loadFavorites(this.favoriteHost(), useApi);
    },

    /** Vorgemerkte Favoriten des Nutzers; ohne `sub` oder nicht lesbar: leer. */
    ownPendingFavorites(): Promise<PendingFavorite[]> {
      return ownPendingFavorites(this.favoriteHost());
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

    /** Stern (schon im Store gesetzt) vormerken und senden, Fehler still. */
    saveFavorite(uuid: string, action: FavoriteAction): Promise<void> {
      return saveFavorite(this.favoriteHost(), uuid, action);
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
      const listed = items.filter((item) => !deleted.has(item.id));
      const fromApi = listed.map(listItemToRecipe);
      const merged = mergeFetched(seq, fromApi);
      if (!merged) return;
      // Vorgemerkte (noch nicht übertragene) Rezepte bleiben sichtbar.
      this.recipes = withoutHeld(this.withPendingIds(merged, pending), held);
      void writeRecipes(deepCopyJSON(this.recipes));
      // Revision direkt aus der API-Liste, nie über das `Recipe` (O16)
      const revisions = new Map(listed.map((item) => [item.id, item.revision]));
      // Während des Abrufs angelegte Zeilen behalten ihre (`insertCreated`)
      const kept: Record<string, string> = {};
      for (const r of this.recipes) {
        const revision =
          revisions.get(r.recipe_uuid) ?? this.listRevisions[r.recipe_uuid];
        if (revision) kept[r.recipe_uuid] = revision;
      }
      this.listRevisions = kept;
      void this.prefetchRecipeDetails(revisions);
    },

    // --- Detail (Ablauf in `store/recipeDetails.ts`) ---

    /** Vollständige Fassung oder `null`, siehe `loadCompleteRecipe`. */
    loadCompleteRecipe(recipe: Recipe): Promise<Recipe | null> {
      return loadCompleteRecipe(recipe);
    },

    /** Vollständige Fassung samt Revision (Editor, 12.4), siehe `loadCompleteEntry`. */
    loadCompleteEntry(recipe: Recipe): Promise<CompleteEntry | null> {
      return loadCompleteEntry(recipe, {
        listRevision: this.listRevisions[recipe.recipe_uuid],
        pending: this.pendingIds.includes(recipe.recipe_uuid),
      });
    },

    loadRecipeDetailFromApi(id: string): Promise<Recipe> {
      return loadRecipeDetailFromApi(id);
    },

    /** Details für offline holen; `revisions`: ID → Revision der Listenzeile. */
    prefetchRecipeDetails(
      revisions: ReadonlyMap<string, string>,
    ): Promise<void> {
      return prefetchRecipeDetails(revisions);
    },
  },
});
