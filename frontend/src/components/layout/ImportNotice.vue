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
import {
  NavigationFailureType,
  isNavigationFailure,
  useRouter,
} from "vue-router";
import { useToast } from "@/composables/useToast";
import { useImportPages } from "@/composables/useImportPages";
import { useRecipeImport } from "@/composables/useRecipeImport";
import { newRecipeUrl } from "@/composables/useNewRecipe";

/** Anzeigedauer des Fehler-Toasts mit „Erneut versuchen“ */
const ERROR_TOAST_MS = 15_000;

const router = useRouter();
const { toast } = useToast();
const { background, dialogOpen, recognize } = useImportPages();
const { saveAsDraft } = useRecipeImport();

/** Startseite mit offenem Dialog (Ergebnis liegt dort, Entwurf ging nicht). */
async function openDialog() {
  // Erst navigieren: Beim Verlassen schließt HomeView den Dialog. Bleibt die
  // Navigation aus (Editor: „Weiter bearbeiten“), bleibt der Dialog zu, sonst
  // gälte er ohne Startseite als offen und die nächste Erkennung verschwände.
  // `duplicated` heißt: schon auf der Startseite, dort öffnen
  const failure = await router.push("/");
  if (
    isNavigationFailure(
      failure,
      NavigationFailureType.aborted | NavigationFailureType.cancelled,
    )
  ) {
    return;
  }
  dialogOpen.value = true;
}

watch(background, async (done) => {
  if (!done) return;
  background.value = null;
  if (!done.ok) {
    // Länger als die üblichen 5 s: Meldung lesen und erneut versuchen
    toast(done.message, "danger", {
      durationMs: ERROR_TOAST_MS,
      action: {
        label: "Erneut versuchen",
        onClick: () => void recognize(done.from),
      },
    });
    return;
  }
  // Ein unerwarteter Fehler beim Ablegen darf die Meldung nicht verschlucken
  const saved = await saveAsDraft().catch((e: unknown) => {
    console.warn("KI-Import nicht als Entwurf gesichert", e);
    return null;
  });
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
