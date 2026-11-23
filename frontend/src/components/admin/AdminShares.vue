<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { useClipboard } from "@vueuse/core";
import { adminApi, type AdminShare } from "@/api/admin";
import { formatDate } from "@/js/formatDate";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { apiDetail } from "@/components/admin/apiDetail";

/** Grenzen wie im Backend (`max_share_days`). */
const MIN_DAYS = 1;
const MAX_DAYS = 365;

const shares = ref<AdminShare[]>([]);
const sharesLoading = ref(false);
const sharesError = ref<string | null>(null);

/** Gespeicherter Wert; das Feld zeigt `maxDaysInput`. */
const maxDays = ref<number | null>(null);
const maxDaysInput = ref<number | string>("");
const maxDaysSaving = ref(false);

const { copy } = useClipboard();
const { confirm } = useConfirm();
const { toast } = useToast();

const now = ref(Date.now());

function isExpired(s: AdminShare) {
  return !!s.expires_at && new Date(s.expires_at).getTime() < now.value;
}

function isExpiringSoon(s: AdminShare) {
  if (!s.expires_at) return false;
  const diff = new Date(s.expires_at).getTime() - now.value;
  return diff > 0 && diff < 3 * 24 * 60 * 60 * 1000;
}

const activeShares = computed(() =>
  shares.value.filter((s) => s.is_active && !isExpired(s)),
);
const inactiveShares = computed(() =>
  shares.value.filter((s) => !s.is_active || isExpired(s)),
);

onMounted(() => {
  void loadShares();
  void loadMaxDays();
});

async function loadShares() {
  sharesLoading.value = true;
  sharesError.value = null;
  try {
    shares.value = await adminApi.listShares();
    now.value = Date.now();
  } catch {
    sharesError.value = "Freigaben konnten nicht geladen werden.";
  } finally {
    sharesLoading.value = false;
  }
}

async function loadMaxDays() {
  try {
    const s = await adminApi.getSettings();
    maxDays.value = s.max_share_days;
    maxDaysInput.value = s.max_share_days;
  } catch {
    /* Feld bleibt leer und gesperrt */
  }
}

/** Sofort speichern; bei ungültiger Eingabe oder Fehler zurück auf den gespeicherten Wert. */
async function saveMaxDays() {
  const value = Number(maxDaysInput.value);
  const previous = maxDays.value;
  if (previous === null || value === previous) {
    maxDaysInput.value = previous ?? "";
    return;
  }
  if (!Number.isInteger(value) || value < MIN_DAYS || value > MAX_DAYS) {
    maxDaysInput.value = previous;
    toast(
      `Max. Laufzeit: ganze Zahl von ${MIN_DAYS} bis ${MAX_DAYS} Tagen.`,
      "danger",
    );
    return;
  }
  maxDaysSaving.value = true;
  try {
    // Nur dieses Feld: Modelle mitzuschicken löste deren Prüfung bei OpenAI aus
    const s = await adminApi.updateSettings({ max_share_days: value });
    maxDays.value = s.max_share_days;
    maxDaysInput.value = s.max_share_days;
    toast("Max. Laufzeit gespeichert", "success");
  } catch (e) {
    maxDaysInput.value = previous;
    toast(apiDetail(e, "Max. Laufzeit nicht gespeichert"), "danger");
  } finally {
    maxDaysSaving.value = false;
  }
}

function shareUrl(token: string) {
  return `${window.location.origin}/s/${token}`;
}

async function copyShareLink(s: AdminShare) {
  try {
    await copy(shareUrl(s.token));
    toast("Link kopiert", "success");
  } catch {
    toast("Link konnte nicht kopiert werden", "danger");
  }
}

