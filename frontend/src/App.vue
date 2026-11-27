<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, toRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useOnline, useColorMode, useDocumentVisibility } from "@vueuse/core";
import { useRecipeStore } from "@/store/recipeStore";
import { restoreSession } from "@/router";
import { onUserLoaded } from "@/auth/oidc";
import { onOnline, onResume, sessionHint } from "@/auth/session";
import BottomNav from "@/components/layout/BottomNav.vue";
import TransferNotice from "@/components/layout/TransferNotice.vue";
import ImportNotice from "@/components/layout/ImportNotice.vue";
import AppConfirmHost from "@/components/common/AppConfirmHost.vue";
import { useToastClearance } from "@/composables/useToastClearance";
import { usePersistentStorage } from "@/composables/usePersistentStorage";

const route = useRoute();
const router = useRouter();
const store = useRecipeStore();
// Speicher dauerhaft anfragen, erst angemeldet und nie auf öffentlichen Routen (12.8)
usePersistentStorage(toRef(store, "userSub"), route);
const isOnline = useOnline();
const visibility = useDocumentVisibility();

// Banner: offline und/oder Daten aus dem Offline-Cache (auch bei Netz, wenn
// die API ausgefallen ist). Verschwindet nach erfolgreichem Nachladen.
// Bei Netz erscheint „Offline-Daten“ erst nach kurzer Verzögerung: Beim Start
// stehen Cache-Daten vorläufig da, bis die API antwortet (meist < 1 s).
const CACHE_HINT_DELAY_MS = 1500;
const usesCachedData = ref(false);
let cacheHintTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => store.dataSource === "cache",
  (cached) => {
    clearTimeout(cacheHintTimer);
    if (!cached) {
      usesCachedData.value = false;
      return;
    }
    cacheHintTimer = setTimeout(
      () => (usesCachedData.value = true),
      isOnline.value ? CACHE_HINT_DELAY_MS : 0,
    );
  },
  { immediate: true },
);
onUnmounted(() => clearTimeout(cacheHintTimer));
const showOfflineBanner = computed(
  () => !isOnline.value || usesCachedData.value,
);
// Hinweis aus auth/session.ts statt leerem Bildschirm (ohne Daten bzw. Rolle).
const HINT_TEXT = {
  "no-data": "Keine Verbindung, noch keine Daten",
  "role-unavailable": "Ohne Verbindung nicht verfügbar",
} as const;
const hintText = computed(() =>
  sessionHint.value ? HINT_TEXT[sessionHint.value] : null,
);

// Nachladen, sobald die API wieder erreichbar sein kann: neuer Token
// (Login-Callback, Erneuerung), wieder online, App wieder im Vordergrund.
// reloadIfStale() lädt nur, wenn die Daten nicht von der API stammen.
// Wieder online bzw. im Vordergrund entscheidet auth/session.ts über Login
// bzw. Erneuerung (onOnline, onResume); bei abgelehnter Sitzung folgt der
// Login, dann nicht nachladen.
const stopUserLoaded = onUserLoaded(() => void store.reloadIfStale());
onUnmounted(stopUserLoaded);
watch(isOnline, async (online) => {
  if (!online) return;
  if ((await onOnline()) === "rejected") return;
  void store.reloadIfStale();
});
watch(visibility, async (state) => {
  if (state !== "visible") return;
  if ((await onResume()) === "rejected") return;
  void store.reloadIfStale();
});

// Color mode: "light" | "dark" | "auto" (system)
// Persists to localStorage key "vueuse-color-scheme"
// Emits actual resolved mode to <html data-bs-theme="...">
useColorMode({
  attribute: "data-bs-theme",
  modes: { light: "light", dark: "dark", auto: "" },
  storageKey: "my-cookbook-color-mode",
});

const showBottomNav = computed(() => route.meta?.mode === "browsing");
// Toasts liegen über der Bottom Nav (W.68)
useToastClearance("nav", showBottomNav);

// Zwischengespeicherte Ansichten (Komponentenname), nur die Startseite (W.79)
const KEEP_ALIVE = ["HomeView"];

