<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import { useEventListener } from "@vueuse/core";
import CloseButton from "@/components/common/CloseButton.vue";
import {
  isTopOverlay,
  lockScroll,
  pushOverlay,
  removeOverlay,
  swipeDismisses,
  trapTab,
  unlockScroll,
} from "@/js/overlay";

/**
 * Sheet von unten (schmal, < 768 px) bzw. zentrierter Dialog (ab Tablet).
 * Fokusfalle, Escape, Backdrop, Wischen nach unten am Griff, Scroll-Sperre,
 * Rückgabe des Fokus. Der Inhalt ist nur bei offenem Sheet gemountet
 * (Zustand im Slot beginnt bei jedem Öffnen neu).
 */
const props = withDefaults(
  defineProps<{
    title: string;
    /** Bootstrap-Icon vor dem Titel, z. B. `bi-share` */
    icon?: string;
    /** Ohne ✕ im Kopf (z. B. Action-Sheet mit eigenem Abbrechen) */
    noClose?: boolean;
    /** CSS-Selektor im Sheet, der beim Öffnen den Fokus bekommt; sonst das Sheet selbst */
    initialFocus?: string;
    /** ID eines Elements im Slot, das den Dialog beschreibt */
    describedby?: string;
  }>(),
  {
    icon: undefined,
    noClose: false,
    initialFocus: undefined,
    describedby: undefined,
  },
);

const open = defineModel<boolean>("open", { required: true });

defineSlots<{
  default?: () => unknown;
  footer?: () => unknown;
}>();

const titleId = useId();
const panel = ref<HTMLElement | null>(null);
const overlayId = Symbol("AppSheet");
const zIndex = ref(0);
let opener: HTMLElement | null = null;
let active = false;

function activate() {
  if (active) return;
  active = true;
  opener =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  zIndex.value = pushOverlay(overlayId);
  lockScroll();
  void nextTick(() => {
    const el = panel.value;
    if (!el) return;
    const target = props.initialFocus
      ? el.querySelector<HTMLElement>(props.initialFocus)
      : null;
    (target ?? el).focus();
  });
}

function deactivate() {
  if (!active) return;
  active = false;
  removeOverlay(overlayId);
  unlockScroll();
  drag.value = 0;
  // Fokus zurück an den Auslöser, sofern es ihn noch gibt
  if (opener?.isConnected) opener.focus();
  opener = null;
}

watch(open, (value) => (value ? activate() : deactivate()), {
  immediate: true,
});
onBeforeUnmount(deactivate);

function close() {
  open.value = false;
}

useEventListener(document, "keydown", (ev: KeyboardEvent) => {
  if (!open.value || !panel.value || !isTopOverlay(overlayId)) return;
  if (ev.key === "Escape") {
    ev.preventDefault();
    ev.stopPropagation();
    close();
    return;
  }
  if (trapTab(panel.value, ev)) ev.preventDefault();
});

// --- Wischen nach unten (nur als Sheet, nicht als Dialog) ---------------
const drag = ref(0);
let start: { y: number; t: number; id: number } | null = null;

function isSheetLayout() {
  return window.matchMedia?.("(max-width: 767.98px)").matches ?? false;
}

function onPointerDown(ev: PointerEvent) {
  // Knöpfe im Kopf (✕) normal antippen lassen
  if ((ev.target as Element | null)?.closest("button")) return;
  if (!isSheetLayout()) return;
  start = { y: ev.clientY, t: ev.timeStamp, id: ev.pointerId };
  (ev.currentTarget as HTMLElement).setPointerCapture?.(ev.pointerId);
}

function onPointerMove(ev: PointerEvent) {
  if (!start || ev.pointerId !== start.id) return;
  drag.value = Math.max(0, ev.clientY - start.y);
}

function onPointerUp(ev: PointerEvent) {
  if (!start || ev.pointerId !== start.id) return;
  const dy = ev.clientY - start.y;
  const ms = ev.timeStamp - start.t;
  start = null;
  if (swipeDismisses(dy, ms)) close();
  else drag.value = 0;
}

function onPointerCancel() {
  start = null;
  drag.value = 0;
}

const panelStyle = computed(() =>
  drag.value > 0
    ? { transform: `translateY(${drag.value}px)`, transition: "none" }
    : undefined,
);
</script>

