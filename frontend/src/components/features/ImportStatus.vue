<script setup lang="ts">
/**
 * Statuszeile der laufenden Erkennung im KI-Import mit „Abbrechen“.
 * Dauerhinweis aus dem Zeitbudget: Backend 120 s, Client 135 s (`api/ai.ts`);
 * Messwerte zur typischen Dauer gibt es nicht, deshalb nur die Obergrenze.
 */
const emit = defineEmits<{ cancel: [] }>();
</script>

<template>
  <div class="import-status" role="status">
    <span class="spinner-border spinner-border-sm" aria-hidden="true"></span>
    <div class="import-status-text">
      <strong>Rezept wird erkannt …</strong>
      <small class="text-muted d-block">
        Das kann bis zu zwei Minuten dauern. Du kannst den Dialog schließen, das
        Rezept erscheint dann unter Entwürfe.
      </small>
    </div>
    <BButton variant="outline-secondary" size="sm" @click="emit('cancel')">
      Abbrechen
    </BButton>
  </div>
</template>

<style scoped>
.import-status {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-divider);
}

.import-status-text {
  flex: 1;
  min-width: 0;
}
</style>
