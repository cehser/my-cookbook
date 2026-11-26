import { defineStore } from "pinia";
import { deepCopyJSON } from "@/js/deepCopy";
import { detailToRecipe } from "@/js/recipeMapping";
import { writeRecipeDetail, writeRecipes } from "@/js/offlineCache";
import { OfflineError } from "@/api/client";
import { recipeApi, type RecipeDetail } from "@/api/recipes";
import { canDeleteRecipe, canEdit } from "@/auth/role";
import {
  currentUserSub,
  ensureAuth,
  isAuthenticated,
  loginFollows,
} from "@/auth/session";
import type { TransferReport } from "@/store/createTransfer";
import {
  appendRecipe,
  insertCreated,
  keepCreateConflict,
  type AppendResult,
} from "@/store/appendRecipe";
import {
  deleteRecipe,
  forgetImages,
  forgetRecipe,
  forgetUpdate,
  type DeleteResult,
} from "@/store/deleteRecipe";
import {
  DEFAULT_SETTINGS,
  inApiList,
  loadRecipes,
  loadRecipesFromApi,
  loadSettings,
  showCachedData,
} from "@/store/loadSources";
import { heldDeletions } from "@/store/pendingDeletes";
import { pendingSummaryOf, type PendingSummary } from "@/store/pendingSummary";
import {
  readPendingUpdate,
  readPendingUpdates,
  type PendingUpdate,
} from "@/store/pendingUpdates";
import type { UpdateReport } from "@/store/updateTransfer";
import {
  discardMine,
  keepAsCopy,
  keepMine,
  recreate,
  updateMarks,
  withLocalUpdates,
  type DecisionResult,
  type LocalUpdateHost,
  type UpdateMark,
} from "@/store/localUpdates";
import type { LocalStatus } from "@/js/localStatus";
import type { FavoriteAction, PendingFavorite } from "@/store/pendingFavorites";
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
  transferOwnUpdates,
  uploadOwnImages,
  type TransferHost,
} from "@/store/transferRun";
import {
  loadCompleteRecipe,
  loadRecipeDetailFromApi,
  prefetchRecipeDetails,
  type CompleteEntry,
} from "@/store/recipeDetails";
import {
  adoptLinkedImage,
  applySaved,
  loadCompleteEntry,
  noteServerVersion,
  saveRecipe,
  saveTags,
  type AdoptResult,
  type RevisionHost,
} from "@/store/listRevisions";
import { scheduleIdbCleanup } from "@/store/idbCleanup";
import type { ImageUploadReport } from "@/store/imageUploads";
import {
  noteQueuedPhoto,
  refreshQueuedPhotos,
  type QueuedPhotoUrls,
} from "@/store/queuedPhotos";
import {
  commitDelete,
  flushDueDeletes,
  scheduleDelete,
  undoDelete,
  type DeleteHost,
  type DeleteRejected,
  type ScheduleResult,
  type UndoResult,
} from "@/store/scheduledDeletes";
import type {
  LocalUpdate,
  SaveCondition,
  SaveResult,
} from "@/store/saveRecipe";
import { noteDeleted, withPending } from "@/store/listSync";
import type { Recipe } from "@/types/recipe";
import type { Settings } from "@/types/settings";

/**
 * Herkunft der geladenen Daten: noch nichts, API (auch eine verbindliche
 * Ablehnung wie 403 für `pending`) oder Offline-Cache (vorläufig oder Ersatz).
 * `cache` nur, wenn tatsächlich Daten aus dem Cache gelesen wurden.
 */
export type DataSource = "none" | "api" | "cache";

/** Ergebnisse von `appendRecipe` und `deleteRecipe`, siehe deren Module. */
export type { AppendResult, DeleteResult };

/**
 * Ergebnis der Übertragung vorgemerkter Änderungen (12.6, für den Toast):
 * Zähler des Laufs, dazu die IDs aller Einträge, die eine Entscheidung
 * brauchen (`conflict`, `gone`; „Ansehen“ öffnet das Sheet des ersten).
 */
