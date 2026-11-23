<script setup lang="ts">
import { computed, ref } from "vue";
import { adminApi, type ImportConflict, type ImportSummary } from "@/api/admin";
import { ApiError, ApiTimeoutError } from "@/api/client";
import { useConfirm } from "@/composables/useConfirm";
import { useRecipeStore } from "@/store/recipeStore";
import { apiDetail } from "./apiDetail";

// Gesamtimport (11.2): ZIP aus dem Gesamtexport mit Konfliktwahl. Fortschritt
// des Uploads, danach wartet die Zeile auf die Verarbeitung im Backend.

const store = useRecipeStore();
const { confirm } = useConfirm();

const fileInput = ref<HTMLInputElement | null>(null);
const onConflict = ref<ImportConflict>("skip");
const running = ref(false);
/** Upload-Fortschritt 0–100; `null` = unbekannt (ohne Länge). */
const percent = ref<number | null>(0);
const summary = ref<ImportSummary | null>(null);
const error = ref<string | null>(null);

const uploaded = computed(() => percent.value === 100);

const summaryText = computed(() => {
  const s = summary.value;
  if (!s) return "";
  const parts = [`${s.created} angelegt`, `${s.skipped} übersprungen`];
  parts.push(`${s.overwritten} überschrieben`, `${s.failed} Fehler`);
  return parts.join(", ") + ` (${s.images} Bilder).`;
});

/**
 * Antwort ausgeblieben, nachdem der Upload durch war (Timeout, Verbindung weg,
 * 504 eines Proxys): Das Backend importiert dann vermutlich weiter.
 */
const POSSIBLY_RUNNING_TEXT =
  "Keine Antwort vom Server. Der Import läuft möglicherweise noch: " +
  "Rezeptliste später neu laden und prüfen, nicht erneut mit „Überschreiben“ starten.";

function possiblyRunning(e: unknown): boolean {
  if (e instanceof ApiError) return e.status === 504;
  const lost = e instanceof ApiTimeoutError || e instanceof TypeError;
  // Vor dem Ende des Uploads hat das Backend nichts angefangen
  return lost && percent.value !== 0 && (percent.value ?? 100) >= 100;
}

function errorText(e: unknown): string {
  if (e instanceof ApiTimeoutError) return "Zeitüberschreitung";
  if (e instanceof TypeError) return "keine Verbindung zum Server";
  return apiDetail(e, (e as Error).message || "Fehler");
}

function choose() {
  fileInput.value?.click();
}

async function onFile(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (onConflict.value === "overwrite") {
    const ok = await confirm({
      title: "Vorhandene Rezepte überschreiben?",
      text: "Rezepte mit gleicher ID werden samt Tags und Bildern durch die Fassung aus dem ZIP ersetzt.",
      confirmLabel: "Überschreiben",
      cancelLabel: "Nicht importieren",
      danger: true,
    });
    if (!ok) return;
  }
  running.value = true;
  percent.value = 0;
  summary.value = null;
  error.value = null;
  try {
    summary.value = await adminApi.importAll(
      file,
      onConflict.value,
      (loaded, total) => {
        percent.value = total ? Math.round((loaded / total) * 100) : null;
      },
    );
    if (summary.value.created || summary.value.overwritten) {
      void store.loadRecipesFromApi();
    }
  } catch (e) {
    error.value = possiblyRunning(e)
      ? POSSIBLY_RUNNING_TEXT
      : "Import fehlgeschlagen: " + errorText(e);
  } finally {
    running.value = false;
  }
}
</script>

<template>
  <li class="admin-row admin-row-stack">
    <div class="admin-row-main">
      <div class="admin-row-title">Gesamtexport importieren</div>
      <div class="admin-row-sub">
        ZIP aus „Gesamtexport“; Rezepte mit gleicher ID:
      </div>
      <select
        v-model="onConflict"
        class="form-select admin-select mt-1"
        aria-label="Rezepte mit gleicher ID"
        :disabled="running"
      >
        <option value="skip">Überspringen</option>
        <option value="overwrite">Überschreiben</option>
      </select>
      <div v-if="running" class="admin-result" role="status">
        <template v-if="!uploaded">
          Hochladen {{ percent === null ? "…" : `${percent} %` }}
        </template>
        <template v-else>Rezepte und Bilder werden verarbeitet …</template>
        <progress
          class="d-block w-100"
          max="100"
          :value="percent ?? undefined"
          aria-label="Upload"
        ></progress>
      </div>
      <div
        v-if="summary"
        class="admin-result"
        role="status"
        data-testid="import-summary"
      >
        {{ summaryText }}
        <details v-if="summary.errors.length">
          <summary>Fehler anzeigen ({{ summary.errors.length }})</summary>
          <ul class="mb-0">
            <li v-for="(err, i) in summary.errors" :key="err.id ?? i">
              {{ err.recipe_name ?? "Unbekannt" }}
              <span v-if="err.id" class="text-muted">({{ err.id }})</span>:
              {{ err.reason }}
            </li>
          </ul>
        </details>
      </div>
      <div v-if="error" class="admin-error mt-1" role="alert">{{ error }}</div>
    </div>
    <button type="button" class="admin-btn" :disabled="running" @click="choose">
      <span
        v-if="running"
        class="spinner-border spinner-border-sm"
        aria-hidden="true"
      ></span>
      <i v-else class="bi bi-file-earmark-arrow-up" aria-hidden="true"></i>
      ZIP-Datei wählen
    </button>
    <input
      ref="fileInput"
      type="file"
      accept=".zip,application/zip"
      class="d-none"
      data-testid="zip-input"
      @change="onFile"
    />
  </li>
</template>
