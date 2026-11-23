<script setup lang="ts">
import AppMenu from "@/components/common/AppMenu.vue";
import { sectionLabel } from "@/js/recipeSections";

/**
 * ⋯-Menü einer Zutat- oder Schrittzeile (Konzept Editor 4.2, D6):
 * Notiz, Verarbeitung (nur Zutaten), Nach oben/unten, In Abschnitt … (nur bei
 * mehreren Abschnitten), Löschen. Die Zeile führt die Aktionen aus.
 */
const props = defineProps<{
  /** Zugänglicher Name, z. B. „Aktionen für Mehl“ */
  label: string;
  hasNotes: boolean;
  /** Verarbeitung anbieten (nur Zutaten) */
  withProcessing?: boolean;
  hasProcessing?: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** Andere Abschnitte als Ziel; leer = Eintrag fehlt */
  targetSections: string[];
}>();

const emit = defineEmits<{
  "toggle-notes": [];
  "toggle-processing": [];
  move: [direction: "up" | "down"];
  "move-to": [section: string];
  delete: [];
}>();

function move(direction: "up" | "down") {
  if (direction === "up" ? props.canMoveUp : props.canMoveDown) {
    emit("move", direction);
  }
}
</script>

<template>
  <AppMenu
    :label="label"
    icon="bi-three-dots"
    toggle-class="row-menu-toggle"
    class="row-menu"
  >
    <button type="button" role="menuitem" @click="emit('toggle-notes')">
      <i class="bi bi-chat-square-text" aria-hidden="true"></i>
      {{ hasNotes ? "Notiz entfernen" : "Notiz hinzufügen" }}
    </button>
    <button
      v-if="withProcessing"
      type="button"
      role="menuitem"
      @click="emit('toggle-processing')"
    >
      <i class="bi bi-scissors" aria-hidden="true"></i>
      {{ hasProcessing ? "Verarbeitung entfernen" : "Verarbeitung hinzufügen" }}
    </button>
    <button
      type="button"
      role="menuitem"
      :aria-disabled="!canMoveUp"
      @click="move('up')"
    >
      <i class="bi bi-arrow-up" aria-hidden="true"></i> Nach oben
    </button>
    <button
      type="button"
      role="menuitem"
      :aria-disabled="!canMoveDown"
      @click="move('down')"
    >
      <i class="bi bi-arrow-down" aria-hidden="true"></i> Nach unten
    </button>
    <button
      v-for="target in targetSections"
      :key="target"
      type="button"
      role="menuitem"
      @click="emit('move-to', target)"
    >
      <i class="bi bi-box-arrow-in-right" aria-hidden="true"></i>
      In Abschnitt „{{ sectionLabel(target) }}“
    </button>
    <hr role="separator" />
    <button
      type="button"
      role="menuitem"
      class="text-danger"
      @click="emit('delete')"
    >
      <i class="bi bi-trash" aria-hidden="true"></i> Löschen
    </button>
  </AppMenu>
</template>

<style scoped>
.row-menu {
  flex-shrink: 0;
}

.row-menu :deep(.row-menu-toggle) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--action-btn-size);
  height: var(--action-btn-size);
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-muted);
  font-size: 1.25rem;
  cursor: pointer;
}

.row-menu :deep(.row-menu-toggle:hover),
.row-menu :deep(.row-menu-toggle[aria-expanded="true"]) {
  background: var(--color-divider);
  color: var(--color-text);
}

.row-menu :deep(.app-menu-list) {
  min-width: 260px;
}

/* Nicht verfügbar (erste/letzte Zeile): ausgegraut wie im ⋮ der Kopfleiste */
.row-menu :deep([role="menuitem"][aria-disabled="true"]) {
  opacity: 0.45;
  align-items: center;
  font-size: var(--font-size-base);
}
</style>
