<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";

/**
 * Skelett für Zutaten bzw. Schritte, solange die vollständige Fassung lädt
 * (W.87). Erscheint erst nach `delayMs`, damit kurze Ladezeiten (Detail-Cache)
 * nicht aufblitzen. Die Balken sind Dekoration (`aria-hidden`); `status`
 * meldet Screenreadern das Laden, ebenfalls erst nach der Verzögerung.
 */
const props = withDefaults(
  defineProps<{
    /** Anzahl der Balken */
    lines?: number;
    /** Verzögerung bis zum Erscheinen in ms */
    delayMs?: number;
    /** Text für Screenreader (`role="status"`), leer = keiner */
    status?: string;
  }>(),
  { lines: 4, delayMs: 150, status: "" },
);

// Wechselnde Breiten, damit es nach Text aussieht
const WIDTHS = ["92%", "78%", "86%", "64%", "88%", "72%"];

const visible = ref(props.delayMs <= 0);
let timer: ReturnType<typeof setTimeout> | undefined;
onMounted(() => {
  if (!visible.value)
    timer = setTimeout(() => (visible.value = true), props.delayMs);
});
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div v-if="visible" class="recipe-skeleton" data-testid="recipe-skeleton">
    <span v-if="status" role="status" class="visually-hidden">{{
      status
    }}</span>
    <span
      v-for="n in lines"
      :key="n"
      class="skeleton-line"
      aria-hidden="true"
      :style="{ width: WIDTHS[(n - 1) % WIDTHS.length] }"
    ></span>
  </div>
</template>

<style scoped>
.recipe-skeleton {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-2) 0;
}

/* Gedämpfte Textfarbe statt eigener Fläche: sichtbar auf jeder Fläche, hell
   und dunkel (Guidelines 6.5: nur Tokens) */
.skeleton-line {
  display: block;
  height: 0.875rem;
  border-radius: var(--radius-sm);
  background: var(--color-text-muted);
  opacity: 0.16;
  animation: skeleton-pulse 1.6s ease-in-out infinite;
}

@keyframes skeleton-pulse {
  50% {
    opacity: 0.28;
  }
}

@media (prefers-reduced-motion: reduce) {
  .skeleton-line {
    animation: none;
  }
}
</style>
