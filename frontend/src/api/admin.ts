import {
  api,
  postFormWithProgress,
  readDownload,
  type DownloadedFile,
  type UploadProgress,
} from "./client";

/**
 * Gesamtexport: Der Timeout gilt auch für den Body. Erstellen dauert Sekunden
 * (200 Rezepte, 400 Bilder: ca. 6 s, 340 MiB), die Übertragung über einen
 * langsamen Uplink kann Minuten brauchen.
 */
export const EXPORT_TIMEOUT_MS = 15 * 60_000;

/**
 * Gesamtimport: Upload (bis 1 GiB) plus Bildverarbeitung im Backend (200
 * Bilder: Minuten). nginx wartet gleich lange (`proxy_read_timeout 1800s`).
 */
export const IMPORT_TIMEOUT_MS = 30 * 60_000;

export type ImportConflict = "skip" | "overwrite";

/** Antwort von `POST /admin/import`. */
export interface ImportSummary {
  created: number;
  skipped: number;
  overwritten: number;
  failed: number;
  images: number;
  errors: { id: string | null; recipe_name: string | null; reason: string }[];
}

export interface AdminUser {
  oidc_sub: string;
  display_name: string;
  email: string | null;
  given_name: string | null;
  family_name: string | null;
  role: string;
  created_at: string;
  last_login: string | null;
}

export interface SiteSettings {
  max_share_days: number;
  ai_model_text: string;
  ai_model_image: string;
  /** Nur lesen: ob das Backend einen OpenAI-Key hat (der Key selbst bleibt geheim). */
  openai_key_configured: boolean;
}

export type SiteSettingsUpdate = Partial<
  Pick<SiteSettings, "max_share_days" | "ai_model_text" | "ai_model_image">
>;

export interface AIConnectionTest {
  ok: boolean;
  models: { purpose: string; model: string; available: boolean }[];
}

export interface AdminShare {
  id: string;
  recipe_id: string;
  recipe_name: string;
  token: string;
  created_by: string;
  created_by_name: string;
  created_at: string;
  expires_at: string | null;
  is_active: boolean;
}

export const adminApi = {
  listUsers: () => api.get<AdminUser[]>("/admin/users"),

  updateRole: (userId: string, role: string) =>
    api.put<AdminUser>(`/admin/users/${userId}/role`, { role }),

  getSettings: () => api.get<SiteSettings>("/admin/settings"),

  updateSettings: (settings: SiteSettingsUpdate) =>
    api.put<SiteSettings>("/admin/settings", settings),

  // models.retrieve je Modell, braucht eine Antwort von OpenAI
  testAiConnection: () =>
    api.post<AIConnectionTest>("/admin/ai/test", undefined, {
      timeoutMs: 30_000,
    }),

  listShares: () => api.get<AdminShare[]>("/admin/shares"),

  revokeShare: (shareId: string) => api.delete(`/admin/shares/${shareId}`),

  /** Anzahl der Rezepte, deren Bild nur verlinkt ist (Kandidaten für `migrateImages`). */
  countExternalImages: () =>
    api.get<{ count: number }>("/admin/external-images"),

  // Long-running maintenance jobs: no client timeout
  migrateImages: () =>
    api.post<{ total_candidates: number; migrated: number; failed: number }>(
      "/admin/migrate-images",
      undefined,
      { timeoutMs: 0 },
    ),

  cleanupImages: () =>
    api.post<{ checked: number; removed: number; remaining: number }>(
      "/admin/cleanup-images",
      undefined,
      { timeoutMs: 0 },
    ),

  /** ZIP mit allen Rezepten, Tags und Bildern (Format im Plan export-import). */
  exportAll: () =>
    api.get<DownloadedFile>("/admin/export", {
      timeoutMs: EXPORT_TIMEOUT_MS,
      parse: readDownload,
    }),

  /** Gesamtexport einspielen (ZIP, Format Version 1) mit Upload-Fortschritt. */
  importAll: (
    file: File,
    onConflict: ImportConflict,
    onProgress?: UploadProgress,
  ) => {
    const body = new FormData();
    body.append("file", file);
    return postFormWithProgress<ImportSummary>(
      `/admin/import?on_conflict=${onConflict}`,
      body,
      { timeoutMs: IMPORT_TIMEOUT_MS, onProgress },
    );
  },

  stripImageIds: () =>
    api.post<{ cleaned: number }>("/admin/strip-image-ids", undefined, {
      timeoutMs: 0,
    }),
};