async function revokeShare(share: AdminShare) {
  const ok = await confirm({
    title: `Link für „${share.recipe_name}“ widerrufen?`,
    text: "Wer den Link hat, kann das Rezept danach nicht mehr öffnen.",
    confirmLabel: "Widerrufen",
    cancelLabel: "Behalten",
    danger: true,
  });
  if (!ok) return;
  try {
    await adminApi.revokeShare(share.id);
    share.is_active = false;
    toast("Link widerrufen", "success");
  } catch (e) {
    toast(apiDetail(e, "Link nicht widerrufen"), "danger");
  }
}
</script>

<template>
  <div>
    <div class="admin-card mb-3">
      <label class="admin-row" for="admin-max-share-days">
        <span class="admin-row-main">
          <span class="admin-row-title">Max. Laufzeit</span>
          <span class="admin-row-sub"
            >Längste Gültigkeit neuer Links ({{ MIN_DAYS }}–{{
              MAX_DAYS
            }}
            Tage)</span
          >
        </span>
        <span class="admin-days">
          <input
            id="admin-max-share-days"
            v-model="maxDaysInput"
            type="number"
            inputmode="numeric"
            class="form-control"
            :min="MIN_DAYS"
            :max="MAX_DAYS"
            :disabled="maxDays === null || maxDaysSaving"
            @change="saveMaxDays"
          />
          <span>Tage</span>
        </span>
      </label>
    </div>

    <div v-if="sharesLoading" class="admin-hint">Lade Freigaben…</div>
    <div v-else-if="sharesError" class="admin-error">{{ sharesError }}</div>
    <template v-else>
      <h3 class="section-label">Aktiv</h3>
      <p v-if="!activeShares.length" class="admin-hint">
        Keine aktiven Freigaben.
      </p>
      <ul v-else class="admin-list admin-share-list">
        <li v-for="s in activeShares" :key="s.id" class="admin-card share-card">
          <div class="admin-row-title">{{ s.recipe_name }}</div>
          <div class="admin-row-sub">
            von {{ s.created_by_name }} ·
            {{
              s.expires_at ? `bis ${formatDate(s.expires_at)}` : "unbegrenzt"
            }}
            <span v-if="isExpiringSoon(s)" class="share-soon"
              >· läuft bald ab</span
            >
          </div>
          <div class="admin-actions">
            <button type="button" class="admin-btn" @click="copyShareLink(s)">
              <i class="bi bi-clipboard" aria-hidden="true"></i> Link kopieren
            </button>
            <button
              type="button"
              class="admin-btn admin-btn-danger"
              @click="revokeShare(s)"
            >
              <i class="bi bi-x-circle" aria-hidden="true"></i> Widerrufen
            </button>
          </div>
        </li>
      </ul>

      <details v-if="inactiveShares.length" class="share-inactive">
        <summary class="section-label">
          Abgelaufen oder widerrufen ({{ inactiveShares.length }})
        </summary>
        <ul class="admin-card admin-list">
          <li v-for="s in inactiveShares" :key="s.id" class="admin-row">
            <div class="admin-row-main">
              <div class="admin-row-title">{{ s.recipe_name }}</div>
              <div class="admin-row-sub">
                von {{ s.created_by_name }} ·
                {{
                  s.is_active
                    ? `abgelaufen ${formatDate(s.expires_at)}`
                    : "widerrufen"
                }}
              </div>
            </div>
          </li>
        </ul>
      </details>
    </template>
  </div>
</template>

<style scoped>
.admin-days {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
  color: var(--color-text-muted);
}

.admin-days input {
  width: 5.5rem;
  min-height: var(--action-btn-size);
}

.admin-share-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}

.share-card {
  padding: var(--space-3);
}

.share-soon {
  color: var(--color-warning-text);
}

.share-inactive summary {
  display: flex;
  align-items: center;
  min-height: var(--action-btn-size);
  cursor: pointer;
}

.share-inactive summary::before {
  content: "▸";
  margin-right: var(--space-2);
}

.share-inactive[open] summary::before {
  content: "▾";
}

.share-inactive summary::-webkit-details-marker {
  display: none;
}

.share-inactive summary {
  list-style: none;
}
</style>
