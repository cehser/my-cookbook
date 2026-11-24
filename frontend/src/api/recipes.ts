/**
 * Recipe API service – typed wrappers around the generic API client.
 */

import { api } from "@/api/client";
import { AI_TIMEOUT_MS } from "@/api/ai";

// --- Response types (matching backend schemas) ---

export interface RecipeListItem {
  id: string;
  recipe_name: string;
  author: string | null;
  subtitle: string | null;
  tags: string[];
  imageurl: string | null;
  first_image_id: string | null;
  updated_at: string;
  created_by: string | null;
  /** Revision des Servers (12.2), neu bei jeder Änderung der Rezeptzeile */
  revision: string;
}

export interface RecipeListResponse {
  items: RecipeListItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface RecipeDetail {
  id: string;
  recipe_name: string;
  data: Record<string, unknown>;
  tags: string[];
  first_image_id: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  /** Revision des Servers (12.2); gehört nie ans `Recipe` (O16) */
  revision: string;
}

export interface TagItem {
  id: number;
  name: string;
}

// --- Request types ---

export interface RecipeCreatePayload {
  recipe_name: string;
  data: Record<string, unknown>;
  tags?: string[];
}

export interface RecipeUpdatePayload {
  recipe_name?: string;
  data?: Record<string, unknown>;
  tags?: string[];
  /**
   * Bedingtes Speichern (12.2/12.4): Revision, auf der die Änderung beruht,
   * und die neue Revision (frisch je Versuch, nie gleich der Basis). Weicht
   * der Server ab: 409 → `ConflictError`.
   */
  base_revision?: string;
  revision?: string;
}

export interface ListRecipesParams {
  q?: string;
  tag?: string;
  sort?: "updated" | "name" | "created";
  order?: "asc" | "desc";
  page?: number;
  page_size?: number;
}

// --- API calls ---

function buildQuery(
  params: Record<string, string | number | undefined>,
): string {
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== "",
  );
  if (entries.length === 0) return "";
  return (
    "?" +
    entries
      .map(
        ([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`,
      )
      .join("&")
  );
}

const LIST_PAGE_SIZE = 200; // Maximum des Backends
// Backend: 30 s für den Download, dazu Verarbeitung und Antwort
const ADOPT_IMAGE_TIMEOUT_MS = 45_000;

export const recipeApi = {
  /** List recipes with search, filter, sort, pagination. */
  list(params: ListRecipesParams = {}) {
    const qs = buildQuery(
      params as Record<string, string | number | undefined>,
    );
    return api.get<RecipeListResponse>(`/recipes${qs}`);
  },

  /** Lädt alle Seiten der Rezeptliste; Duplikate (über `id`) werden verworfen. */
  async listAll(): Promise<RecipeListItem[]> {
    const items: RecipeListItem[] = [];
    const seen = new Set<string>();
    for (let page = 1; ; page++) {
      const res = await recipeApi.list({ page, page_size: LIST_PAGE_SIZE });
      for (const item of res.items) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          items.push(item);
        }
      }
      const lastPage =
        res.items.length < LIST_PAGE_SIZE || page * LIST_PAGE_SIZE >= res.total;
      if (lastPage) return items;
    }
  },

  /** Get a single recipe by ID. */
  get(id: string) {
    return api.get<RecipeDetail>(`/recipes/${encodeURIComponent(id)}`);
  },

  /**
   * Legt ein Rezept mit der ID des Clients an. 409: Die ID existiert schon,
   * das Rezept dort bleibt unverändert (Abgleich per `get`).
   */
  create(id: string, payload: RecipeCreatePayload) {
    return api.post<RecipeDetail>("/recipes", { id, ...payload });
  },

  /**
   * Rezept ändern; mit `base_revision` bedingt (409 → `ConflictError` mit
   * der aktuellen Fassung), ohne unbedingt wie vor 12.2.
   */
  update(id: string, payload: RecipeUpdatePayload) {
    return api.put<RecipeDetail>(`/recipes/${encodeURIComponent(id)}`, payload);
  },

  /**
   * Verlinktes Bild (`imageurl`) übernehmen: Der Server lädt es herunter,
   * speichert es als Foto und leert `imageurl`. 422/502 mit Klartext-`detail`.
   * Download samt Weiterleitungen dauert serverseitig bis zu 30 s.
   */
  adoptImage(id: string) {
    return api.post<RecipeDetail>(
      `/recipes/${encodeURIComponent(id)}/image-from-url`,
      undefined,
      { timeoutMs: ADOPT_IMAGE_TIMEOUT_MS },
    );
  },

  /**
   * Nährwerte per KI schätzen (13.2): Der Server speichert sie in
   * `data.nutrition` und antwortet wie `get`. Liegt unter `/ai/` (Zeitbudget
   * des KI-Imports). 409 (inzwischen geändert), 422 (ohne Zutaten), 502/503/504
   * mit Klartext-`detail`.
   */
  estimateNutrition(id: string) {
    return api.post<RecipeDetail>(
      `/ai/recipes/${encodeURIComponent(id)}/nutrition`,
      undefined,
      { timeoutMs: AI_TIMEOUT_MS },
    );
  },

  /** Delete a recipe (admin only). */
  delete(id: string) {
    return api.delete<void>(`/recipes/${encodeURIComponent(id)}`);
  },

  /** List all tags. */
  listTags() {
    return api.get<TagItem[]>("/tags");
  },

  /** Set tags for a recipe (replaces existing). */
  setTags(recipeId: string, tags: string[]) {
    return api.post<string[]>(
      `/recipes/${encodeURIComponent(recipeId)}/tags`,
      tags,
    );
  },
};
