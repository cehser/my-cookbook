<script setup lang="ts">
import { inject, onBeforeUnmount } from "vue";
import { routerKey } from "vue-router";
import AppActionSheet from "@/components/common/AppActionSheet.vue";
import { useConfirmHost } from "@/composables/useConfirm";

// Globale Instanz für useConfirm (einmal in App.vue)
const { current, register, settle, cancelAll } = useConfirmHost();
onBeforeUnmount(register());

// Routenwechsel (auch Browser-Zurück, iOS-Zurückwischen) bricht offene
// Rückfragen ab: Sonst stünde das Sheet über der neuen Seite, und
// „Bestätigen“ führte den Handler der verlassenen Seite aus. `beforeEach`
// läuft nach den Leave-Guards; eine Rückfrage dort (U.5) ist dann beantwortet.
const router = inject(routerKey, null);
if (router) onBeforeUnmount(router.beforeEach(() => cancelAll()));
</script>

<template>
  <!-- Neuer Schlüssel je Rückfrage: das Sheet beginnt frisch (Fokus, Stapel) -->
  <AppActionSheet
    v-if="current"
    :key="current.id"
    :open="true"
    :title="current.options.title"
    :text="current.options.text"
    :actions="current.options.actions"
    :cancel-label="current.options.cancelLabel"
    @select="settle(current.id, $event)"
  />
</template>