export interface UpdateTransferReport extends UpdateReport {
  decide: string[];
}

// Single-Flight für loadAll(): Anfragen während eines Laufs lösen genau einen
// weiteren Lauf aus, falls der laufende keine API-Daten geliefert hat.
let loadAllInFlight: Promise<void> | null = null;
let loadAllRerun = false;

// Single-Flight für transferPending() je Tab (Nacharbeit 1, Muster
// loadAll): Ein Aufruf während eines Laufs in diesem Tab wird nicht
// übersprungen, sondern löst direkt danach genau einen weiteren Lauf aus
// (sonst blieben eben bearbeitete bzw. freigegebene Änderungen bis zum
// nächsten Auslöser liegen). Hält ein anderer Tab den Lock, bleibt es beim
// Überspringen (`ran: false`).
let transferInFlight: Promise<boolean> | null = null;
let transferRerun = false;

/**
 * Ergebnis des Anstoßens einer Übertragung (Entscheidungen, 12.6):
 * gelaufen, übersprungen (anderer Tab hält den Lock) oder ohne Sitzung.
 */
export type TransferKick = "ran" | "skipped" | "offline";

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
    settings: { ...DEFAULT_SETTINGS } as Settings,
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
    /**
     * Offene vorgemerkte Änderungen (12.6, `pendingUpdates`) je Rezept-ID:
     * Kennzeichen und Überlagerung ohne IDB-Lesung je Karte. Gesetzt beim
     * Lesen der Vormerkung, nach Speichern, Entscheidung und Lauf.
     */
    updateStates: {} as Record<string, UpdateMark>,
    /** Ergebnis der letzten Übertragung vorgemerkter Änderungen (Toast) */
    updateReport: null as UpdateTransferReport | null,
    /** `sub` der Sitzung (auch abgelaufen), für Rechte in der Oberfläche */
    userSub: null as string | null,
    /** Zuletzt abgelehnte verzögerte Löschung (für Toasts) */
    deleteRejected: null as DeleteRejected | null,
    /** Letzter Upload vorgemerkter Fotos mit verworfenen Einträgen (für Toasts, 7.1) */
    imageUploadReport: null as ImageUploadReport | null,
    /**
     * Vorgemerkte Titelfotos (12.8, `store/queuedPhotos.ts`): Rezept-ID →
     * Object-URL bzw. `""` (Entfernen vorgemerkt). Geht in der Anzeige vor
     * dem Serverfoto; gesetzt nur über `refreshQueuedPhotos`/`noteQueuedPhoto`.
     */
    queuedPhotos: {} as QueuedPhotoUrls,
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
    /**
     * Kennzeichen an Karte und Rezeptkopf (`js/localStatus.ts`): vorgemerkte
     * Anlage („nur auf diesem Gerät“, „abgelehnt“) vor vorgemerkter Änderung
     * (12.6: geändert, Konflikt, gelöscht, abgelehnt).
     */
    localStatus:
      (state) =>
      (uuid: string): LocalStatus | null => {
        if (state.rejectedIds.includes(uuid)) return "rejected";
        if (state.pendingIds.includes(uuid)) return "pending";
        const mark = state.updateStates[uuid];
        if (!mark) return null;
        return mark.state === "rejected" ? "updateRejected" : mark.state;
      },
    /** Grund einer abgelehnten Änderung (Klartext des Servers), sonst leer. */
    updateReason:
      (state) =>
      (uuid: string): string =>
        state.updateStates[uuid]?.reason ?? "",
  },

  actions: {
    // --- Laden (Start, Login, Token-Erneuerung, wieder online; Ladepfad in
    // `store/loadSources.ts`) ---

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
     *
     * Liefert `true`, wenn ein Lauf dieses Tabs die Anfrage abgedeckt hat,
     * `false`, wenn ein anderer Tab den Lock hielt. Ein Aufruf während eines
     * Laufs dieses Tabs bekommt einen Nachlauf (`transferRerun`).
     */
    transferPending(): Promise<boolean> {
      if (transferInFlight) {
        transferRerun = true;
        return transferInFlight;
      }
      transferInFlight = (async () => {
        try {
          let ran: boolean;
          do {
            transferRerun = false;
            ran = (await withTransferLock(() => this.transferPendingLocked()))
              .ran;
          } while (ran && transferRerun);
          return ran;
        } finally {
          transferInFlight = null;
          transferRerun = false;
        }
      })();
      return transferInFlight;
    },

    /** Übertragung anstoßen, nur mit gültiger Sitzung (`TransferKick`). */
    async kickTransfer(): Promise<TransferKick> {
      if (!(await isAuthenticated())) return "offline";
      return (await this.transferPending()) ? "ran" : "skipped";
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
        transferUpdates: () => this.transferUpdates(),
        transferFavorites: () => this.transferFavorites(),
        uploadQueuedImages: () => this.uploadQueuedImages(),
        onImageUploadReport: (report) => {
          this.imageUploadReport = report;
        },
      };
    },

    /**
     * Vorgemerkte Änderungen übertragen (`transferOwnUpdates`, 12.5), nach
     * den Anlagen: Antworten des Servers samt Revision in Liste und
     * Detail-Cache, nach 403 die Rolle neu laden. Fehler bleiben still.
     */
    async transferUpdates(): Promise<void> {
      const sub = await this.knownSub();
      const report = await transferOwnUpdates(sub, {
        onServerVersion: (detail, settled) => {
          // Erledigt: Die Liste zeigt wieder den Server
          if (settled) delete this.updateStates[detail.id];
          noteServerVersion(this.revisionHost(), detail);
        },
        onForbidden: () => void this.loadSettings(true),
      });
      // Markierungen neu; Rezepte, die erst dieser Lauf übergeben hat
      // (Konflikt nach dem Anlegen), zeigen ihre lokale Fassung
      const entries = await this.refreshUpdates();
      if (
        report &&
        report.transferred + report.rejected + report.conflicts + report.gone >
          0
      ) {
        this.updateReport = {
          ...report,
          decide: entries
            .filter((e) => e.state === "conflict" || e.state === "gone")
            .map((e) => e.recipe.recipe_uuid),
        };
      }
    },

    /** Offene Änderungen des Nutzers; ohne `sub` oder nicht lesbar: leer. */
    async ownUpdates(): Promise<PendingUpdate[]> {
      const sub = await this.knownSub();
      if (!sub) return [];
      try {
        return await readPendingUpdates(sub);
      } catch (e) {
        console.warn("Pending updates not readable", e);
        return [];
      }
    },

    /** Markierungen der offenen Änderungen setzen (Kennzeichen, 12.6). */
    noteUpdates(entries: readonly PendingUpdate[]) {
      this.updateStates = updateMarks(entries);
    },

    /**
     * Liste mit offenen Änderungen überlagern und Markierungen setzen;
     * überlagerte Zeilen haben keine Listen-Revision (Inhalt ≠ Server).
     * Zum Löschen vorgemerkte (`held`) kommen nicht hinzu.
     */
    withUpdates(
      recipes: Recipe[],
      entries: readonly PendingUpdate[],
      held?: ReadonlySet<string>,
    ): Recipe[] {
      this.noteUpdates(entries);
      for (const e of entries) delete this.listRevisions[e.recipe.recipe_uuid];
      return withLocalUpdates(recipes, entries, held);
    },

    /** Vormerkung neu lesen: Markierungen und Überlagerung der Liste. */
    async refreshUpdates(): Promise<PendingUpdate[]> {
      const entries = await this.ownUpdates();
      const held = await heldDeletions();
      this.recipes = this.withUpdates(this.recipes, entries, held);
      return entries;
    },

    // --- Entscheidungen zu vorgemerkten Änderungen (12.6, Ablauf in
    // `store/localUpdates.ts`) ---

    /** Zustand und Rückrufe für `store/localUpdates.ts` */
    localUpdateHost(): LocalUpdateHost {
      return {
        sub: () => this.knownSub(),
        recipes: () => this.recipes,
        revisions: () => this.listRevisions,
        marks: () => this.updateStates,
        saveRecipes: () => this.saveRecipes(),
        dropRow: (uuid) => {
          noteDeleted(uuid);
          const index = this.recipes.findIndex((r) => r.recipe_uuid === uuid);
          if (index >= 0) this.recipes.splice(index, 1);
          delete this.listRevisions[uuid];
          this.saveRecipes();
        },
        appendRecipe: (recipe, options) => this.appendRecipe(recipe, options),
        loadServer: async (uuid) => {
          if (!(await isAuthenticated())) throw new OfflineError();
          const detail = await recipeApi.get(uuid);
          const recipe = detailToRecipe(detail);
          void writeRecipeDetail(recipe, detail.revision);
          return { recipe, revision: detail.revision };
        },
        transfer: () => this.kickTransfer(),
      };
    },

    /** „Meine übernehmen“ (Konflikt): Serverfassung wird Basis, übertragen. */
    keepMine(uuid: string): Promise<DecisionResult> {
      return keepMine(this.localUpdateHost(), uuid);
    },

    /**
     * „Meine verwerfen“ bzw. „Verwerfen“: Eintrag weg, Serverstand (samt
     * Upload-Vormerkung, also wieder das Serverfoto).
     */
    async discardMine(uuid: string): Promise<DecisionResult> {
      try {
        return await discardMine(this.localUpdateHost(), uuid);
      } finally {
        await this.refreshQueuedPhotos();
      }
    },

    /**
     * „Meine als Kopie behalten“ (Konflikt): eigene Fassung als neues Rezept;
     * das vorgemerkte Foto geht mit an die Kopie.
     */
    async keepAsCopy(uuid: string): Promise<DecisionResult> {
      try {
        return await keepAsCopy(this.localUpdateHost(), uuid);
      } finally {
        await this.refreshQueuedPhotos();
      }
    },

    /** „Wieder anlegen“ (auf dem Server gelöscht): gleiche ID, O8. */
    recreateRecipe(uuid: string): Promise<DecisionResult> {
      return recreate(this.localUpdateHost(), uuid);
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
     * Noch nicht übertragene Vormerkungen des angemeldeten Nutzers (12.9,
     * Abmelde-Rückfrage), `null`, wenn nicht lesbar; siehe
     * `store/pendingSummary.ts`. Vor `logout()` aufrufen.
     */
    async pendingSummary(): Promise<PendingSummary | null> {
      return pendingSummaryOf(await this.knownSub());
    },

    /**
     * Vorgemerkte Bildänderungen hochladen (`store/imageUploads.ts`), nur für
     * Rezepte, die der Server hat. Nur mit gültiger Sitzung aufrufen; ohne
     * `sub` geschieht nichts.
     */
    async uploadQueuedImages(): Promise<ImageUploadReport> {
      try {
        return await uploadOwnImages(await this.knownSub(), (uuid, imageId) => {
          const recipe = this.recipes.find((r) => r.recipe_uuid === uuid);
          if (recipe) recipe.first_image_id = imageId;
        });
      } finally {
        // Hochgeladen bzw. verworfen: wieder das Serverfoto
        await this.refreshQueuedPhotos();
      }
    },

    /**
     * Vorgemerkte Titelfotos neu lesen (12.8): beim Laden, nach dem Upload,
     * nach Verwerfen und Löschen. Fehler bleiben still.
     */
    async refreshQueuedPhotos(): Promise<void> {
      try {
        await refreshQueuedPhotos(await this.knownSub(), (urls) => {
          this.queuedPhotos = urls;
        });
      } catch (e) {
        console.warn("Queued photos not readable", e);
      }
    },

    /** Eben vorgemerktes Foto sofort zeigen (Editor, `queueImageUploads`). */
    noteQueuedPhoto(uuid: string, photo: Blob | null, id: string) {
      noteQueuedPhoto({ uuid, photo, id }, (urls) => {
        this.queuedPhotos = urls;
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
      // Vorgemerkte Fotos zeigen (12.8), auch ohne Netz und vor dem Upload
      void this.refreshQueuedPhotos();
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
        const cleanup = scheduleIdbCleanup({
          sub: this.userSub,
          listFromApi: sources[1] === "api",
          // Nicht die überlagerte Liste: Sie hängt Zeilen offener Änderungen
          // selbst an, ein auf dem Server gelöschtes Rezept gälte sonst als
          // gelistet und würde nie `gone` (Nacharbeit 1)
          recipeIds: () =>
            this.recipes
              .map((r) => r.recipe_uuid)
              .filter((id) => !(id in this.updateStates) || inApiList(id)),
        });
        // Verwaiste Upload-Vormerkungen entfernt: deren URLs freigeben (12.8)
        void cleanup?.then((report) => {
          if (report.uploads > 0) return this.refreshQueuedPhotos();
        });
      }
    },

    /** Zeigt vorhandene Cache-Daten als vorläufigen Stand. */
    showCachedData(): Promise<void> {
      return showCachedData(this);
    },

    /** Settings aus API bzw. Cache (`store/loadSources.ts`). */
    loadSettings(useApi: boolean): Promise<DataSource> {
      return loadSettings(this, useApi);
    },

    /** Rezeptliste aus API, sonst Cache, localStorage oder Beispiel. */
    loadRecipes(useApi: boolean): Promise<DataSource> {
      return loadRecipes(this, useApi);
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

    // --- Löschen und Vergessen (Ablauf in `store/deleteRecipe.ts`) ---

    /** Löscht ein Rezept, Ergebnis siehe `DeleteResult` (Modul). */
    deleteRecipe(idOrIndex: string | number): Promise<DeleteResult> {
      return deleteRecipe(this, idOrIndex);
    },

    /** Entwurfsfotos und Upload-Vormerkung eines gelöschten Rezepts (7.1). */
    async forgetImages(uuid: string): Promise<void> {
      await forgetImages(this, uuid);
      await this.refreshQueuedPhotos();
    },

    /** Vorgemerkte Änderung eines gelöschten Rezepts verwerfen (still). */
    forgetUpdate(uuid: string): Promise<void> {
      return forgetUpdate(this, uuid);
    },

    /** Gelöschtes Rezept aus Liste, Vormerk-IDs und Abgleich tilgen. */
    forgetRecipe(uuid: string) {
      forgetRecipe(this, uuid);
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

    // --- Anlegen (Ablauf in `store/appendRecipe.ts`) ---

    /**
     * Legt ein Rezept mit seiner `recipe_uuid` als Backend-ID an, Ergebnis
     * siehe `AppendResult`. Nach dem Anlegen kommt das Rezept aus der Antwort
     * direkt in die Liste (kein Neuladen). Nur Ausfälle (offline, Timeout,
     * 5xx) merken das Rezept zur Übertragung vor; eine Ablehnung (4xx) oder
     * eine abgelaufene Sitzung (Login folgt) speichert nichts. `onlyNew`
     * (neues Rezept im Editor, 7.1): ein 409 überschreibt nie ein vorhandenes
     * Rezept, auch nicht bei der späteren Übertragung.
     */
    appendRecipe(
      recipe: Recipe,
      options: { onlyNew?: boolean } = {},
    ): Promise<AppendResult> {
      return appendRecipe(this, recipe, options);
    },

    /** Fremder Stand nach eigenem 409 beim Anlegen (12.5), siehe Modul. */
    keepCreateConflict(
      recipe: Recipe,
      base: RecipeDetail,
      current: RecipeDetail,
    ): Promise<void> {
      return keepCreateConflict(this, recipe, base, current);
    },

    /** Vom Backend angelegtes Rezept in Liste und Cache übernehmen. */
    insertCreated(detail: RecipeDetail) {
      insertCreated(this, detail);
    },

    // --- Speichern und Revision der Listenzeile (Ablauf in
    // `store/listRevisions.ts`, W.73) ---

    /** Zustand und Rückrufe für `store/listRevisions.ts` */
    revisionHost(): RevisionHost {
      return {
        recipes: () => this.recipes,
        revisions: () => this.listRevisions,
        setRevisions: (revisions) => {
          this.listRevisions = revisions;
        },
        isPending: (uuid) => this.pendingIds.includes(uuid),
        hasOpenUpdate: (uuid) => uuid in this.updateStates,
        readOpenUpdate: async (uuid) => {
          const sub = await this.knownSub();
          if (!sub) return null;
          return readPendingUpdate(sub, uuid).catch(() => null);
        },
        onLocalUpdate: (uuid, update) => this.onLocalUpdate(uuid, update),
        clearRejected: (uuid) => {
          this.rejectedIds = this.rejectedIds.filter((id) => id !== uuid);
        },
        saveRecipes: () => this.saveRecipes(),
        loadRecipeDetailFromApi: (id) => this.loadRecipeDetailFromApi(id),
      };
    },

    /**
     * Änderung vorgemerkt (12.6): Kennzeichen „geändert“ (`conflict` und
     * `gone` bleiben), keine Listen-Revision mehr (die Zeile zeigt die lokale
     * Fassung). War der Eintrag schon offen und besteht eine Sitzung, geht er
     * gleich raus (`true`: wird jetzt übertragen; läuft schon ein Lauf, folgt
     * ein Nachlauf); nach einem Ausfall wartet er auf den nächsten Auslöser.
     */
    async onLocalUpdate(uuid: string, update: LocalUpdate): Promise<boolean> {
      this.updateStates[uuid] = { state: update.state ?? "changed" };
      delete this.listRevisions[uuid];
      if (update.queued !== "edited" || update.state) return false;
      if (!(await isAuthenticated())) return false;
      void this.transferPending();
      return true;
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
    setRecipe(recipe: Recipe, condition?: SaveCondition): Promise<SaveResult> {
      return saveRecipe(this.revisionHost(), recipe, condition);
    },

    /**
     * Speichert nur die Tags (`PUT` ohne `data`: Die Listenzeile kennt
     * Zutaten und Schritte nicht). Ergebnis wie `setRecipe`. Mit Revision der
     * Listenzeile bedingt (12.4): Bei 409 zeigt die Liste danach den Stand
     * des Servers (`failed` mit `ConflictError`); ohne Revision unbedingt.
     */
    setRecipeTags(uuid: string, tags: string[]): Promise<SaveResult> {
      return saveTags(this.revisionHost(), uuid, tags);
    },

    /** Fassung einer Serverantwort samt Revision übernehmen (12.4), siehe Modul. */
    noteServerVersion(
      detail: RecipeDetail,
      options: { listRow?: boolean } = {},
    ) {
      noteServerVersion(this.revisionHost(), detail, options);
    },

    /** Verlinktes Bild übernehmen (U.22/U.25), Ergebnis siehe `AdoptResult`. */
    adoptLinkedImage(uuid: string): Promise<AdoptResult> {
      return adoptLinkedImage(this.revisionHost(), uuid);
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
      applySaved(this.revisionHost(), uuid, update, result);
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

    /** Rezeptliste aus der API samt lokalem Stand (`store/loadSources.ts`). */
    loadRecipesFromApi(): Promise<void> {
      return loadRecipesFromApi(this);
    },

    // --- Detail (Ablauf in `store/recipeDetails.ts`) ---

    /** Vollständige Fassung oder `null`, siehe `loadCompleteRecipe`. */
    loadCompleteRecipe(recipe: Recipe): Promise<Recipe | null> {
      return loadCompleteRecipe(recipe);
    },

    /** Vollständige Fassung samt Revision (Editor, 12.4), siehe `loadCompleteEntry`. */
    loadCompleteEntry(recipe: Recipe): Promise<CompleteEntry | null> {
      return loadCompleteEntry(this.revisionHost(), recipe);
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
