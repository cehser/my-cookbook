<script setup lang="ts">
// Meldet das Ergebnis der Übertragung vorgemerkter Rezepte, abgelehnte
// verzögerte Löschungen (U.18) und verworfene Foto-Uploads (7.1) als Toast. Liegt innerhalb von <BApp>, weil
// useToast den Orchestrator von BApp braucht.
import { watch } from "vue";
import { useRecipeStore } from "@/store/recipeStore";
import { useToast } from "@/composables/useToast";
import { deleteFailedMessage, transferToasts } from "@/js/appendFeedback";

const store = useRecipeStore();
const { toast } = useToast();

watch(
  () => store.transferReport,
  (report) => {
    if (!report) return;
    for (const { message, variant } of transferToasts(report)) {
      toast(message, variant);
    }
  },
);

// Fotos, deren Upload der Server ablehnte (Rezept fehlt, 4xx): verworfen
watch(
  () => store.imageUploadReport,
  (report) => {
    if (!report?.dropped) return;
    const n = report.dropped;
    toast(
      n === 1
        ? "Foto eines Rezepts konnte nicht übertragen werden und wurde verworfen."
        : `Fotos von ${n} Rezepten konnten nicht übertragen werden und wurden verworfen.`,
      "warning",
    );
  },
);

// Das Rezept ist wieder in der Liste; der Toast sagt, warum
watch(
  () => store.deleteRejected,
  (rejected) => {
    if (!rejected) return;
    toast(deleteFailedMessage(rejected.error, rejected.recipe_name), "danger");
  },
);
</script>

<template>
  <span hidden></span>
</template>
