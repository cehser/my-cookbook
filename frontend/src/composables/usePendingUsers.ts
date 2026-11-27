/**
 * Zähler wartender Nutzer (`pending`) für Admins: am Profil-Tab und an der
 * Zeile „Verwaltung“ im Profil (P-04, E8).
 *
 * Quelle ist `GET /admin/users` (für Nicht-Admins 403, deshalb nur mit
 * Admin-Rolle aus `store.settings.role`). Abruf einmal je Seitenaufruf mit
 * gültiger Sitzung und bei jeder Rückkehr in den Vordergrund; ohne gültige
 * Sitzung beim nächsten Auslöser erneut. Offline, bei Abruffehler und bei 0
 * kein Zähler, keine Meldung.
 */

import {
  computed,
  effectScope,
  ref,
  watch,
  type ComputedRef,
  type EffectScope,
} from "vue";
import { useDocumentVisibility, useOnline } from "@vueuse/core";
import { adminApi } from "@/api/admin";
import { isAuthenticated } from "@/auth/session";
import { createFlight } from "@/js/singleFlight";
import { onTestReset } from "@/js/testReset";
import { useRecipeStore } from "@/store/recipeStore";

type Role = string | null | undefined;

const count = ref<number | null>(null);
let fetched = false;
/** Abruf als Single-Flight (in Specs je Test neu, W.93) */
const running = createFlight<void>();

/**
 * Anzahl wartender Nutzer abrufen. Nur für `admin` und mit Netz; ohne
 * `force` höchstens einmal je Seitenaufruf (Rückkehr in den Vordergrund
 * erzwingt einen neuen Abruf).
 */
export function refreshPendingUsers(role: Role, force = false): Promise<void> {
  if (role !== "admin" || !navigator.onLine) {
    if (role !== "admin") count.value = null;
    return Promise.resolve();
  }
  if (!running.current && fetched && !force) return Promise.resolve();
  return running.run(async () => {
    try {
      // Ohne gültige Sitzung gilt der Abruf nicht als erledigt.
      if (!(await isAuthenticated())) return;
      fetched = true;
      const users = await adminApi.listUsers();
      count.value = users.filter((u) => u.role === "pending").length;
    } catch {
      count.value = null;
    }
  });
}

/**
 * Angezeigter Zähler: Anzahl > 0 nur für `admin` und mit Netz, sonst 0
 * (nicht anzeigen).
 */
export function visiblePendingCount(
  role: Role,
  online: boolean,
  value: number | null,
): number {
  return role === "admin" && online && value ? value : 0;
}

let scope: EffectScope | null = null;
const online = ref(true);

/**
 * Auslöser einmal je Seitenaufruf einrichten (unabhängig vom Komponenten-Leben).
 * Rolle wird admin und wieder online: Abruf, falls in diesem Seitenaufruf noch
 * keiner lief; Rückkehr in den Vordergrund: immer neuer Abruf.
 */
function start(role: () => Role): void {
  if (scope) return;
  scope = effectScope(true);
  scope.run(() => {
    const network = useOnline();
    const visibility = useDocumentVisibility();
    watch(role, (r) => void refreshPendingUsers(r), { immediate: true });
    watch(
      network,
      (on) => {
        online.value = on;
        if (on) void refreshPendingUsers(role());
      },
      { immediate: true },
    );
    watch(visibility, (state) => {
      if (state === "visible") void refreshPendingUsers(role(), true);
    });
  });
}

/** Zähler für die Oberfläche; 0 heißt: nicht anzeigen. */
export function usePendingUsers(): { pendingCount: ComputedRef<number> } {
  const store = useRecipeStore();
  const role = () => store.settings.role;
  start(role);
  return {
    pendingCount: computed(() =>
      visiblePendingCount(role(), online.value, count.value),
    ),
  };
}

/** Nur für Tests: Modulzustand samt Auslösern zurücksetzen. */
export function resetPendingUsers(): void {
  scope?.stop();
  scope = null;
  online.value = true;
  count.value = null;
  fetched = false;
}
onTestReset(resetPendingUsers);
