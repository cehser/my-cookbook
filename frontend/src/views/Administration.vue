<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import { useRoute, useRouter } from "vue-router";
import { useRecipeStore } from "@/store/recipeStore";
import AdminUsers from "@/components/admin/AdminUsers.vue";
import AdminShares from "@/components/admin/AdminShares.vue";
import AdminExportImport from "@/components/admin/AdminExportImport.vue";
import AdminAi from "@/components/admin/AdminAi.vue";
import AdminMaintenance from "@/components/admin/AdminMaintenance.vue";

/** Abschnitte in Reihenfolge; `id` ist der Anker (`/administration#nutzer`). */
const ADMIN_SECTIONS = [
  { id: "nutzer", title: "Nutzer", icon: "bi-people" },
  { id: "freigaben", title: "Freigaben", icon: "bi-link-45deg" },
  { id: "export-import", title: "Export und Import", icon: "bi-box-seam" },
  { id: "ki-import", title: "KI-Import", icon: "bi-robot" },
  { id: "wartung", title: "Wartung", icon: "bi-tools" },
] as const;

const COMPONENTS = {
  nutzer: AdminUsers,
  freigaben: AdminShares,
  "export-import": AdminExportImport,
  "ki-import": AdminAi,
  wartung: AdminMaintenance,
} as const;

const store = useRecipeStore();
const route = useRoute();
const router = useRouter();

// Den Zugang prüft der Guard (Rolle aus localStorage); die Inhalte zeigt die
// Seite nur, solange die Rolle der Oberfläche admin ist. Stuft sich ein Admin
// selbst herab, verlässt die Seite die Verwaltung.
const isAdmin = computed(() => store.settings.role === "admin");
watch(isAdmin, (admin, was) => {
  if (was && !admin) void router.replace("/settings");
});

function goBack() {
  void router.push("/settings");
}

/** Zum Abschnitt aus dem Hash springen (Router hat kein `scrollBehavior`). */
async function scrollToHash() {
  const id = route.hash.slice(1);
  if (!id) return;
  await nextTick();
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView({ block: "start" });
  holdTarget(target);
}

// Die Abschnitte laden ihre Daten erst nach dem Sprung; wächst ein Abschnitt
// darüber, rutscht das Ziel weg. Bis zur ersten Eingabe des Nutzers (oder
// höchstens 3 s) bei jeder Größenänderung der Seite erneut zum Ziel springen.
const page = ref<HTMLElement | null>(null);
const HOLD_MS = 3000;
const STOP_EVENTS = ["wheel", "touchstart", "keydown", "mousedown"] as const;
let releaseHold: (() => void) | null = null;

function holdTarget(target: HTMLElement) {
  releaseHold?.();
  if (!page.value || typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(() =>
    target.scrollIntoView({ block: "start" }),
  );
  observer.observe(page.value);
  const timer = setTimeout(() => releaseHold?.(), HOLD_MS);
  const release = () => {
    observer.disconnect();
    clearTimeout(timer);
    for (const ev of STOP_EVENTS) window.removeEventListener(ev, release);
    if (releaseHold === release) releaseHold = null;
  };
  for (const ev of STOP_EVENTS)
    window.addEventListener(ev, release, { passive: true });
  releaseHold = release;
}

onBeforeUnmount(() => releaseHold?.());
onMounted(scrollToHash);
watch(() => route.hash, scrollToHash);

/** Sprungleiste: Hash setzen (verlinkbar) und springen, auch beim gleichen Ziel. */
async function jump(id: string) {
  if (route.hash === `#${id}`) await scrollToHash();
  else await router.replace({ hash: `#${id}` });
}
</script>

<template>
  <div id="administration">
    <div class="view-header">
      <button
        type="button"
        class="btn-icon"
        title="Zurück zum Profil"
        aria-label="Zurück zum Profil"
        @click="goBack"
      >
        <i class="bi bi-arrow-left" aria-hidden="true"></i>
      </button>
      <h1 class="view-header-title">Verwaltung</h1>
    </div>

    <div v-if="isAdmin" ref="page" class="admin-page">
      <nav class="admin-toc" aria-label="Abschnitte">
        <a
          v-for="s in ADMIN_SECTIONS"
          :key="s.id"
          :href="`#${s.id}`"
          class="admin-toc-link"
          @click.prevent="jump(s.id)"
          >{{ s.title }}</a
        >
      </nav>

      <section
        v-for="s in ADMIN_SECTIONS"
        :id="s.id"
        :key="s.id"
        class="admin-section"
        :aria-labelledby="`${s.id}-title`"
      >
        <h2 :id="`${s.id}-title`" class="admin-section-title">
          <i class="bi" :class="s.icon" aria-hidden="true"></i>
          {{ s.title }}
        </h2>
        <component :is="COMPONENTS[s.id]" />
      </section>
    </div>
  </div>
</template>

<style>
/* Gemeinsame Bausteine der Abschnitte (components/admin/*), nur auf dieser Seite */
#administration .admin-page {
  max-width: 720px;
  margin: 0 auto;
  padding: var(--space-3) var(--space-4) var(--space-5);
}