onMounted(() => {
  // Wartet intern auf den Auth-Zustand (inkl. Token-Erneuerung). Auf
  // /callback ist noch keine Sitzung da; geladen wird dann über userLoaded.
  void store.loadAll();

  // Session Restore: redirect to last recipe if cold-starting on home
  // Use window.location.pathname (not route.path) because the router
  // may not have resolved the initial route yet at mount time.
  if (window.location.pathname === "/") {
    const savedPath = restoreSession();
    if (savedPath) {
      router.replace(savedPath);
    }
  }
});
</script>

<template>
  <BApp>
    <div
      v-if="showOfflineBanner || hintText"
      class="offline-banner"
      role="status"
    >
      <span v-if="!isOnline">
        <i class="bi bi-wifi-off me-1"></i>
        Offline
      </span>
      <span v-if="!isOnline && usesCachedData"> · </span>
      <span v-if="usesCachedData">
        <i class="bi bi-cloud-slash me-1"></i>
        Offline-Daten
      </span>
      <span v-if="hintText && (!isOnline || usesCachedData)"> · </span>
      <span v-if="hintText" class="session-hint">
        <i class="bi bi-exclamation-circle me-1"></i>
        {{ hintText }}
      </span>
    </div>
    <main class="app-shell" :class="{ 'has-bottom-nav': showBottomNav }">
      <!-- Seitenwechsel ohne Überblendung (W.91, PO): Route, sichtbare Seite,
           Bottom Nav und Scrollposition wechseln im selben Bild. -->
      <router-view v-slot="{ Component }">
        <!-- Nur die Startseite bleibt erhalten (W.79): Karten und Bilder
             beim Zurück ohne Neuaufbau -->
        <keep-alive :include="KEEP_ALIVE">
          <component :is="Component" />
        </keep-alive>
      </router-view>
    </main>
    <BottomNav v-if="showBottomNav" />
    <TransferNotice />
    <ImportNotice />
    <AppConfirmHost />
  </BApp>
</template>

<style>
/* ============================================
   DESIGN SYSTEM – my-cookbook
   ============================================
   Warm & natürlich, Light + Dark Mode
   ============================================ */

/* --- Color Palette ----------------------- */
/* Kontraste (X-01, U.10): Text ≥ 4,5:1, Bedienelemente ≥ 3:1 in hell und
   dunkel; Werte in docs/DEVELOPMENT-GUIDELINES.md („Farben und Kontraste“).
   Bootstrap-Abbildung: assets/bootstrap-theme.css (dort auch die *-rgb). */
