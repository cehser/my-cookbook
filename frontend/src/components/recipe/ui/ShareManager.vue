<script setup lang="ts">
import { ref, computed, watch, useId } from "vue";
import { sharesApi, shareUrl, type Share } from "@/api/shares";
import { useToast } from "@/composables/useToast";
import { useConfirm } from "@/composables/useConfirm";
import { useClipboard } from "@vueuse/core";
import { formatDateTime } from "@/js/formatDate";
import { revokeShareConfirmOptions } from "@/js/appendFeedback";
import AppSheet from "@/components/common/AppSheet.vue";

/**
 * Teilen (R-12): Links anlegen, senden und widerrufen. Nach „Erstellen“
 * öffnet sich das Teilen-Sheet des Systems (`navigator.share`), ohne die API
 * wird der Link kopiert. Widerrufen fragt nach.
 */
const props = defineProps<{
  show: boolean;
  recipeId: string;
  recipeName?: string;
}>();

defineEmits<{
  close: [];
}>();

const { toast } = useToast();
const { confirm } = useConfirm();
const { copy } = useClipboard();
const shares = ref<Share[]>([]);
const loading = ref(false);
const creating = ref(false);
const maxShareDays = ref(30);
const expiresInDays = ref(7);
const expiryId = useId();

/** Web Share API vorhanden (iOS/Android, einige Desktop-Browser) */
const canShare = typeof navigator !== "undefined" && "share" in navigator;

const expiryOptions = computed(() => {
  const max = maxShareDays.value;
  const options = [
    { value: 1, label: "1 Tag" },
    { value: 3, label: "3 Tage" },
    { value: 7, label: "7 Tage" },
    { value: 14, label: "14 Tage" },
    { value: 30, label: "30 Tage" },
    { value: 90, label: "90 Tage" },
    { value: 180, label: "180 Tage" },
    { value: 365, label: "365 Tage" },
  ];
  return options.filter((o) => o.value <= max);
});

function isExpiringSoon(iso: string): boolean {
  const diff = new Date(iso).getTime() - Date.now();
  return diff > 0 && diff < 3 * 24 * 60 * 60 * 1000; // < 3 Tage
}

async function loadConfig() {
  try {
    const config = await sharesApi.getConfig();
    maxShareDays.value = config.max_share_days;
    // Default to 7 days or max if lower
    expiresInDays.value = Math.min(7, config.max_share_days);
  } catch {
    /* fallback to defaults */
  }
}

async function loadShares() {
  loading.value = true;
  try {
    shares.value = await sharesApi.list(props.recipeId);
  } catch {
    toast("Links konnten nicht geladen werden", "danger");
  } finally {
    loading.value = false;
  }
}

async function createLink() {
  creating.value = true;
  let share: Share;
  try {
    share = await sharesApi.create(props.recipeId, expiresInDays.value);
    shares.value.unshift(share);
  } catch {
    toast("Link konnte nicht erstellt werden", "danger");
    return;
  } finally {
    creating.value = false;
  }
  await sendLink(share.token);
}

/** Teilen-Sheet des Systems, ohne Web Share API kopieren. */
async function sendLink(token: string) {
  if (!canShare) {
    await copyLink(token);
    return;
  }
  try {
    await navigator.share({
      url: shareUrl(token),
      title: props.recipeName || "Rezept",
    });
  } catch (e) {
    // Abgebrochen: nichts zu melden
    if (e instanceof DOMException && e.name === "AbortError") return;
    // Ohne Nutzergeste (Safari nach `await`) bleibt der Knopf am Link
    toast("Link erstellt. Zum Senden auf „Teilen“ am Link tippen.", "info");
  }
}

async function copyLink(token: string) {
  try {
    await copy(shareUrl(token));
    toast("Link kopiert", "success");
  } catch {
    toast("Kopieren fehlgeschlagen", "danger");
  }
}

async function revokeLink(shareId: string) {
  if (!(await confirm(revokeShareConfirmOptions(props.recipeName)))) return;
  try {
    await sharesApi.revoke(shareId);
    shares.value = shares.value.filter((s) => s.id !== shareId);
    toast("Link widerrufen", "success");
  } catch {
    toast("Widerrufen fehlgeschlagen", "danger");
  }
}

watch(
  () => props.show,
  (val) => {
    if (val) {
      loadConfig();
      loadShares();
    }
  },
);
</script>

<template>
  <AppSheet
    :open="show"
    title="Teilen"
    icon="bi-share"
    @update:open="!$event && $emit('close')"
  >
    <div>
      <!-- Neuen Link erstellen -->
      <div class="share-create mb-3">
        <label :for="expiryId" class="form-label">Link gültig für</label>
        <div class="d-flex gap-2">
          <select
            :id="expiryId"
            v-model.number="expiresInDays"
            class="form-select share-target"
          >
            <option
              v-for="opt in expiryOptions"
              :key="opt.value"
              :value="opt.value"
            >
              {{ opt.label }}
            </option>
          </select>
          <button
            type="button"
            class="btn btn-primary share-target text-nowrap"
            :disabled="creating"
            @click="createLink"
          >
            <i class="bi bi-plus-circle" aria-hidden="true"></i> Erstellen
          </button>
        </div>
        <p class="share-hint">
          Wer den Link hat, kann das Rezept ohne Anmeldung ansehen.
        </p>
      </div>

      <!-- Lade-Spinner -->
      <div v-if="loading" class="text-center py-4">
        <div class="spinner-border spinner-border-sm" role="status">
          <span class="visually-hidden">Laden...</span>
        </div>
      </div>

      <!-- Keine Links -->
      <p v-else-if="!shares.length" class="text-muted text-center py-3">
        Noch keine Links vorhanden.
      </p>

      <!-- Link-Liste -->
      <ul v-else class="share-list" aria-label="Links">
        <li v-for="share in shares" :key="share.id" class="share-item">
          <code class="user-select-all text-break">{{
            shareUrl(share.token)
          }}</code>
          <div class="share-meta">
            Erstellt: {{ formatDateTime(share.created_at) }}
          </div>
          <div
            v-if="share.expires_at"
            class="share-meta"
            :class="{ 'text-warning': isExpiringSoon(share.expires_at) }"
          >
            <i class="bi bi-clock" aria-hidden="true"></i> Läuft ab:
            {{ formatDateTime(share.expires_at) }}
          </div>
          <div class="share-actions">
            <button
              v-if="canShare"
              type="button"
              class="btn btn-outline-primary share-target"
              @click="sendLink(share.token)"
            >
              <i class="bi bi-box-arrow-up" aria-hidden="true"></i> Teilen
            </button>
            <button
              type="button"
              class="btn btn-outline-secondary share-target"
              @click="copyLink(share.token)"
            >
              <i class="bi bi-clipboard" aria-hidden="true"></i> Kopieren
            </button>
            <button
              type="button"
              class="btn btn-outline-danger share-target ms-auto"
              @click="revokeLink(share.id)"
            >
              <i class="bi bi-x-circle" aria-hidden="true"></i> Widerrufen
            </button>
          </div>
        </li>
      </ul>
    </div>
  </AppSheet>
</template>

<style scoped>
/* Ziele 44 pt (R-12) */
.share-target {
  min-height: var(--action-btn-size);
}

.share-hint {
  margin: var(--space-2) 0 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.share-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.share-item {
  padding: var(--space-3) 0;
  border-top: 1px solid var(--color-divider);
}

.share-meta {
  margin-top: var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.share-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-2);
}
</style>
