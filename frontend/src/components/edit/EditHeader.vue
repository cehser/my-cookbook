<script setup lang="ts">
import { computed } from "vue";
import { useMediaQuery } from "@vueuse/core";
import AppMenu from "@/components/common/AppMenu.vue";
import { EDIT_STATUS_TEXT, type EditStatusKey } from "@/js/editStatus";

/**
 * Kopfleiste des Editors (Konzept 4.4, D9):
 * `Schließen · Status · ↶ ↷ ⋮ · Speichern`. Im ⋮ Vorschau und
 * „Änderungen verwerfen …“; auf schmalen Geräten (≤ 380 px, iPhone SE/mini)
 * wandert ↷ ins ⋮.
 */
const props = defineProps<{
  status: EditStatusKey;
  canUndo: boolean;
  canRedo: boolean;
  canSave: boolean;
  canRevert: boolean;
}>();

const emit = defineEmits<{
  close: [];
  undo: [];
  redo: [];
  save: [];
  preview: [];
  revert: [];
}>();

const narrow = useMediaQuery("(max-width: 380px)");
const statusText = computed(() => EDIT_STATUS_TEXT[props.status]);
</script>

<template>
  <div class="view-header edit-header">
    <button
      type="button"
      class="btn-text edit-close"
      title="Schließen"
      @click="emit('close')"
    >
      Schließen
    </button>
    <span
      class="edit-status"
      :class="`edit-status--${status}`"
      role="status"
      aria-live="polite"
      data-testid="edit-status"
      >{{ statusText }}</span
    >
    <div class="view-header-actions">
      <button
        type="button"
        class="btn-icon"
        :disabled="!canUndo"
        title="Rückgängig (Strg+Z)"
        aria-label="Rückgängig"
        @click="emit('undo')"
      >
        <i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i>
      </button>
      <button
        v-if="!narrow"
        type="button"
        class="btn-icon"
        :disabled="!canRedo"
        title="Wiederherstellen (Strg+Y)"
        aria-label="Wiederherstellen"
        @click="emit('redo')"
      >
        <i class="bi bi-arrow-clockwise" aria-hidden="true"></i>
      </button>
      <AppMenu label="Weitere Aktionen">
        <button type="button" role="menuitem" @click="emit('preview')">
          <i class="bi bi-eye" aria-hidden="true"></i> Vorschau
        </button>
        <button
          v-if="narrow"
          type="button"
          role="menuitem"
          :aria-disabled="!canRedo"
          @click="canRedo && emit('redo')"
        >
          <i class="bi bi-arrow-clockwise" aria-hidden="true"></i>
          Wiederherstellen
        </button>
        <hr role="separator" />
        <button
          type="button"
          role="menuitem"
          class="text-danger"
          :aria-disabled="!canRevert"
          @click="canRevert && emit('revert')"
        >
          <i class="bi bi-arrow-return-left" aria-hidden="true"></i>
          Änderungen verwerfen …
        </button>
      </AppMenu>
      <button
        type="button"
        class="btn btn-primary edit-save"
        title="Speichern (Strg+S)"
        :disabled="!canSave"
        @click="emit('save')"
      >
        Speichern
      </button>
    </div>
  </div>
</template>

<style scoped>
.edit-header {
  gap: var(--space-1);
  padding-left: var(--space-1);
  padding-right: var(--space-2);
}

.btn-text {
  min-height: var(--action-btn-size);
  padding: 0 var(--space-2);
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--color-chrome-text);
  font-size: var(--font-size-md);
  white-space: nowrap;
}

.btn-text:hover {
  background: var(--color-chrome-hover);
}

/* Status in der Mitte, 13 px; auf schmalen Geräten eine eigene Zeile
   unter der Leiste (Konzept 5.1), sonst bräche „Nicht gespeichert“ um */
.edit-status {
  flex: 1;
  min-width: 0;
  font-size: var(--font-size-sm);
  line-height: 1.15;
  text-align: center;
  color: var(--color-chrome-muted);
}

@media (max-width: 575.98px) {
  .edit-header {
    flex-wrap: wrap;
    height: auto;
    min-height: var(--view-header-height);
    row-gap: 0;
  }

  .edit-header .view-header-actions {
    margin-left: auto;
  }

  .edit-status {
    order: 3;
    flex-basis: 100%;
    padding-bottom: var(--space-1);
  }
}

.edit-status--unsaved,
.edit-status--saving {
  color: var(--color-chrome-text);
}

.edit-save {
  min-height: 36px;
  margin-left: var(--space-1);
  padding: 0 var(--space-3);
  font-size: var(--font-size-md);
  font-weight: var(--font-weight-medium);
  white-space: nowrap;
}

/* Speichern: Tippfläche 44 pt, auch wenn der Knopf optisch kleiner ist */
.edit-save::after {
  content: "";
  position: absolute;
  inset: -4px 0;
}

.edit-save {
  position: relative;
}

.edit-save:disabled {
  opacity: 0.45;
}

/* Im ⋮-Menü ausgegrauter Eintrag, kein Hinweistext */
.edit-header :deep([role="menuitem"][aria-disabled="true"]) {
  opacity: 0.45;
  align-items: center;
}
</style>
