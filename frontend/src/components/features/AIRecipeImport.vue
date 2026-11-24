<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useRecipeStore } from "@/store/recipeStore";
import { MAX_PAGES } from "@/api/ai";
import { useImportPages } from "@/composables/useImportPages";
import { useRecipeImport } from "@/composables/useRecipeImport";
import ImportPageList from "@/components/features/ImportPageList.vue";
import ImportStatus from "@/components/features/ImportStatus.vue";

/**
 * Inhalt des KI-Import-Dialogs (Hülle: `AppSheet` in `HomeView`). Der Zustand
 * liegt in `useImportPages` und überdauert Schließen und Wiederöffnen.
 * Nach dem Erkennen geht es bei offenem Dialog direkt in den Editor (7.1,
 * A-02). Endete sie bei geschlossenem Dialog, wird das Rezept ein Entwurf
 * (W.66, `ImportNotice.vue`); nur wenn das nicht ging, steht das Ergebnis
 * beim Öffnen hier und „In den Editor“ führt dorthin.
 */
const emit = defineEmits<{
  /** Rezept geht in den Editor, gleich folgt die Navigation (Dialog schließen). */
  imported: [];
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
const { openInEditor } = useRecipeImport({
  onOpened: () => emit("imported"),
});

// Erkennung bei offenem Dialog fertig: direkt in den Editor
watch(result, (now, before) => {
  if (now && !before) void openInEditor();
});

// Computed
// Rohantwort nur für Admins (Fehlersuche im KI-Import)
const isAdmin = computed(() => store.settings.role === "admin");
const busy = computed(() => recognizing.value || preparing.value);
/** Laufende Seite („k von N“), nicht die Zahl der fertigen. */
const preparingCurrent = computed(() =>
  Math.min(preparingProgress.value.done + 1, preparingProgress.value.total),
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
  rawJson.value = null;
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

    <!-- Ergebnis von früher (Dialog war während der Erkennung zu) -->
    <div v-if="result" class="mt-4">
      <div class="alert alert-success">
        <i class="bi bi-check-circle"></i> Rezept erkannt:
        {{ result.recipe_name }}
      </div>
      <BButton variant="primary" @click="openInEditor">
        <i class="bi bi-pencil"></i> In den Editor
      </BButton>
      <BButton variant="secondary" class="ms-2" @click="discard">
        <i class="bi bi-x"></i> Verwerfen
      </BButton>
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
