<script setup lang="ts">
import { ref } from "vue";
import * as jsyaml from "js-yaml";
import { adminApi } from "@/api/admin";
import { useToast } from "@/composables/useToast";
import { useRecipeStore } from "@/store/recipeStore";
import { generateUUID } from "@/js/uuid";
import { appendToast } from "@/js/appendFeedback";
import { saveBlob } from "@/js/download";
import type { Recipe } from "@/types/recipe";

// Gesamtexport (11.1) und YAML-Import einzelner Rezepte bis 11.2; die Seite
// ist nur für Admins. Der YAML-Export je Rezept liegt im ⋮-Menü der Rezeptansicht.

const store = useRecipeStore();
const { toast } = useToast();

const fileInput = ref<HTMLInputElement | null>(null);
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

function triggerImport() {
  fileInput.value?.click();
}

function importRecipe(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (e) => {
    input.value = "";
    let recipe: Recipe;
    try {
      recipe = jsyaml.load(e.target?.result as string) as Recipe;
    } catch (error) {
      toast("Fehler beim Importieren: " + (error as Error).message, "danger");
      return;
    }
    // Import ist ein neues Rezept: Die ID aus der Datei (Export, Beispiel)
    // wäre beim Anlegen 409 bzw. keine gültige UUID
    recipe.recipe_uuid = generateUUID();
    const { message, variant } = appendToast(
      await store.appendRecipe(recipe),
      `Rezept "${recipe.recipe_name}" importiert.`,
    );
    toast(message, variant);
  };
  reader.readAsText(file);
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
    <li class="admin-row admin-row-stack">
      <div class="admin-row-main">
        <div class="admin-row-title">Rezept importieren</div>
        <div class="admin-row-sub">
          Einzelne YAML-Datei, wird als neues Rezept angelegt
        </div>
      </div>
      <button type="button" class="admin-btn" @click="triggerImport">
        <i class="bi bi-upload" aria-hidden="true"></i> YAML-Datei wählen
      </button>
      <input
        ref="fileInput"
        type="file"
        accept=".yaml,.yml"
        class="d-none"
        @change="importRecipe"
      />
    </li>
  </ul>
</template>
