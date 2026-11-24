import { ApiError, serverDetail } from "@/api/client";

/** Fehlertext aus einer API-Antwort (`{"detail": "..."}`), sonst Fallback. */
export function apiDetail(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    const detail = serverDetail(e.detail);
    if (typeof detail === "string") return detail;
  }
  return fallback;
}
