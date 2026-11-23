<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";

/**
 * Bild im Editor (Konzept 5.1, E-10): Vorschau mit Alt-Text, „Foto wählen“
 * bzw. „Foto ersetzen“, „Entfernen“ nur bei echtem Bild (nicht auf dem
 * Platzhalter). Kein „hierher ziehen“. Hochgeladen bzw. entfernt wird erst
 * beim Speichern (Aufrufer, `file` und `deleteImage`).
 */
const props = defineProps<{ pictureSrc: string; recipeName: string }>();
const file = defineModel<File | null>("file", { required: true });
const deleteImage = defineModel<boolean>("deleteImage", { required: true });

const input = ref<HTMLInputElement | null>(null);

const PLACEHOLDER = "/placeholder-image.png";
const hasPicture = computed(
  () => !!props.pictureSrc && !props.pictureSrc.endsWith(PLACEHOLDER),
);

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