#administration .view-header-title {
  margin-bottom: 0;
}

#administration .admin-toc {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}

#administration .admin-toc-link {
  display: inline-flex;
  align-items: center;
  min-height: var(--action-btn-size);
  padding: 0 var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-pill);
  background: var(--color-surface-raised);
  color: var(--color-text);
  font-size: var(--font-size-sm);
  text-decoration: none;
}

#administration .admin-section {
  margin-bottom: var(--space-6);
  scroll-margin-top: calc(var(--view-header-height) + var(--space-2));
}

#administration .admin-section-title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-semibold);
  color: var(--color-text);
  margin-bottom: var(--space-3);
}

#administration .admin-card {
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  color: var(--color-text);
}

#administration .admin-list {
  list-style: none;
  padding: 0;
  margin-top: 0;
}

#administration .admin-list.admin-card > li + li {
  border-top: 1px solid var(--color-divider);
}

#administration .admin-pending {
  border-color: var(--color-warning);
  background: var(--color-warning-bg);
}

#administration .admin-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: var(--action-btn-size);
  padding: var(--space-3);
  margin: 0;
}

/* Mobil: Knopf unter den Text, ab 576 px daneben */
#administration .admin-row-stack {
  flex-wrap: wrap;
}

#administration .admin-row-stack .admin-btn {
  width: 100%;
}

@media (min-width: 576px) {
  #administration .admin-row-stack {
    flex-wrap: nowrap;
  }

  #administration .admin-row-stack .admin-btn {
    width: auto;
  }
}

#administration .admin-row-main {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

#administration .admin-row-title {
  font-weight: var(--font-weight-medium);
  color: var(--color-text);
  overflow-wrap: anywhere;
}

#administration .admin-row-sub {
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}

#administration .admin-pending .admin-row-sub {
  color: var(--color-warning-text);
}

#administration .admin-hint {
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

#administration .admin-error {
  padding: var(--space-2) var(--space-3);
  border-left: 3px solid var(--color-danger);
  border-radius: var(--radius-sm);
  background: var(--color-surface-raised);
  color: var(--color-text);
}

#administration .admin-result {
  margin-top: var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-text);
}

#administration .admin-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
}

#administration .admin-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-2);
}

#administration .admin-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-height: var(--action-btn-size);
  padding: 0 var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: var(--font-size-base);
  cursor: pointer;
}

#administration .admin-btn:hover:not(:disabled) {
  background: var(--color-divider);
}

#administration .admin-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

#administration .admin-btn-primary {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-on-primary);
}

#administration .admin-btn-primary:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

/* Dunkel ist das Primärgrün hell: dunkle Schrift statt Weiß (Kontrast) */
html[data-bs-theme="dark"] #administration .admin-btn-primary {
  color: var(--color-surface);
}

#administration .admin-btn-danger {
  color: var(--color-danger);
}

html[data-bs-theme="dark"] #administration .admin-btn-danger {
  color: #ff8a7a;
}

#administration .admin-select {
  width: auto;
  min-width: 9.5rem;
  min-height: var(--action-btn-size);
  flex-shrink: 0;
  background-color: var(--color-surface);
  color: var(--color-text);
  border-color: var(--color-border);
}

#administration .admin-select-primary {
  border-color: var(--color-primary);
}
</style>
