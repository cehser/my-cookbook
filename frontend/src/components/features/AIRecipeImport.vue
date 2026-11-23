<script setup lang="ts">
import { ref, computed } from "vue";
import { useRecipeStore } from "@/store/recipeStore";
import { MAX_PAGES } from "@/api/ai";
import type { Recipe } from "@/types/recipe";
import { useImportPages } from "@/composables/useImportPages";
import { useRecipeImport } from "@/composables/useRecipeImport";
import ImportPageList from "@/components/features/ImportPageList.vue";
import ImportStatus from "@/components/features/ImportStatus.vue";

/**
 * Inhalt des KI-Import-Dialogs (Hülle: `AppSheet` in `HomeView`). Der Zustand
 * liegt in `useImportPages` und überdauert Schließen und Wiederöffnen.
 */
const emit = defineEmits<{
  /** `warnings`: Hinweise (nur lokal gespeichert, Vorlage), sonst leer. */
  imported: [recipe: Recipe, warnings: string[]];
}>();

const store = useRecipeStore();

// Template refs
const fileInput = ref<HTMLInputElement>();

// State
const {
  pages,
  tab,
  textInput,
  preparing,
  preparingProgress,
  notices,
  recognizing,
  result,
  resultFrom,
  rawJson,
  error,
  removePage,
  movePage,
  clearPages,
  resetFeedback,
  addFiles,
  recognize,
  cancelRecognition,
} = useImportPages();
const {
  importing,
  uploadProgress,
  importRecipe: runImport,
} = useRecipeImport({
  onImported: (recipe, warnings) => {
    emit("imported", recipe, warnings);
    resetFeedback();
    textInput.value = "";
    downloadImage.value = true;
  },
});
const downloadImage = ref(true);
const downloadingImage = ref(false);

// Computed
// Rohantwort nur für Admins (Fehlersuche im KI-Import)
const isAdmin = computed(() => store.settings.role === "admin");
const busy = computed(
  () => recognizing.value || preparing.value || importing.value,
);
/** Laufende Seite („k von N“), nicht die Zahl der fertigen. */
const preparingCurrent = computed(() =>
  Math.min(preparingProgress.value.done + 1, preparingProgress.value.total),
);
const uploadCurrent = computed(() =>
  Math.min(uploadProgress.value.done + 1, uploadProgress.value.total),
);

// Methods
const pickFiles = () => fileInput.value?.click();

const onFilesChosen = (event: Event) => {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  // Gleiche Datei soll erneut wählbar sein.
  input.value = "";
  return addFiles(files);
};

// Geänderte Seiten: altes Ergebnis bzw. alter Befund passt nicht mehr
const onRemovePage = (id: number) => {
  resetFeedback();
  removePage(id);
};

const onMovePage = (id: number, to: number) => {
  resetFeedback();
  movePage(id, to);
};

const onNew = () => {
  resetFeedback();
  clearPages();
};

const discard = () => {
  result.value = null;
  resultFrom.value = null;
};

/** Anlegen, Vorlage, Navigation: `useRecipeImport`. Abgelehnt → Meldung, Seiten bleiben. */
const importRecipe = async () => {
  if (!result.value || !resultFrom.value) return;
  const message = await runImport(result.value, resultFrom.value);
  if (message) error.value = message;
};
</script>

