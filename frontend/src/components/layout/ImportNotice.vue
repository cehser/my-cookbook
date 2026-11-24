<script setup lang="ts">
/**
 * KI-Import bei geschlossenem Dialog (W.66): Endet die Erkennung, während
 * der Dialog zu ist oder die Startseite verlassen wurde, legt diese
 * Komponente das Rezept als neuen Entwurf ab und meldet es per Toast mit
 * „Öffnen“; ein Fehler kommt als Toast mit „Erneut versuchen“. Abbruch meldet
 * nichts. Liegt app-weit innerhalb von <BApp> (wie `TransferNotice`), weil
 * die Startseite beim Routenwechsel abgebaut wird und useToast den
 * Orchestrator von BApp braucht.
 */
import { watch } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "@/composables/useToast";
import { useImportPages } from "@/composables/useImportPages";
import { useRecipeImport } from "@/composables/useRecipeImport";
import { newRecipeUrl } from "@/composables/useNewRecipe";

const router = useRouter();
const { toast } = useToast();
const { background, dialogOpen, recognize } = useImportPages();
const { saveAsDraft } = useRecipeImport();

/** Startseite mit offenem Dialog (Ergebnis liegt dort, Entwurf ging nicht). */
async function openDialog() {
  // Erst navigieren: Beim Verlassen schließt HomeView den Dialog
  await router.push("/");
  dialogOpen.value = true;
}

watch(background, async (done) => {
  if (!done) return;
  background.value = null;
  if (!done.ok) {
    toast(done.message, "danger", {
      action: {
        label: "Erneut versuchen",
        onClick: () => void recognize(done.from),
      },
    });
    return;
  }
  const saved = await saveAsDraft();
  if (saved) {
    toast(`Rezept erkannt: ${saved.name}`, "success", {
      action: {
        label: "Öffnen",
        onClick: () => void router.push(newRecipeUrl(saved.uuid, saved.name)),
      },
    });
  } else {
    // Kein Entwurf möglich (ohne Sitzung, Speicher voll): Ergebnis im Dialog
    toast("Rezept erkannt, im KI-Import öffnen.", "info", {
      action: { label: "Öffnen", onClick: () => void openDialog() },
    });
  }
});
</script>

<template>
  <span hidden></span>
</template>
