<script setup lang="ts">
import { computed, ref, onMounted } from "vue";
import {
  adminApi,
  type AIConnectionTest,
  type SiteSettingsUpdate,
} from "@/api/admin";
import { apiDetail } from "@/components/admin/apiDetail";

/** Gespeicherter Stand; die Felder zeigen die Eingabe. */
const stored = ref<{ text: string; image: string } | null>(null);
const modelText = ref("");
const modelImage = ref("");
const keyConfigured = ref<boolean | null>(null);
const loadError = ref<string | null>(null);

const running = ref(false);
const saved = ref(false);
const result = ref<AIConnectionTest | null>(null);
const error = ref<string | null>(null);

const canRun = computed(
  () =>
    !running.value &&
    keyConfigured.value === true &&
    !!modelText.value &&
    !!modelImage.value,
);

onMounted(load);

async function load() {
  try {
    const s = await adminApi.getSettings();
    stored.value = { text: s.ai_model_text, image: s.ai_model_image };
    modelText.value = s.ai_model_text;
    modelImage.value = s.ai_model_image;
    keyConfigured.value = s.openai_key_configured;
  } catch {
    loadError.value = "Einstellungen konnten nicht geladen werden.";
  }
}

/**
 * Nur geänderte Modelle speichern: `PUT /admin/settings` übernimmt nur
 * gesendete Felder und prüft nur diese bei OpenAI (422/503). So scheitert das
 * Speichern eines geänderten Modells nicht daran, dass das unveränderte
 * inzwischen fehlt. Danach beide Modelle prüfen und das Ergebnis je Modell
 * zeigen. Scheitert das Speichern, gehen die Felder auf den gespeicherten Stand.
 */
async function saveAndTest() {
  running.value = true;
  saved.value = false;
  result.value = null;
  error.value = null;
  try {
    const changes: SiteSettingsUpdate = {};
    if (modelText.value !== stored.value?.text) {
      changes.ai_model_text = modelText.value;
    }
    if (modelImage.value !== stored.value?.image) {
      changes.ai_model_image = modelImage.value;
    }
    if (Object.keys(changes).length) {
      try {
        const s = await adminApi.updateSettings(changes);
        stored.value = { text: s.ai_model_text, image: s.ai_model_image };
        modelText.value = s.ai_model_text;
        modelImage.value = s.ai_model_image;
        saved.value = true;
      } catch (e) {
        error.value = apiDetail(e, "Modelle nicht gespeichert");
        if (stored.value) {
          modelText.value = stored.value.text;
          modelImage.value = stored.value.image;
        }
        return;
      }
    }
    try {
      result.value = await adminApi.testAiConnection();
    } catch (e) {
      error.value = apiDetail(e, "Prüfung fehlgeschlagen");
    }
  } finally {
    running.value = false;
  }
}
</script>

<template>
  <div>
    <div v-if="loadError" class="admin-error">{{ loadError }}</div>
    <template v-else>
      <div class="admin-card mb-3">
        <div class="admin-row">
          <span class="admin-row-main">
            <span class="admin-row-title">OpenAI-Schlüssel</span>
            <span v-if="keyConfigured === false" class="admin-row-sub"
              >Ohne Schlüssel kein KI-Import. Umgebungsvariable
              <code>OPENAI_API_KEY</code> im Backend setzen.</span
            >
          </span>
          <span
            v-if="keyConfigured !== null"
            class="ai-key"
            :class="keyConfigured ? 'ai-ok' : 'ai-fail'"
            data-testid="ai-key"
          >
            <i
              class="bi"
              :class="keyConfigured ? 'bi-check-circle' : 'bi-x-circle'"
              aria-hidden="true"
            ></i>
            {{ keyConfigured ? "gesetzt" : "fehlt" }}
          </span>
        </div>
      </div>

      <h3 class="section-label">Modelle</h3>
      <div class="admin-card admin-form mb-3">
        <label for="ai-model-text" class="admin-row-title">Text und URL</label>
        <input
          id="ai-model-text"
          v-model.trim="modelText"
          class="form-control"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          placeholder="z. B. gpt-6-luna"
        />
        <label for="ai-model-image" class="admin-row-title">Foto</label>
        <input
          id="ai-model-image"
          v-model.trim="modelImage"
          class="form-control"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          placeholder="z. B. gpt-6-luna"
        />
      </div>

      <button
        type="button"
        class="admin-btn admin-btn-primary"
        :disabled="!canRun"
        @click="saveAndTest"
      >
        <span
          v-if="running"
          class="spinner-border spinner-border-sm"
          aria-hidden="true"
        ></span>
        Speichern und prüfen
      </button>

      <div aria-live="polite" class="mt-3">
        <p v-if="saved" class="admin-hint mb-1">Modelle gespeichert.</p>
        <ul v-if="result" class="admin-card admin-list" data-testid="ai-result">
          <li v-for="m in result.models" :key="m.purpose" class="admin-row">
            <span class="admin-row-main">
              <span class="admin-row-title">{{ m.purpose }}</span>
              <span class="admin-row-sub">{{ m.model }}</span>
            </span>
            <span :class="m.available ? 'ai-ok' : 'ai-fail'">
              <i
                class="bi"
                :class="m.available ? 'bi-check-circle' : 'bi-x-circle'"
                aria-hidden="true"
              ></i>
              {{ m.available ? "verfügbar" : "nicht verfügbar" }}
            </span>
          </li>
        </ul>
        <div v-if="error" class="admin-error" role="alert">{{ error }}</div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.ai-key,
.ai-ok,
.ai-fail {
  flex-shrink: 0;
  white-space: nowrap;
}

/* Nur das Symbol farbig: Grün und Rot erreichen als Text nicht in beiden
   Modi den Kontrast */
.ai-ok i {
  color: var(--color-success);
}

.ai-fail i {
  color: var(--color-danger);
}
</style>