<template>
  <div class="ai-import">
    <BTabs v-model:index="tab" content-class="mt-3">
      <!-- Fotos: native Kamera bzw. Fotoauswahl, 1–10 Seiten -->
      <BTab title="Fotos">
        <p class="text-muted small mb-2">
          Bis zu {{ MAX_PAGES }} Fotos in Lesereihenfolge; die Reihenfolge lässt
          sich danach ändern.
        </p>
        <!-- Ohne capture: iOS bietet Kamera und Mediathek zur Wahl -->
        <input
          ref="fileInput"
          type="file"
          accept="image/*"
          multiple
          class="d-none"
          @change="onFilesChosen"
        />

        <ImportPageList
          v-if="pages.length"
          :pages="pages"
          :disabled="busy"
          class="mb-3"
          @remove="onRemovePage"
          @move="onMovePage"
        />

        <div v-if="preparing" class="text-muted mb-3" role="status">
          <span class="spinner-border spinner-border-sm me-2"></span>
          Seite {{ preparingCurrent }} von {{ preparingProgress.total }} wird
          vorbereitet
        </div>

        <div
          v-for="(notice, i) in notices"
          :key="i"
          class="alert alert-warning"
        >
          <i class="bi bi-exclamation-triangle"></i> {{ notice }}
        </div>

        <div class="d-flex flex-wrap gap-2">
          <BButton
            :variant="pages.length ? 'outline-primary' : 'primary'"
            :disabled="busy || pages.length >= MAX_PAGES"
            @click="pickFiles"
          >
            <i class="bi bi-camera"></i>
            {{ pages.length ? "Seite hinzufügen" : "Fotos wählen" }}
          </BButton>
          <BButton
            v-if="pages.length"
            variant="primary"
            :disabled="busy"
            @click="recognize('images')"
          >
            <i class="bi bi-magic"></i> Erkennen
          </BButton>
          <BButton
            v-if="pages.length"
            variant="secondary"
            :disabled="busy"
            @click="onNew"
          >
            <i class="bi bi-arrow-counterclockwise"></i> Neu
          </BButton>
        </div>
      </BTab>

      <!-- Text oder Link -->
      <BTab title="Text oder Link">
        <BFormTextarea
          v-model="textInput"
          placeholder="Rezepttext einfügen oder einen Link angeben …"
          rows="6"
        ></BFormTextarea>

        <div class="mt-2">
          <BButton
            variant="primary"
            :disabled="busy || !textInput"
            @click="recognize('text')"
          >
            <i class="bi bi-magic"></i> Erkennen
          </BButton>
        </div>
      </BTab>
    </BTabs>

    <ImportStatus v-if="recognizing" class="mt-4" @cancel="cancelRecognition" />

    <!-- Result -->
    <div v-if="result" class="mt-4">
      <div class="alert alert-success">
        <i class="bi bi-check-circle"></i> Rezept erkannt
      </div>
      <div class="recipe-preview">
        <h6>{{ result.recipe_name }}</h6>
        <p class="text-muted">{{ result.subtitle }}</p>

        <!-- Image Download Option -->
        <div v-if="result.imageurl && !downloadingImage" class="mb-3">
          <BFormCheckbox v-model="downloadImage" :unchecked-value="false">
            Bild herunterladen und lokal speichern (empfohlen)
          </BFormCheckbox>
          <small class="text-muted d-block">
            URL-Bilder können nach einiger Zeit ungültig werden. Lokale
            Speicherung wird empfohlen.
          </small>
        </div>

        <div v-if="downloadingImage" class="mb-3">
          <div class="spinner-border spinner-border-sm me-2"></div>
          Bild wird heruntergeladen...
        </div>

        <div v-if="importing" class="text-muted mb-3" role="status">
          <span class="spinner-border spinner-border-sm me-2"></span>
          <template v-if="uploadProgress.total">
            Vorlage wird gespeichert (Seite {{ uploadCurrent }} von
            {{ uploadProgress.total }})
          </template>
          <template v-else>Rezept wird gespeichert</template>
        </div>

        <BButton
          @click="importRecipe"
          variant="primary"
          :disabled="downloadingImage || importing"
        >
          <i class="bi bi-download"></i> Rezept importieren
        </BButton>
        <BButton
          @click="discard"
          variant="secondary"
          class="ms-2"
          :disabled="importing"
        >
          <i class="bi bi-x"></i> Verwerfen
        </BButton>
      </div>
    </div>

    <div v-if="error" class="mt-4 alert alert-danger">
      <i class="bi bi-exclamation-triangle"></i> {{ error }}
    </div>

    <!-- Rohantwort (nur admin) -->
    <details v-if="rawJson && isAdmin" class="mt-3">
      <summary class="text-muted" style="cursor: pointer">
        <i class="bi bi-code-slash"></i> Rohantwort (JSON) anzeigen
      </summary>
      <pre
        class="mt-2 p-3 bg-dark text-light rounded"
        style="max-height: 400px; overflow: auto; font-size: 0.85rem"
        >{{ rawJson }}</pre>
    </details>
  </div>
</template>

<style scoped>
.recipe-preview {
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-divider);
}
</style>