:root {
  /* Brand */
  --color-primary: #5a6c32; /* Olivgrün — Haupt-Akzent, Text und Fläche */
  --color-primary-hover: #4b5a29;
  --color-primary-subtle: #e8eddb;
  /* Fokusring deckend genug für 3:1 gegen die Fläche (WCAG 1.4.11) */
  --color-focus-ring: rgba(90, 108, 50, 0.8);

  /* Surfaces */
  --color-surface: #f5f1eb; /* App-Content – einen Tick wärmer/dunkler */
  --color-surface-dim: #e8e4dc; /* Body außerhalb – deutlich abgesetzt */
  --color-surface-raised: #fefcf8; /* Warmes Weiß statt reines Weiß */
  --color-surface-overlay: rgba(0, 0, 0, 0.5);

  /* Chrome (Header, Bottom Nav) */
  --color-chrome: #3b3531; /* Warmes Dunkelbraun */
  --color-chrome-text: #f5f0eb;
  --color-chrome-muted: rgba(245, 240, 235, 0.7);
  --color-chrome-hover: rgba(245, 240, 235, 0.12);
  --color-chrome-border: rgba(245, 240, 235, 0.1);

  /* Text */
  --color-text: #2c2520; /* Warmes Schwarz */
  --color-text-muted: #675e57;
  --color-text-on-primary: #ffffff;
  --color-text-on-danger: #ffffff;
  --color-text-on-image: #ffffff; /* Schrift auf --color-image-label */

  /* Borders & Dividers */
  --color-border: #e0dbd5;
  /* Ränder von Eingabefeldern: ≥ 3:1 gegen alle Flächen (WCAG 1.4.11) */
  --color-border-strong: #857b73;
  --color-divider: #ede9e3;

  /* Neutrale Knöpfe (btn-secondary, btn-light) */
  --color-neutral-bg: #e8e4dc;
  --color-neutral-hover: #ddd8cf;

  /* Tags, Platzhalter, Überlagerungen auf Bildern */
  --color-tag-bg: var(--color-primary-subtle);
  --color-tag-text: var(--color-primary);
  --color-placeholder-bg: var(--color-surface-dim);
  --color-placeholder-icon: var(--color-text-muted);
  --color-image-scrim: rgba(230, 230, 230, 0.6); /* Titel über dem Bild */
  --color-image-label: rgba(0, 0, 0, 0.65); /* Seitenzahl auf Vorschau */
  --color-image-hover: rgba(255, 255, 255, 0.2); /* Knöpfe auf dem Bild */
  --color-highlight: rgba(255, 204, 0, 0.5); /* Suchtreffer */
  --color-sortable-ghost: var(--color-primary-subtle);

  /* Semantic */
  --color-danger: #c0392b;
  --color-danger-hover: #a93226;
  --color-warning: #e67e22;
  --color-warning-bg: #fdf3e6;
  --color-warning-text: #664d03;
  --color-success: #3d6b2a; /* auch als Text, z. B. „verfügbar“ */
  --color-success-bg: #e6efdc;

  /* Favoriten-Stern: auf Flächen bzw. auf Chrome und Bildern */
  --color-favorite: #a86b12;
  --color-favorite-bright: #ffc107;

  /* --- Typography Scale ------------------ */
  --font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-size-xs: 0.75rem; /* 12px – Badges, Timestamp */
  --font-size-sm: 0.8125rem; /* 13px – Chips, Labels */
  --font-size-base: 0.9375rem; /* 15px – Body (Küchen-lesbar) */
  --font-size-md: 1rem; /* 16px – Buttons, Inputs */
  --font-size-lg: 1.125rem; /* 18px – Card Titles */
  --font-size-xl: 1.5rem; /* 24px – Page Headings */
  --font-weight-normal: 400;
  --font-weight-medium: 500;
  --font-weight-semibold: 600;
  --font-weight-bold: 700;
  --line-height-tight: 1.2;
  --line-height-base: 1.5;

  /* --- Spacing Scale --------------------- */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;
  --space-7: 48px;

  /* --- Radii ----------------------------- */
  --radius-circle: 50%;
  --radius-pill: 999px;
  --radius-lg: 16px;
  --radius-md: 10px;
  --radius-sm: 6px;

  /* --- Shadows --------------------------- */
  --shadow-xs: 0 1px 2px rgba(60, 50, 40, 0.06);
  --shadow-sm: 0 1px 4px rgba(60, 50, 40, 0.1);
  --shadow-md: 0 4px 12px rgba(60, 50, 40, 0.12);
  --shadow-lg: 0 8px 24px rgba(60, 50, 40, 0.16);
  --shadow-fab: 0 4px 12px rgba(60, 50, 40, 0.25);
  --shadow-fab-hover: 0 6px 16px rgba(60, 50, 40, 0.3);

  /* --- Transitions ----------------------- */
  --transition-fast: 0.15s ease;
  --transition-normal: 0.25s ease;
  --transition-all-fast: all 0.15s ease;
  --transition-all-normal: all 0.25s ease;
  --transition-transform: transform 0.15s ease;

  /* --- Z-Index Layers -------------------- */
  --z-fab: 1000;
  --z-bottom-nav: 1040;
  --z-mobile-bar: 100;
  --z-overlay: 1050;
  --z-actions: 10;

  /* --- Dimensions ------------------------ */
  --app-max-width: 1200px;
  --bottom-nav-height: 56px;
  /* Bottom Nav samt Safe-Area (iPhone: Home-Indikator), W.71 */
  --bottom-nav-total: calc(
    var(--bottom-nav-height) + env(safe-area-inset-bottom, 0px)
  );
  /* Feste Zutatenleiste der Rezeptansicht unter 768 px, ohne Safe-Area */
  --mobile-bar-height: 56px;
  --fab-size: 56px;
  --fab-size-small: 44px;
  --action-btn-size: 44px; /* min touch target */
  --action-btn-size-small: 40px;
  --view-header-height: 48px;
  /* Zusätzlicher Abstand oben auf Seiten ohne Kopfleiste (W.100) */
  --page-top-gap: var(--space-4);
}

