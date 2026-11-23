<script setup lang="ts">
import { onBeforeUnmount } from "vue";
import AppActionSheet from "@/components/common/AppActionSheet.vue";
import { useConfirmHost } from "@/composables/useConfirm";

// Globale Instanz für useConfirm (einmal in App.vue)
const { current, register, settle } = useConfirmHost();
onBeforeUnmount(register());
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
