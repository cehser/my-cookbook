<script setup lang="ts">
import { ref } from "vue";
import * as jsyaml from "js-yaml";
import { recipeApi } from "@/api/recipes";
import { ApiError } from "@/api/client";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { useRecipeStore } from "@/store/recipeStore";
import { generateUUID, isUuid } from "@/js/uuid";
import {
  appendFailedMessage,
  appendToast,
  saveFailedMessage,
} from "@/js/appendFeedback";
import type { Recipe } from "@/types/recipe";

// Einzel-Import (YAML) nach UUID wie der ZIP-Import (11.2): ohne oder mit
// ungültiger `recipe_uuid` neu anlegen; gibt es die ID schon, Rückfrage
// „Überspringen / Überschreiben“. Ersetzt den Import mit stets neuer UUID (W.33).

const store = useRecipeStore();
const { toast } = useToast();
const { confirm } = useConfirm();

const fileInput = ref<HTMLInputElement | null>(null);

/** Gibt es das Rezept schon auf dem Server? Ausfälle wirft es weiter. */
async function existsOnServer(id: string): Promise<boolean> {
  try {
    await recipeApi.get(id);
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return false;
    throw e;
  }
}

/** Vorhandenes Rezept nach Rückfrage ersetzen (PUT: Name, Inhalt, Tags). */
async function overwriteOrSkip(recipe: Recipe) {
  const name = recipe.recipe_name;
  const overwrite = await confirm({
    title: `Rezept „${name}“ gibt es schon`,
    text: "Überschreiben ersetzt Name, Inhalt und Tags durch die Datei; Bilder bleiben.",
    confirmLabel: "Überschreiben",
    cancelLabel: "Überspringen",
    danger: true,
  });
  if (!overwrite) {
    toast(`Rezept „${name}“ übersprungen.`, "info");
    return;
  }
  const result = await store.setRecipe(recipe);
  if (result.status === "failed") {
    toast(saveFailedMessage(result.error), "danger");
  } else {
    toast(`Rezept „${name}“ überschrieben.`, "success");
  }
}

async function importYaml(recipe: Recipe) {
  if (isUuid(recipe.recipe_uuid)) {
    let exists: boolean;
    try {
      exists = await existsOnServer(recipe.recipe_uuid);
    } catch (e) {
      toast(appendFailedMessage(e), "danger");
      return;
    }
    if (exists) return overwriteOrSkip(recipe);
  } else {
    recipe.recipe_uuid = generateUUID();
  }
  const { message, variant } = appendToast(
    await store.appendRecipe(recipe),
    `Rezept „${recipe.recipe_name}“ importiert.`,
  );
  toast(message, variant);
}

function onFile(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (e) => {
    input.value = "";
    let loaded: unknown;
    try {
      loaded = jsyaml.load(e.target?.result as string);
    } catch (error) {
      toast("Fehler beim Importieren: " + (error as Error).message, "danger");
      return;
    }
    // Leere Datei (undefined), Text oder Liste statt eines Rezepts
    if (!loaded || typeof loaded !== "object" || Array.isArray(loaded)) {
      toast(
        "Fehler beim Importieren: Die Datei enthält kein Rezept.",
        "danger",
      );
      return;
    }
    await importYaml(loaded as Recipe);
  };
  reader.readAsText(file);
}
</script>

<template>
  <li class="admin-row admin-row-stack">
    <div class="admin-row-main">
      <div class="admin-row-title">Rezept importieren</div>
      <div class="admin-row-sub">
        Einzelne YAML-Datei; gibt es die ID schon, Rückfrage
      </div>
    </div>
    <button type="button" class="admin-btn" @click="fileInput?.click()">
      <i class="bi bi-upload" aria-hidden="true"></i> YAML-Datei wählen
    </button>
    <input
      ref="fileInput"
      type="file"
      accept=".yaml,.yml"
      class="d-none"
      data-testid="yaml-input"
      @change="onFile"
    />
  </li>
</template>
