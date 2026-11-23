/**
 * Rolle des angemeldeten Nutzers für die Rollen-Guards.
 *
 * Gespeichert in localStorage (je `sub`), damit die Rolle auch ohne Netz
 * nach einem Kaltstart bekannt ist. Die Rolle steuert nur die Oberfläche;
 * das Backend prüft jede Anfrage selbst. Mit gültiger Sitzung wird sie
 * einmal je Seitenaufruf im Hintergrund aufgefrischt.
 */

import { ref } from "vue";
import { api } from "@/api/client";
import { isAuthenticated, RENEW_TIMEOUT_SECONDS } from "@/auth/session";

interface MeResponse {
  oidc_sub: string;
  display_name: string;
  email?: string | null;
  role: string;
}

interface StoredRole {
  sub: string;
  role: string;
}

const ROLE_KEY = "my-cookbook-role";

let refreshed = false;

export function readStoredRole(sub: string | null): string | null {
  if (!sub) return null;
  try {
    const stored = JSON.parse(
      localStorage.getItem(ROLE_KEY) ?? "null",
    ) as StoredRole | null;
    return stored?.sub === sub ? stored.role : null;
  } catch {
    return null;
  }
}

/** Beim Logout: gespeicherte Rolle verwerfen. */
export function clearStoredRole(): void {
  refreshed = false;
  lastProfile.value = null;
  try {
    localStorage.removeItem(ROLE_KEY);
    localStorage.removeItem(PROFILE_KEY);
  } catch {
    // Storage gesperrt: nichts zu tun
  }
}

/**
 * Rolle vom Backend (`/me`), höchstens so lange wie eine Token-Erneuerung.
 * Speichert sie; `null` bei Fehler oder Timeout.
 */
export async function fetchRole(): Promise<string | null> {
  try {
    const me = await api.get<MeResponse>("/me", {
      timeoutMs: RENEW_TIMEOUT_SECONDS * 1000,
    });
    refreshed = true;
    const profile: StoredProfile = {
      sub: me.oidc_sub,
      displayName: me.display_name,
      email: me.email ?? null,
    };
    lastProfile.value = profile;
    try {
      localStorage.setItem(
        ROLE_KEY,
        JSON.stringify({ sub: me.oidc_sub, role: me.role }),
      );
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    } catch {
      // quota/gesperrt: Rolle gilt nur für diesen Aufruf
    }
    return me.role;
  } catch {
    return null;
  }
}

let refreshing = false;

/**
 * Gespeicherte Rolle einmal je Seitenaufruf im Hintergrund auffrischen,
 * nur mit gültiger Sitzung (sonst beim nächsten Rollen-Guard erneut).
 */
export function refreshRoleOnce(): void {
  if (refreshed || refreshing) return;
  refreshing = true;
  void isAuthenticated()
    .then((ok) => (ok ? fetchRole() : null))
    .finally(() => {
      refreshing = false;
    });
}

// --- Rechte für die Oberfläche (das Backend prüft selbst) ---

/**
 * Nutzer-ID für den Vergleich `sub` ↔ `created_by`: klein geschrieben, ohne
 * Bindestriche und geschweifte Klammern (das Backend gibt `created_by` als
 * kanonische UUID aus, der IdP liefert den `sub` womöglich anders).
 */
export function normalizeUserId(id: string): string {
  return id.toLowerCase().replace(/[-{}]/g, "");
}

/** Gleicher Nutzer? Beide IDs vorhanden und normalisiert gleich. */
export function sameUser(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return !!a && !!b && normalizeUserId(a) === normalizeUserId(b);
}

/**
 * Darf bearbeiten (anlegen, ändern, duplizieren, exportieren): `editor` und
 * `admin`, wie `require_editor` im Backend. Unbekannte Rolle: nein.
 */
export function canEdit(role: string | null | undefined): boolean {
  return role === "editor" || role === "admin";
}

/** Favoriten ab `readonly`. */
export function canFavorite(role: string | null | undefined): boolean {
  return role === "readonly" || role === "editor" || role === "admin";
}

/**
 * Darf löschen, wie `can_delete_recipe` im Backend: `admin` alle Rezepte,
 * `editor` eigene (`created_by` = eigener `sub`), ohne `created_by` nur
 * `admin`. Vorgemerkte Rezepte (nur auf diesem Gerät) darf ihr Ersteller
 * immer löschen; die Vormerkung enthält nur eigene.
 */
export function canDeleteRecipe(opts: {
  role: string | null | undefined;
  sub: string | null | undefined;
  createdBy: string | null | undefined;
  pending: boolean;
}): boolean {
  if (opts.pending) return true;
  if (opts.role === "admin") return true;
  return opts.role === "editor" && sameUser(opts.sub, opts.createdBy);
}

// --- Rollenbegriffe (Glossar X-06; auch für Verwaltung und App-weit) ---

/** Deutsche Bezeichnung je Rolle. */
export const ROLE_LABELS: Readonly<Record<string, string>> = {
  pending: "Wartet auf Freigabe",
  readonly: "Lesen",
  editor: "Bearbeiten",
  admin: "Verwalten",
};

/** Bezeichnung der Rolle; unbekannte oder fehlende Rolle: „Unbekannte Rolle“. */
export function roleLabel(role: string | null | undefined): string {
  return (
    (role && Object.hasOwn(ROLE_LABELS, role) && ROLE_LABELS[role]) ||
    "Unbekannte Rolle"
  );
}

// --- Profilkopf: Name und E-Mail aus `/me` ---

/**
 * Letzte Antwort von `/me`, je `sub` in localStorage (eigener Schlüssel,
 * getrennt vom Settings-Cache), damit der Profilkopf offline Name und E-Mail
 * zeigt. Gefüllt von `fetchRole`, gelöscht mit `clearStoredRole`.
 */
export interface StoredProfile {
  sub: string;
  displayName: string;
  email: string | null;
}

const PROFILE_KEY = "my-cookbook-profile";

/** Profil aus der Antwort dieses Seitenaufrufs (reaktiv). */
const lastProfile = ref<StoredProfile | null>(null);

/** Profil des Nutzers `sub`: aus diesem Seitenaufruf, sonst gespeichert, sonst `null`. */
export function readStoredProfile(
  sub: string | null | undefined,
): StoredProfile | null {
  if (!sub) return null;
  const current = lastProfile.value;
  if (current && sameUser(current.sub, sub)) return current;
  try {
    const stored = JSON.parse(
      localStorage.getItem(PROFILE_KEY) ?? "null",
    ) as StoredProfile | null;
    return stored && sameUser(stored.sub, sub) ? stored : null;
  } catch {
    return null;
  }
}
