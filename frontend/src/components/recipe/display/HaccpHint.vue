<script setup lang="ts">
import { computed } from "vue";

/**
 * HACCP-Hinweis am Schritt (R-03). Gespeichert als Objekt
 * (`{ control_point: "…" }`, Backend `dict[str, Any]`), in alten YAML-Dateien
 * auch als Text. Leeres Objekt (Vorgabe des Backends) zeigt nichts.
 */
const props = defineProps<{ haccp?: unknown }>();

const LABELS: Record<string, string> = {
  control_point: "Kontrollpunkt",
  critical_control_point: "Kritischer Kontrollpunkt",
};

const entries = computed(() => {
  const h = props.haccp;
  if (typeof h === "string")
    return h.trim() ? [{ label: "", text: h.trim() }] : [];
  if (!h || typeof h !== "object") return [];
  return Object.entries(h as Record<string, unknown>)
    .filter(([, v]) => ["string", "number"].includes(typeof v))
    .map(([k, v]) => ({ label: LABELS[k] ?? "", text: String(v).trim() }))
    .filter((e) => e.text);
});
</script>

<template>
  <div v-if="entries.length" class="haccp-hint" role="note">
    <i class="bi bi-shield-exclamation" aria-hidden="true"></i>
    <div>
      <span class="haccp-badge">HACCP</span>
      <p v-for="(e, i) in entries" :key="i" class="haccp-text">
        <strong v-if="e.label">{{ e.label }}:</strong> {{ e.text }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.haccp-hint {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-left: 3px solid var(--color-warning);
  border-radius: var(--radius-sm);
  background: var(--color-warning-bg);
  color: var(--color-warning-text);
  font-size: var(--font-size-sm);
  line-height: 1.4;
}

.haccp-hint > i {
  font-size: 1.1rem;
  line-height: 1.2;
}

.haccp-badge {
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.5px;
}

.haccp-text {
  margin: 0;
}
</style>
