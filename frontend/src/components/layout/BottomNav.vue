<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import { usePendingUsers } from "@/composables/usePendingUsers";

const route = useRoute();
// Wartende Nutzer am Profil-Tab, nur für Admins (0 = kein Zähler)
const { pendingCount } = usePendingUsers();

const tabs = [
  { name: "Gallery", path: "/", icon: "bi-house", label: "Home" },
  { name: "Search", path: "/search", icon: "bi-search", label: "Suche" },
  {
    name: "Favorites",
    path: "/favorites",
    icon: "bi-star",
    label: "Favoriten",
  },
  {
    name: "Settings",
    path: "/settings",
    icon: "bi-person",
    label: "Profil",
  },
] as const;

const activeTab = computed(() => {
  const name = route.name;
  // Administration is a sub-page of Profile/Settings
  if (name === "Administration") return "Settings";
  return tabs.find((t) => t.name === name)?.name ?? "Gallery";
});
</script>

<template>
  <nav class="bottom-nav" aria-label="Hauptnavigation">
    <router-link
      v-for="tab in tabs"
      :key="tab.name"
      :to="tab.path"
      class="bottom-nav-item"
      :class="{ active: activeTab === tab.name }"
      :aria-current="activeTab === tab.name ? 'page' : undefined"
    >
      <span class="bottom-nav-icon">
        <i class="bi" :class="tab.icon"></i>
        <span
          v-if="tab.name === 'Settings' && pendingCount"
          class="bottom-nav-badge"
          aria-hidden="true"
          >{{ pendingCount }}</span
        >
      </span>
      <span>{{ tab.label }}</span>
      <span
        v-if="tab.name === 'Settings' && pendingCount"
        class="visually-hidden"
        >, {{ pendingCount }} warten auf Freigabe</span
      >
    </router-link>
  </nav>
</template>

<style scoped>
.bottom-nav {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  display: flex;
  justify-content: space-around;
  align-items: center;
  height: calc(var(--bottom-nav-height) + env(safe-area-inset-bottom, 0));
  padding-bottom: env(safe-area-inset-bottom, 0);
  background: var(--color-chrome);
  border-top: 1px solid var(--color-chrome-border);
  z-index: var(--z-bottom-nav);
}

.bottom-nav-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex: 1;
  height: 100%;
  color: var(--color-chrome-muted);
  text-decoration: none;
  font-size: var(--font-size-xs);
  gap: 2px;
  transition: color var(--transition-fast);
  -webkit-tap-highlight-color: transparent;
  user-select: none;
}

.bottom-nav-item .bi {
  font-size: 1.25rem;
}

.bottom-nav-icon {
  position: relative;
  display: inline-flex;
}

.bottom-nav-badge {
  position: absolute;
  top: -0.25rem;
  left: 70%;
  min-width: 1.1rem;
  padding: 0 0.3rem;
  border-radius: var(--radius-pill);
  background: var(--color-danger);
  color: var(--color-text-on-danger);
  font-size: 0.65rem;
  font-weight: 600;
  line-height: 1.1rem;
  text-align: center;
}

.bottom-nav-item.active {
  color: var(--color-chrome-text);
}

.bottom-nav-item:hover {
  color: var(--color-chrome-text);
}

.bottom-nav-item.active .bi {
  transform: scale(1.1);
}
</style>