<template>
  <Teleport to="body">
    <Transition name="app-sheet">
      <div
        v-if="open"
        class="app-sheet-root"
        :style="zIndex ? { zIndex: 1050 + zIndex * 2 } : undefined"
      >
        <div
          class="app-sheet-backdrop"
          aria-hidden="true"
          data-testid="sheet-backdrop"
          @click="close"
        ></div>
        <div
          ref="panel"
          class="app-sheet"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          :aria-describedby="describedby"
          tabindex="-1"
          :style="panelStyle"
        >
          <div
            class="app-sheet-grip"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerCancel"
          >
            <span class="app-sheet-handle" aria-hidden="true"></span>
            <div class="app-sheet-header">
              <h2 :id="titleId" class="app-sheet-title">
                <i
                  v-if="icon"
                  class="bi me-2"
                  :class="icon"
                  aria-hidden="true"
                ></i
                >{{ title }}
              </h2>
              <CloseButton
                v-if="!noClose"
                class="app-sheet-close"
                @close="close"
              />
            </div>
          </div>
          <div class="app-sheet-body">
            <slot />
          </div>
          <div v-if="$slots.footer" class="app-sheet-footer">
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* Schmal: Sheet von unten */
.app-sheet-root {
  position: fixed;
  inset: 0;
  z-index: var(--z-overlay);
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}

.app-sheet-backdrop {
  position: absolute;
  inset: 0;
  background: var(--color-surface-overlay);
}

.app-sheet {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-height: 85vh;
  max-height: 85dvh;
  background: var(--color-surface-raised);
  color: var(--color-text);
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  box-shadow: var(--shadow-lg);
  padding-bottom: env(safe-area-inset-bottom, 0);
  transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  outline: none;
}

.app-sheet-grip {
  flex-shrink: 0;
  padding: var(--space-2) var(--space-4) 0;
  /* Wischen nach unten selbst auswerten, nicht scrollen */
  touch-action: none;
}

.app-sheet-handle {
  display: block;
  width: 40px;
  height: 5px;
  margin: 0 auto var(--space-1);
  border-radius: var(--radius-pill);
  background: var(--color-border);
}

.app-sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: var(--action-btn-size);
}

.app-sheet-title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-semibold);
}

.app-sheet-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--action-btn-size);
  height: var(--action-btn-size);
  margin-right: calc(-1 * var(--space-2));
  flex-shrink: 0;
}

/* Inhalt: Spalte, die selbst scrollt; Kinder mit `flex: 1; min-height: 0`
   können eigene Scrollbereiche bilden (Zutatenliste, später Tag-Liste) */
.app-sheet-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--space-2) var(--space-4) var(--space-4);
}

.app-sheet-footer {
  flex-shrink: 0;
  padding: var(--space-3) var(--space-4);
  border-top: 1px solid var(--color-border);
}

/* Ab Tablet: zentrierter Dialog */
@media (min-width: 768px) {
  .app-sheet-root {
    justify-content: center;
    align-items: center;
    padding: var(--space-5);
  }

  .app-sheet {
    width: min(560px, 100%);
    max-height: 85vh;
    border-radius: var(--radius-lg);
    padding-bottom: 0;
  }

  .app-sheet-grip {
    padding-top: var(--space-3);
    touch-action: auto;
  }

  .app-sheet-handle {
    display: none;
  }
}

/* Ein- und Ausblenden */
.app-sheet-enter-active,
.app-sheet-leave-active {
  transition: opacity var(--transition-normal);
}

.app-sheet-enter-active .app-sheet,
.app-sheet-leave-active .app-sheet {
  transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.app-sheet-enter-from,
.app-sheet-leave-to {
  opacity: 0;
}

.app-sheet-enter-from .app-sheet,
.app-sheet-leave-to .app-sheet {
  transform: translateY(100%);
}

@media (min-width: 768px) {
  .app-sheet-enter-from .app-sheet,
  .app-sheet-leave-to .app-sheet {
    transform: scale(0.96);
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-sheet,
  .app-sheet-enter-active .app-sheet,
  .app-sheet-leave-active .app-sheet {
    transition: none;
  }
}
</style>
