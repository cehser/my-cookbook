<script setup lang="ts">
import { computed, ref } from "vue";
import { useClipboard } from "@vueuse/core";
import { useToast } from "@/composables/useToast";
import {
  diagnosticsEnabled,
  setDiagnosticsEnabled,
} from "@/js/diagnosticsSwitch";
import {
  clearDiagnostics,
  diagRecords,
  diagnosticsReport,
} from "@/js/diagnostics";
import { headerVariant, setHeaderVariant } from "@/js/leaveHeader";

// Gerätediagnose (W.101), nur für Admins im Profil: Schalter je Gerät,
// Aufzeichnung der letzten Seitenwechsel zum Kopieren.
const { toast } = useToast();
const { copy } = useClipboard();

const enabled = ref(diagnosticsEnabled());
const hasRecords = computed(() => diagRecords.value.length > 0);
const report = computed(() => (hasRecords.value ? diagnosticsReport() : ""));

async function toggle(event: Event) {
  const on = (event.target as HTMLInputElement).checked;
  enabled.value = on;
  await setDiagnosticsEnabled(on);
}

// W.104: Stufe 2 des Versuchs gegen den braunen Balken, je Gerät
const released = ref(headerVariant() === "stufe2");

function toggleReleased(event: Event) {
  released.value = (event.target as HTMLInputElement).checked;
  setHeaderVariant(released.value ? "stufe2" : "stufe1");
}

async function copyReport() {
  try {
    await copy(diagnosticsReport());
    toast("Aufzeichnung kopiert", "success");
  } catch {
    toast("Kopieren fehlgeschlagen", "danger");
  }
}
</script>

<template>
  <section class="diagnostics mb-4" aria-labelledby="diagnostics-title">
    <h2 id="diagnostics-title" class="section-label">Diagnose</h2>
    <div class="diag-card">
      <div class="form-check form-switch mb-0">
        <input
          id="diagnostics-switch"
          class="form-check-input"
          type="checkbox"
          role="switch"
          :checked="enabled"
          aria-describedby="diagnostics-hint"
          @change="toggle"
        />
        <label class="form-check-label" for="diagnostics-switch">
          Diagnosemodus
        </label>
      </div>
      <div class="form-check form-switch mb-0 mt-2">
        <input
          id="header-variant-switch"
          class="form-check-input"
          type="checkbox"
          role="switch"
          :checked="released"
          aria-describedby="header-variant-hint"
          @change="toggleReleased"
        />
        <label class="form-check-label" for="header-variant-switch">
          Kopfleiste beim Zurück lösen (Stufe 2)
        </label>
      </div>
    </div>
    <p id="diagnostics-hint" class="diag-hint">
      Zeichnet Seitenwechsel auf diesem Gerät auf, zur Fehlersuche. Nichts geht
      an den Server.
    </p>
    <p id="header-variant-hint" class="diag-hint">
      Versuch gegen den braunen Balken nach dem Zurückwischen: Die Kopfleiste
      des Rezepts haftet beim Verlassen nicht mehr oben.
    </p>

    <template v-if="enabled || hasRecords">
      <h3 class="diag-subtitle">Letzte Aufzeichnungen</h3>
      <pre v-if="hasRecords" class="diag-report" tabindex="0">{{ report }}</pre>
      <p v-else class="diag-hint">
        Noch keine Aufzeichnung. Seite wechseln oder zurückwischen, dann hier
        nachsehen.
      </p>
      <div class="diag-actions d-flex gap-2">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="!hasRecords"
          @click="copyReport"
        >
          <i class="bi bi-clipboard" aria-hidden="true"></i> Kopieren
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="!hasRecords"
          @click="clearDiagnostics"
        >
          <i class="bi bi-trash" aria-hidden="true"></i> Leeren
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.diag-card {
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-3);
}

.diag-hint {
  margin: var(--space-1) 0 var(--space-3);
  padding: 0 var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.diag-subtitle {
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--color-text);
  margin-bottom: var(--space-2);
}

.diag-report {
  max-height: 40vh;
  overflow: auto;
  padding: var(--space-2);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface-raised);
  color: var(--color-text);
  font-size: var(--font-size-xs);
  white-space: pre;
}

.diag-actions .btn {
  min-height: var(--action-btn-size);
}
</style>
