<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import AppSheet from "@/components/common/AppSheet.vue";
import { useRecipePdf } from "@/composables/useRecipePdf";
import { useToast } from "@/composables/useToast";
import type { PdfScaling } from "@/js/recipePdf";
import type { Recipe } from "@/types/recipe";

/**
 * „Als PDF teilen“ (10.1): erzeugt beim Öffnen das PDF. Kann das Gerät
 * Dateien teilen, folgt ein eigener Knopf „Teilen“ (frische Geste, U.14),
 * sonst wird die Datei direkt heruntergeladen und das Sheet schließt.
 */
const props = defineProps<{
  show: boolean;
  recipe: Recipe;
  /** Portionen der Ansicht (`usePortions` in `RecipeDisplay`) */
  scaling: PdfScaling;
  /** Bild-URL, leer ohne Bild */
  imageSrc: string;
}>();

const emit = defineEmits<{ close: [] }>();

const {
  state,
  file,
  error,
  notice,
  shareable,
  create,
  download,
  share,
  reset,
} = useRecipePdf();
const { toast } = useToast();
const shareBtn = ref<HTMLButtonElement | null>(null);

async function start() {
  const result = await create(props.recipe, props.scaling, props.imageSrc);
  if (!result || !props.show) return;
  if (shareable.value) {
    await nextTick();
    shareBtn.value?.focus();
    return;
  }
  download();
  if (notice.value) toast(`PDF heruntergeladen. ${notice.value}`, "warning");
  else toast("PDF heruntergeladen.", "success");
  emit("close");
}

watch(
  () => props.show,
  (open) => {
    if (open) void start();
    else reset();
  },
  { immediate: true },
);

async function onShare() {
  if (await share(props.recipe.recipe_name)) emit("close");
}

function onDownload() {
  download();
  emit("close");
}

function sizeText(bytes: number) {
  const kb = bytes / 1024;
  return kb < 1024
    ? `${Math.max(1, Math.round(kb))} KB`
    : `${(kb / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`;
}
</script>

<template>
  <AppSheet
    :open="show"
    title="Als PDF teilen"
    icon="bi-file-earmark-pdf"
    @update:open="!$event && emit('close')"
  >
    <div class="pdf-sheet">
      <p v-if="state === 'busy'" class="pdf-status" role="status">
        <span
          class="spinner-border spinner-border-sm"
          aria-hidden="true"
        ></span>
        PDF wird erstellt …
      </p>

      <template v-else-if="state === 'error'">
        <p class="alert alert-danger mb-0" role="alert">{{ error }}</p>
        <button type="button" class="btn btn-outline-secondary" @click="start">
          Erneut versuchen
        </button>
      </template>

      <template v-else-if="state === 'ready' && file">
        <p class="pdf-file" role="status">
          <i class="bi bi-file-earmark-pdf" aria-hidden="true"></i>
          <span>{{ file.name }}</span>
          <span class="pdf-size">{{ sizeText(file.size) }}</span>
        </p>
        <p v-if="notice" class="alert alert-info mb-0">{{ notice }}</p>
        <p v-if="error" class="alert alert-warning mb-0" role="alert">
          {{ error }}
        </p>
        <button
          v-if="shareable"
          ref="shareBtn"
          type="button"
          class="btn btn-primary"
          @click="onShare"
        >
          <i class="bi bi-share" aria-hidden="true"></i> Teilen
        </button>
        <button
          type="button"
          class="btn btn-outline-secondary"
          @click="onDownload"
        >
          <i class="bi bi-download" aria-hidden="true"></i> Herunterladen
        </button>
      </template>
    </div>
  </AppSheet>
</template>

<style scoped>
.pdf-sheet {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.pdf-sheet .btn {
  min-height: var(--action-btn-size);
}

.pdf-status,
.pdf-file {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
}

.pdf-file span:first-of-type {
  min-width: 0;
  overflow-wrap: anywhere;
}

.pdf-size {
  margin-left: auto;
  color: var(--color-text-muted);
  white-space: nowrap;
}
</style>
