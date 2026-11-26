<script setup lang="ts">
/**
 * Kennzeichnung lokaler Stände (`js/localStatus.ts`, Quelle
 * `store.localStatus(uuid)`): vorgemerkte Anlage („Nur auf diesem Gerät“,
 * „Vom Server abgelehnt“) und vorgemerkte Änderung (12.6: „Geändert auf
 * diesem Gerät“, „Konflikt“, „Auf dem Server gelöscht“, „Vom Server
 * abgelehnt“ mit Grund). Karte und Rezeptansicht.
 *
 * Braucht der Stand eine Entscheidung (`needsDecision`) und ist `actionable`
 * gesetzt, ist das Kennzeichen ein Knopf (`decide`), der das Minimal-Sheet
 * öffnet; sonst nur Text.
 */
import { computed } from "vue";
import {
  isAlertStatus,
  LOCAL_STATUS_TEXT,
  needsDecision,
  type LocalStatus,
} from "@/js/localStatus";

const props = defineProps<{
  status: LocalStatus;
  /** Grund einer abgelehnten Änderung (Klartext des Servers) */
  reason?: string;
  /** Als Knopf zeigen, wenn eine Entscheidung nötig ist */
  actionable?: boolean;
}>();

const emit = defineEmits<{ decide: [] }>();

const text = computed(() => {
  const base = LOCAL_STATUS_TEXT[props.status];
  return props.status === "updateRejected" && props.reason
    ? `${base}: ${props.reason}`
    : base;
});
const asButton = computed(
  () => props.actionable === true && needsDecision(props.status),
);
const alert = computed(() => isAlertStatus(props.status));
</script>

<template>
  <button
    v-if="asButton"
    type="button"
    class="local-badge local-badge-action"
    :class="{ 'local-badge-rejected': alert }"
    aria-haspopup="dialog"
    :title="`${text} – entscheiden`"
    @click.stop.prevent="emit('decide')"
  >
    {{ text }}
    <i class="bi bi-chevron-right" aria-hidden="true"></i>
  </button>
  <span
    v-else
    class="local-badge"
    :class="{ 'local-badge-rejected': alert }"
    :title="text"
    >{{ text }}</span
  >
</template>

<style scoped>
/* Text, nicht größer als ein Tag-Chip */
.local-badge {
  display: inline-block;
  max-width: 100%;
  padding: 0.2em 0.5em;
  border-radius: var(--radius-sm);
  font-size: var(--font-size-xs);
  font-weight: 600;
  line-height: 1.2;
  background-color: var(--color-warning-bg);
  color: var(--color-warning-text);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.local-badge-rejected {
  background-color: var(--color-danger);
  color: var(--color-text-on-primary);
}

/* Knopf: gleiche Fläche wie das Kennzeichen, etwas höher zum Antippen */
.local-badge-action {
  border: none;
  min-height: 2rem;
  cursor: pointer;
}

.local-badge-action:focus-visible {
  outline: none;
  box-shadow: 0 0 0 0.25rem var(--color-focus-ring);
}
</style>
