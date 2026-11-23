<script setup lang="ts">
import { ref } from "vue";
import { adminApi } from "@/api/admin";
import { useToast } from "@/composables/useToast";
import { saveBlob } from "@/js/download";
import AdminYamlImport from "./AdminYamlImport.vue";
import AdminZipImport from "./AdminZipImport.vue";

// Gesamtexport (11.1), Gesamtimport (11.2) und YAML-Import einzelner Rezepte;
// die Seite ist nur für Admins. Der YAML-Export je Rezept liegt im ⋮-Menü der
// Rezeptansicht.

const { toast } = useToast();

const exportRunning = ref(false);

/** Lädt den Gesamtexport mit Auth-Header als Blob und bietet ihn als Datei an. */
async function exportAll() {
  exportRunning.value = true;
  try {
    const { blob, filename } = await adminApi.exportAll();
    saveBlob(blob, filename ?? "my-cookbook-export.zip");
  } catch (e) {
    toast("Gesamtexport fehlgeschlagen: " + (e as Error).message, "danger");
  } finally {
    exportRunning.value = false;
  }
}
</script>

<template>
  <ul class="admin-card admin-list">
    <li class="admin-row admin-row-stack">
      <div class="admin-row-main">
        <div class="admin-row-title">Alle Rezepte exportieren</div>
        <div class="admin-row-sub">ZIP mit Tags und Bildern</div>
      </div>
      <button
        type="button"
        class="admin-btn"
        :disabled="exportRunning"
        @click="exportAll"
      >
        <span
          v-if="exportRunning"
          class="spinner-border spinner-border-sm"
          aria-hidden="true"
        ></span>
        <i v-else class="bi bi-file-earmark-zip" aria-hidden="true"></i>
        Gesamtexport (ZIP)
      </button>
    </li>
    <AdminZipImport />
    <AdminYamlImport />
  </ul>
</template>
