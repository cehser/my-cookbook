<script setup lang="ts">
import { computed } from "vue";

/** Notizen zu einem Schritt oder einer Zutat, klein unter dem Eintrag (R-03) */
const props = defineProps<{ notes?: unknown }>();

// Daten aus Import und Altbestand: Liste erwartet, einzelner Text geduldet
const shown = computed(() => {
  const raw = Array.isArray(props.notes) ? props.notes : [props.notes];
  return raw
    .filter((n): n is string | number =>
      ["string", "number"].includes(typeof n),
    )
    .map((n) => String(n).trim())
    .filter(Boolean);
});
</script>

<template>
  <ul v-if="shown.length" class="item-notes">
    <li v-for="(note, i) in shown" :key="i">{{ note }}</li>
  </ul>
</template>

<style scoped>
.item-notes {
  margin: var(--space-1) 0 0;
  padding: 0;
  list-style: none;
  font-size: var(--font-size-sm);
  line-height: 1.4;
  color: var(--color-text-muted);
}

.item-notes li + li {
  margin-top: 2px;
}
</style>
