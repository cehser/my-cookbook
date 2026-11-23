import { ApiError } from "@/api/client";

/** Fehlertext aus einer API-Antwort (`{"detail": "..."}`), sonst Fallback. */
export function apiDetail(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    try {
      const detail = (JSON.parse(e.detail) as { detail?: unknown }).detail;
      if (typeof detail === "string") return detail;
    } catch {
      /* kein JSON */
    }
  }
  return fallback;
}
