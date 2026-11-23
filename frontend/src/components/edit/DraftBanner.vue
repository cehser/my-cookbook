<script setup lang="ts">
import { computed } from "vue";
import CloseButton from "@/components/common/CloseButton.vue";

/**
 * Hinweis unter der Kopfleiste, wenn beim Öffnen ein Entwurf übernommen
 * wurde (Konzept 4.4, D11). „Verwerfen“ meldet `discard`; der Aufrufer
 * setzt zurück und bietet Rückgängig an.
 */
const props = defineProps<{
  /** ISO-Zeitpunkt des Entwurfs; `null` bei Entwürfen ohne Zeit (Altformat) */
  savedAt: string | null;
}>();

const emit = defineEmits<{ discard: []; dismiss: [] }>();

const when = computed(() => {
  if (!props.savedAt) return "";
  const d = new Date(props.savedAt);
  if (Number.isNaN(d.getTime())) return "";
  const date = d.toLocaleDateString("de-DE", {
    day: "numeric",
    month: "numeric",
  });
  const time = d.toLocaleTimeString("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${date}, ${time}`;
});

const text = computed(() =>
  when.value
    ? `Entwurf vom ${when.value} wiederhergestellt`
    : "Entwurf wiederhergestellt",
);
</script>

<template>
  <div class="draft-banner" role="status" data-testid="draft-banner">
    <i class="bi bi-info-circle" aria-hidden="true"></i>
    <span class="draft-banner-text">{{ text }}</span>
    <button
      type="button"
      class="btn btn-sm btn-outline-secondary draft-banner-discard"
      @click="emit('discard')"
    >
      Verwerfen
    </button>
    <CloseButton
      class="draft-banner-close"
      title="Hinweis schließen"
      @close="emit('dismiss')"
    />
  </div>
</template>

<style scoped>
.draft-banner {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-2) var(--space-1) var(--space-3);
  background: var(--color-warning-bg);
  color: var(--color-warning-text);
  border-bottom: 1px solid var(--color-border);
}

.draft-banner-text {
  flex: 1;
  min-width: 0;
  font-size: var(--font-size-base);
}

.draft-banner-discard {
  min-height: var(--action-btn-size);
  flex-shrink: 0;
  font-size: var(--font-size-md);
  color: inherit;
  border-color: currentColor;
}

.draft-banner-close {
  width: var(--action-btn-size);
  height: var(--action-btn-size);
  flex-shrink: 0;
}
</style>
