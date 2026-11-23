<script setup lang="ts">
import { nextTick, ref, useId } from "vue";
import { useEventListener } from "@vueuse/core";

/**
 * Aufklappmenü mit Menü-Semantik: Knopf mit `aria-haspopup`/`aria-expanded`,
 * Liste mit `role="menu"`. Einträge im Slot als Knöpfe mit
 * `role="menuitem"` bzw. `role="menuitemcheckbox"` (bleibt offen),
 * Trenner als `<hr role="separator">`. Pfeiltasten, Pos1/Ende, Escape und
 * Tab; Fokus geht beim Schließen an den Knopf zurück. Ein Eintrag schließt
 * das Menü selbst, der Aufrufer muss das nicht tun.
 */
withDefaults(
  defineProps<{
    /** Zugänglicher Name des Knopfs und des Menüs */
    label: string;
    icon?: string;
    toggleClass?: string;
  }>(),
  { icon: "bi-three-dots-vertical", toggleClass: "btn-icon" },
);

defineSlots<{ default?: () => unknown }>();

const open = ref(false);
const menuId = useId();
const toggle = ref<HTMLButtonElement | null>(null);
const menu = ref<HTMLElement | null>(null);

const ITEM = "[role^='menuitem']:not([aria-disabled='true'])";

function items(): HTMLElement[] {
  return menu.value
    ? Array.from(menu.value.querySelectorAll<HTMLElement>(ITEM))
    : [];
}

function focusItem(index: number) {
  const list = items();
  if (!list.length) return;
  list[(index + list.length) % list.length]!.focus();
}

async function show(focus: "first" | "last" = "first") {
  open.value = true;
  await nextTick();
  focusItem(focus === "first" ? 0 : -1);
}

function hide(returnFocus = true) {
  if (!open.value) return;
  open.value = false;
  if (returnFocus) toggle.value?.focus();
}

function onToggleClick() {
  if (open.value) hide();
  else void show();
}

function onToggleKeydown(ev: KeyboardEvent) {
  if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
    ev.preventDefault();
    void show(ev.key === "ArrowDown" ? "first" : "last");
  }
}

function onMenuKeydown(ev: KeyboardEvent) {
  const list = items();
  const current = list.indexOf(document.activeElement as HTMLElement);
  switch (ev.key) {
    case "ArrowDown":
      ev.preventDefault();
      focusItem(current + 1);
      break;
    case "ArrowUp":
      ev.preventDefault();
      focusItem(current < 0 ? -1 : current - 1);
      break;
    case "Home":
      ev.preventDefault();
      focusItem(0);
      break;
    case "End":
      ev.preventDefault();
      focusItem(-1);
      break;
    case "Tab":
      hide(false);
      break;
  }
}

// Ein Eintrag (außer Umschalter) schließt das Menü nach seiner Aktion
function onMenuClick(ev: MouseEvent) {
  const item = (ev.target as Element | null)?.closest(ITEM);
  if (item && item.getAttribute("role") === "menuitem") hide();
}

useEventListener(document, "keydown", (ev: KeyboardEvent) => {
  if (open.value && ev.key === "Escape") {
    ev.preventDefault();
    hide();
  }
});

defineExpose({ open, hide });
</script>

<template>
  <div class="app-menu">
    <button
      ref="toggle"
      type="button"
      :class="toggleClass"
      :title="label"
      :aria-label="label"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? menuId : undefined"
      @click="onToggleClick"
      @keydown="onToggleKeydown"
    >
      <i class="bi" :class="icon" aria-hidden="true"></i>
    </button>
    <!-- Fläche fängt den Tipp neben das Menü ab (schließt, löst nichts aus) -->
    <div
      v-if="open"
      class="app-menu-backdrop"
      aria-hidden="true"
      data-testid="menu-backdrop"
      @click="hide(false)"
    ></div>
    <transition name="app-menu">
      <div
        v-if="open"
        :id="menuId"
        ref="menu"
        class="app-menu-list"
        role="menu"
        :aria-label="label"
        @keydown="onMenuKeydown"
        @click="onMenuClick"
      >
        <slot />
      </div>
    </transition>
  </div>
</template>

<style scoped>
.app-menu {
  position: relative;
}

.app-menu-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1;
}

.app-menu-list {
  position: absolute;
  top: 100%;
  right: 0;
  z-index: 2;
  min-width: 200px;
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
  padding: var(--space-1) 0;
}

.app-menu-list :slotted([role^="menuitem"]) {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-height: var(--action-btn-size);
  padding: var(--space-2) var(--space-3);
  border: none;
  background: none;
  font-size: var(--font-size-base);
  color: var(--color-text);
  cursor: pointer;
  text-align: left;
}

.app-menu-list :slotted([role^="menuitem"]:hover),
.app-menu-list :slotted([role^="menuitem"]:focus-visible) {
  background: var(--color-divider);
  outline: none;
}

.app-menu-list :slotted([role="menuitem"][aria-disabled="true"]) {
  align-items: flex-start;
  max-width: 260px;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
  cursor: default;
}

.app-menu-list :slotted([role="menuitem"].text-danger) {
  color: var(--color-danger);
}

.app-menu-list :slotted(hr) {
  margin: var(--space-1) 0;
}

.app-menu-enter-active,
.app-menu-leave-active {
  transition:
    opacity var(--transition-fast),
    transform var(--transition-fast);
}

.app-menu-enter-from,
.app-menu-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
