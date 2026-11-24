<script setup lang="ts">
import { ref, computed, watch, useId, nextTick } from "vue";
import { sharesApi, shareUrl, type Share } from "@/api/shares";
import { useToast } from "@/composables/useToast";
import { useConfirm } from "@/composables/useConfirm";
import { useClipboard } from "@vueuse/core";
import { formatDateTime } from "@/js/formatDate";
import { revokeShareConfirmOptions } from "@/js/appendFeedback";
import AppSheet from "@/components/common/AppSheet.vue";

/**
 * Teilen (R-12): Links anlegen, senden und widerrufen. Der neue Link steht
 * oben mit hervorgehobenem „Teilen“ (`navigator.share`) bzw. ohne die API
 * „Kopieren“. Widerrufen fragt nach.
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

/**
 * Legt einen Link an und hebt ihn hervor. Gesendet wird bewusst nicht
 * automatisch: Nach dem `await` auf die API ist die Nutzergeste in
 * iOS-Safari verbraucht, `navigator.share` und die Zwischenablage scheitern
 * dann (NotAllowedError). Der hervorgehobene Knopf am neuen Link ist eine
 * eigene Geste.
 */
async function createLink() {
  if (creating.value) return; // Doppeltipp legt keinen zweiten Link an
  creating.value = true;
  try {
    const share = await sharesApi.create(props.recipeId, expiresInDays.value);
    shares.value.unshift(share);
    // Hinweis am Link statt Toast: Der Toast läge über dem Knopf
    freshId.value = share.id;
    await nextTick();
    listEl.value
      ?.querySelector<HTMLButtonElement>("[data-fresh-action]")
      ?.focus();
  } catch {
    toast("Link konnte nicht erstellt werden", "danger");
  } finally {
    creating.value = false;
  }
}

/** Zuletzt erstellter Link: Knopf „Teilen“ bzw. „Kopieren“ hervorgehoben */
const freshId = ref<string | null>(null);
const listEl = ref<HTMLElement | null>(null);

/** Teilen-Sheet des Systems; nur aus einem Tipp auf den Knopf am Link. */
async function sendLink(token: string) {
  try {
    await navigator.share({
      url: shareUrl(token),
      title: props.recipeName || "Rezept",
    });
  } catch (e) {
    // Abgebrochen: nichts zu melden
    if (e instanceof DOMException && e.name === "AbortError") return;
    toast("Teilen nicht möglich. Link stattdessen kopieren.", "warning");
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
      freshId.value = null;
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
      <ul v-else ref="listEl" class="share-list" aria-label="Links">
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
            :class="{ 'share-expiring': isExpiringSoon(share.expires_at) }"
          >
            <i class="bi bi-clock" aria-hidden="true"></i> Läuft ab:
            {{ formatDateTime(share.expires_at) }}
          </div>
          <p v-if="share.id === freshId" class="share-fresh" role="status">
            Link erstellt. Zum Weitergeben auf „{{
              canShare ? "Teilen" : "Kopieren"
            }}“ tippen.
          </p>
          <div class="share-actions">
            <button
              v-if="canShare"
              type="button"
              class="btn share-target"
              :class="
                share.id === freshId ? 'btn-primary' : 'btn-outline-primary'
              "
              :data-fresh-action="share.id === freshId || undefined"
              @click="sendLink(share.token)"
            >
              <i class="bi bi-box-arrow-up" aria-hidden="true"></i> Teilen
            </button>
            <button
              type="button"
              class="btn share-target"
              :class="
                share.id === freshId && !canShare
                  ? 'btn-primary'
                  : 'btn-outline-secondary'
              "
              :data-fresh-action="
                (share.id === freshId && !canShare) || undefined
              "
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

/* Läuft bald ab: Hinweis-Schrift wie in der Verwaltung */
.share-meta.share-expiring {
  color: var(--color-warning-text);
}

.share-fresh {
  margin: var(--space-2) 0 0;
  font-weight: var(--font-weight-medium);
  color: var(--color-primary);
}

.share-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-2);
}
</style>
