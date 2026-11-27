<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useColorMode } from "@vueuse/core";
import { useRecipeStore } from "@/store/recipeStore";
import { logout } from "@/auth/oidc";
import { readStoredProfile, refreshRoleOnce, roleLabel } from "@/auth/role";
import { usePendingUsers } from "@/composables/usePendingUsers";
import { useConfirm } from "@/composables/useConfirm";
import { logoutConfirmOptions } from "@/js/appendFeedback";
import DiagnosticsPanel from "@/components/admin/DiagnosticsPanel.vue";

declare const __COMMIT_HASH__: string;
const commitHash = __COMMIT_HASH__;

const router = useRouter();
const recipeStore = useRecipeStore();
const { confirm } = useConfirm();
const { store: colorMode } = useColorMode({
  attribute: "data-bs-theme",
  storageKey: "my-cookbook-color-mode",
});

const role = computed(() => recipeStore.settings.role);
// Erst anzeigen, wenn die Rolle aus Server oder Cache feststeht; der
// Vorgabewert `readonly` davor gilt nur für die Rechte.
const roleText = computed(() =>
  recipeStore.roleKnown ? roleLabel(role.value) : null,
);
const isAdmin = computed(() => role.value === "admin");

// Name und E-Mail aus `/me` (offline: letzte Antwort für diesen `sub`).
// /settings hat keinen Rollen-Guard, deshalb hier auffrischen.
const profile = computed(() => readStoredProfile(recipeStore.userSub));
onMounted(refreshRoleOnce);

/** Initialen aus den ersten beiden Wörtern des Namens. */
const initials = computed(() =>
  (profile.value?.displayName ?? "")
    .split(/[\s._@-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join(""),
);

const { pendingCount } = usePendingUsers();

/**
 * Abmelden mit Rückfrage; offene Vormerkungen nennt sie mit Zahl (12.9, O9).
 * Gezählt wird vor `logout()`, danach ist Schreiben gesperrt. Nicht lesbar:
 * Rückfrage ohne Zahl (Warnung im Log, `pendingSummary`).
 */
async function handleLogout() {
  const open = await recipeStore.pendingSummary();
  const ok = await confirm(logoutConfirmOptions(open?.total ?? 0));
  if (!ok) return;
  await logout();
}
</script>

<template>
  <div id="profile-view">
    <h1 class="visually-hidden">Profil</h1>
    <BContainer class="py-3">
      <!-- User Info -->
      <div class="d-flex align-items-center gap-3 mb-4">
        <div
          class="profile-avatar d-flex align-items-center justify-content-center"
          aria-hidden="true"
        >
          <span v-if="initials" class="profile-initials">{{ initials }}</span>
          <i v-else class="bi bi-person-fill"></i>
        </div>
        <div class="profile-identity">
          <div v-if="profile" class="profile-name">
            {{ profile.displayName }}
          </div>
          <div v-if="profile?.email" class="profile-email">
            {{ profile.email }}
          </div>
          <div v-if="roleText" class="profile-role">{{ roleText }}</div>
        </div>
      </div>

      <!-- Appearance -->
      <h2 class="section-label">Darstellung</h2>

      <div class="settings-card mb-1">
        <div class="theme-toggle">
          <button
            :class="['theme-btn', { active: colorMode === 'light' }]"
            @click="colorMode = 'light'"
          >
            <i class="bi bi-sun-fill"></i>
            Hell
          </button>
          <button
            :class="['theme-btn', { active: colorMode === 'dark' }]"
            @click="colorMode = 'dark'"
          >
            <i class="bi bi-moon-fill"></i>
            Dunkel
          </button>
          <button
            :class="['theme-btn', { active: colorMode === 'auto' }]"
            @click="colorMode = 'auto'"
          >
            <i class="bi bi-circle-half"></i>
            System
          </button>
        </div>
      </div>
      <p class="profile-hint mb-4">Gilt nur auf diesem Gerät.</p>

      <!-- Verwaltung (nur admin); springt zum Abschnitt „Nutzer“, wo die
           Wartenden oben stehen. -->
      <button
        v-if="isAdmin"
        class="profile-link-item admin-link mb-4"
        @click="router.push('/administration#nutzer')"
      >
        <i class="bi bi-shield-lock"></i>
        <span class="admin-link-text">
          <span>Verwaltung</span>
          <small>Nutzer, KI, Links, Wartung</small>
        </span>
        <span
          v-if="pendingCount"
          class="pending-badge ms-auto"
          :aria-label="`${pendingCount} warten auf Freigabe`"
          >{{ pendingCount }}</span
        >
        <i
          class="bi bi-chevron-right"
          :class="{ 'ms-auto': !pendingCount }"
        ></i>
      </button>

      <!-- Gerätediagnose (nur admin, W.101) -->
      <DiagnosticsPanel v-if="isAdmin" />

      <!-- Logout -->
      <div class="mt-3 mb-4">
        <button class="profile-link-item text-danger" @click="handleLogout">
          <i class="bi bi-box-arrow-left"></i>
          <span>Abmelden</span>
        </button>
      </div>

      <!-- Version -->
      <p class="text-center text-muted" style="font-size: 0.7rem; opacity: 0.5">
        Version: {{ commitHash }}
      </p>
    </BContainer>
  </div>
</template>

<style scoped>
.profile-avatar {
  width: 48px;
  height: 48px;
  border-radius: var(--radius-circle);
  background: var(--color-divider);
  font-size: var(--font-size-xl);
  color: var(--color-text-muted);
  flex-shrink: 0;
}

.profile-initials {
  font-size: var(--font-size-lg);
  font-weight: 600;
  color: var(--color-text);
}

.profile-identity {
  min-width: 0;
}

.profile-name {
  font-size: var(--font-size-lg);
  font-weight: 600;
  color: var(--color-text);
}

.profile-email,
.profile-role {
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.profile-name,
.profile-email {
  overflow-wrap: anywhere;
}

.profile-hint {
  padding: 0 var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.admin-link-text {
  display: flex;
  flex-direction: column;
}

.admin-link-text small {
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.pending-badge {
  min-width: 1.5rem;
  padding: 0 var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--color-danger);
  color: var(--color-text-on-danger);
  font-size: var(--font-size-sm);
  font-weight: 600;
  line-height: 1.5rem;
  text-align: center;
}

.settings-card {
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-3);
}

.profile-link-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-raised);
  font-size: var(--font-size-base);
  color: var(--color-text);
  cursor: pointer;
  text-align: left;
}

.profile-link-item:hover {
  background: var(--color-divider);
}

.theme-toggle {
  display: flex;
  gap: var(--space-2);
}

.theme-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition: all 0.15s ease;
}

.theme-btn:hover {
  background: var(--color-divider);
}

.theme-btn.active {
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  border-color: var(--color-primary);
}
</style>
