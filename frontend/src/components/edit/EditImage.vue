<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import LinkedImageHint from "@/components/recipe/ui/LinkedImageHint.vue";
import type { Recipe } from "@/types/recipe";

/**
 * Bild im Editor (Konzept 5.1, E-10): Vorschau mit Alt-Text, „Foto wählen“
 * bzw. „Foto ersetzen“, „Entfernen“ nur bei echtem Bild (nicht auf dem
 * Platzhalter; ein nur verlinktes Bild zählt mit, U.25). Kein „hierher
 * ziehen“. Hochgeladen bzw. entfernt wird erst beim Speichern (Aufrufer,
 * `file` und `deleteImage`; der leert dann auch `imageurl`). Mit `linkedRecipeId`
 * steht darunter „Bild nur verlinkt“ mit „Bild übernehmen“ (E6, U.22; sofort
 * auf dem Server, nicht erst beim Speichern), Sichtbarkeit entscheidet der
 * Aufrufer; ein gewähltes oder zum Entfernen markiertes Foto blendet ihn aus.
 * `originNote` (W.65): Herkunft des Bilds eines KI-Imports per URL, unter den
 * Knöpfen; ebenso ausgeblendet, sobald ein Foto gewählt oder entfernt ist.
 */
const props = defineProps<{
  pictureSrc: string;
  recipeName: string;
  /** Rezept-ID, wenn das Bild nur verlinkt ist (sonst ohne Hinweis) */
  linkedRecipeId?: string;
  /** Herkunft des Bilds, z. B. „Bild von der KI gefunden“ (leer: keine) */
  originNote?: string;
}>();
const emit = defineEmits<{ adopted: [recipe: Recipe, revision?: string] }>();
const file = defineModel<File | null>("file", { required: true });
const deleteImage = defineModel<boolean>("deleteImage", { required: true });

const input = ref<HTMLInputElement | null>(null);

// `own_picture_src`: leer ohne eigenes Bild (kein Platzhalter)
const hasPicture = computed(() => !!props.pictureSrc);

const fileUrl = ref("");
watch(
  file,
  (f) => {
    if (fileUrl.value) URL.revokeObjectURL(fileUrl.value);
    fileUrl.value = f ? URL.createObjectURL(f) : "";
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  if (fileUrl.value) URL.revokeObjectURL(fileUrl.value);
});

const previewSrc = computed(() =>
  file.value
    ? fileUrl.value
    : hasPicture.value && !deleteImage.value
      ? props.pictureSrc
      : "",
);
const alt = computed(() =>
  props.recipeName ? `Foto: ${props.recipeName}` : "Rezeptfoto",
);

function choose() {
  input.value?.click();
}

function onFile(ev: Event) {
  const el = ev.target as HTMLInputElement;
  const f = el.files?.[0] ?? null;
  if (f) {
    file.value = f;
    deleteImage.value = false;
  }
  el.value = "";
}

function remove() {
  if (file.value) file.value = null;
  else deleteImage.value = true;
}
</script>

<template>
  <div>
    <div class="edit-image">
      <div class="edit-image-preview">
        <img v-if="previewSrc" :src="previewSrc" :alt="alt" class="rounded" />
        <div v-else class="edit-image-empty rounded" aria-hidden="true">
          <i class="bi bi-image"></i>
        </div>
      </div>
      <div class="edit-image-actions">
        <input
          ref="input"
          type="file"
          accept="image/*"
          class="visually-hidden"
          tabindex="-1"
          aria-hidden="true"
          data-testid="image-input"
          @change="onFile"
        />
        <button type="button" class="btn btn-outline-secondary" @click="choose">
          <i class="bi bi-camera" aria-hidden="true"></i>
          {{ previewSrc ? "Foto ersetzen" : "Foto wählen" }}
        </button>
        <button
          v-if="file || (hasPicture && !deleteImage)"
          type="button"
          class="btn btn-outline-danger"
          @click="remove"
        >
          {{ file ? "Auswahl aufheben" : "Entfernen" }}
        </button>
        <p
          v-if="originNote && previewSrc && !file && !deleteImage"
          class="edit-image-note edit-image-origin"
        >
          <i class="bi bi-info-circle" aria-hidden="true"></i>
          {{ originNote }}
        </p>
        <p v-if="deleteImage" class="edit-image-note">
          Wird beim Speichern entfernt.
          <button
            type="button"
            class="btn btn-link p-0 align-baseline"
            @click="deleteImage = false"
          >
            Behalten
          </button>
        </p>
      </div>
    </div>
    <LinkedImageHint
      v-if="linkedRecipeId && !file && !deleteImage"
      class="mt-3"
      :recipe-id="linkedRecipeId"
      @adopted="
        (r: Recipe, revision?: string) =>
          revision ? emit('adopted', r, revision) : emit('adopted', r)
      "
    />
  </div>
</template>

<style scoped>
.edit-image {
  display: flex;
  gap: var(--space-3);
  align-items: flex-start;
}

.edit-image-preview img,
.edit-image-empty {
  display: block;
  width: 140px;
  height: 105px;
  object-fit: cover;
}

.edit-image-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--color-divider);
  color: var(--color-text-muted);
  font-size: 2rem;
}

.edit-image-actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.edit-image-actions .btn:not(.btn-link) {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
  text-align: left;
}

.edit-image-note {
  margin: 0;
  font-size: var(--font-size-base);
  color: var(--color-text-muted);
}

.edit-image-note .btn-link {
  min-height: var(--action-btn-size);
}
</style>