/* --- Dark Mode Colors -------------------- */
html[data-bs-theme="dark"] {
  --color-primary: #8fa85c;
  --color-primary-hover: #a3bc70;
  --color-primary-subtle: #2e3425;
  --color-focus-ring: rgba(143, 168, 92, 0.8);

  --color-surface: #1e1b18;
  --color-surface-dim: #2a2622; /* Body außerhalb – heller als Content */
  --color-surface-raised: #2a2622;
  --color-surface-overlay: rgba(0, 0, 0, 0.65);

  --color-chrome: #161311;
  --color-chrome-text: #e8e2db;
  --color-chrome-muted: rgba(232, 226, 219, 0.7);
  --color-chrome-hover: rgba(232, 226, 219, 0.1);
  --color-chrome-border: rgba(232, 226, 219, 0.08);

  --color-text: #ece6df;
  --color-text-muted: #a69c95;
  /* Primär und Gefahr sind dunkel hell: dunkle Schrift (Weiß: 2,65:1) */
  --color-text-on-primary: #1e1b18;
  --color-text-on-danger: #1e1b18;

  --color-border: #3d3733;
  --color-border-strong: #857c74;
  --color-divider: #322d29;

  --color-neutral-bg: #3d3733;
  --color-neutral-hover: #4a433e;

  --color-placeholder-bg: var(--color-surface-raised);
  --color-image-scrim: rgba(30, 28, 26, 0.75);

  --color-danger: #e8776b;
  --color-danger-hover: #ee8f85;
  --color-warning-bg: #3a2e1a;
  --color-warning-text: #f0c674;
  --color-success: #a3cf8a;
  --color-success-bg: #26311f;
  --color-favorite: #f0c674;

  --shadow-xs: 0 1px 2px rgba(0, 0, 0, 0.2);
  --shadow-sm: 0 1px 4px rgba(0, 0, 0, 0.25);
  --shadow-md: 0 4px 12px rgba(0, 0, 0, 0.35);
  --shadow-lg: 0 8px 24px rgba(0, 0, 0, 0.45);
  --shadow-fab: 0 4px 12px rgba(0, 0, 0, 0.45);
  --shadow-fab-hover: 0 6px 16px rgba(0, 0, 0, 0.55);
}

/* Bootstrap-Variablen und -Komponenten: assets/bootstrap-theme.css */

/* --- Base Styles ------------------------- */
html {
  background: var(--color-surface);
  /* Pinch-Zoom erlaubt (X-05), Doppeltipp-Zoom beim Antippen unterdrückt */
  touch-action: manipulation;
}

/* Touch: Eingaben mit mindestens 16 px, sonst zoomt iOS-Safari beim Fokus (X-07) */
@media (pointer: coarse) {
  :is(input, select, textarea):not(
    [type="checkbox"],
    [type="radio"],
    [type="range"]
  ) {
    font-size: var(--font-size-md);
  }
}

body {
  --bs-body-bg: var(--color-surface);
  font-family: var(--font-family);
  color: var(--color-text);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  /* iOS safe area: push content below status bar / notch */
  padding-top: env(safe-area-inset-top, 0);
}

/* Desktop: abgesetzter Hintergrund an den Seiten */
@media (min-width: 1248px) {
  body {
    --bs-body-bg: var(--color-surface-dim);
  }
}

/* --- Global Utility Classes -------------- */
.app-shell {
  display: flow-root;
  max-width: var(--app-max-width);
  margin: 0 auto;
  background: var(--color-surface);
  min-height: 100vh;
}

@media (min-width: 1248px) {
  .app-shell {
    box-shadow: 0 0 24px rgba(0, 0, 0, 0.08);
  }
}

.has-bottom-nav {
  padding-bottom: calc(var(--bottom-nav-total) + var(--space-4));
}

/* Abstand unter der Safe Area auf Seiten mit Bottom Nav ohne Kopfleiste
   (Startseite, Favoriten, Suche, Profil; W.100): Am iPhone wirkt der Inhalt
   direkt unter der Statusleiste abgeschattet. Seiten mit `.view-header`
   (Verwaltung; Rezept und Editor haben keine Bottom Nav) bleiben bündig,
   die Kopfleiste haftet oben. */
.app-shell.has-bottom-nav:not(:has(.view-header)) {
  padding-top: var(--page-top-gap);
}

/*
 * Toast-Lage (W.68, W.80). Den Container rendert bootstrap-vue-next
 * (`position-fixed p-3`, Lage `bottom-0 end-0` bzw. unter 768 px
 * `bottom-0 start-50 translate-middle-x`, alle `!important`; Lage aus
 * `useToast`). Ränder statt Gegen-`!important`:
 * - unten: über Bottom Nav bzw. Zutatenleiste (`useToastClearance`), immer
 *   mit Safe-Area, auch ohne beides (Editor);
 * - rechts unten (ab 768 px): rechte Safe-Area;
 * - mittig: Toast höchstens Bildschirm abzüglich `--space-3` und Safe-Area
 *   je Seite (der Container ist breiter, `p-3` und 350 px Toast).
 * Das FAB weicht dem Stapel aus (`toastStack.ts`, `HomeView`).
 */
body.toasts-clear-nav {
  --toast-clearance: var(--bottom-nav-height);
}

body.toasts-clear-bar {
  --toast-clearance: var(--mobile-bar-height);
}

.toast-container {
  margin-bottom: calc(
    var(--toast-clearance, 0px) + env(safe-area-inset-bottom, 0px)
  );
}

.toast-container.end-0 {
  margin-right: env(safe-area-inset-right, 0px);
}

.toast-container.start-50 .toast {
  max-width: calc(
    100vw - 2 * var(--space-3) - env(safe-area-inset-left, 0px) -
      env(safe-area-inset-right, 0px)
  );
  margin-inline: auto;
}

.section-label {
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-muted);
  margin-bottom: var(--space-2);
}

.offline-banner {
  background: var(--color-warning-bg);
  color: var(--color-warning-text);
  text-align: center;
  padding: var(--space-1) var(--space-4);
  font-size: var(--font-size-xs);
  font-weight: var(--font-weight-medium);
}

/* --- View Header (Koch + Edit Modus) ----- */
.view-header {
  display: flex;
  align-items: center;
  height: var(--view-header-height);
  padding: 0 var(--space-3);
  background: var(--color-chrome);
  color: var(--color-chrome-text);
  position: sticky;
  top: 0;
  z-index: 1030;
}

/* W.104 (Versuch): beim Verlassen per Verlauf sofort aus (js/leaveHeader.ts);
   Stufe 2 zusätzlich ohne Haften (eigene Compositing-Ebene) */
.view-header.view-header-leaving {
  visibility: hidden;
}

.view-header.view-header-released {
  position: static;
}

.view-header-title {
  flex: 1;
  font-size: var(--font-size-md);
  font-weight: var(--font-weight-medium);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin: 0 var(--space-2);
}

.view-header .btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--action-btn-size);
  height: var(--action-btn-size);
  border: none;
  background: transparent;
  color: var(--color-chrome-text);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--transition-fast);
}

.view-header .btn-icon:hover {
  background: var(--color-chrome-hover);
}

.view-header .btn-icon:disabled {
  opacity: 0.4;
  cursor: default;
}

.view-header-actions {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}

/* Toast mit Knopf (useToast, Option `action`), z. B. „Rückgängig“ */
.toast-with-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.toast-action {
  flex-shrink: 0;
  min-height: var(--action-btn-size);
}
</style>
