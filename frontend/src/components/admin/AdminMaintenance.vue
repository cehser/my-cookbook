<script setup lang="ts">
import { onMounted, ref } from "vue";
import { adminApi } from "@/api/admin";
import { useConfirm } from "@/composables/useConfirm";
import { useRecipeStore } from "@/store/recipeStore";

// Jede Aktion fragt vorher nach und zeigt ihr Ergebnis am Eintrag (Konzept 4).

const store = useRecipeStore();
const { confirm } = useConfirm();

/** Rezepte mit nur verlinktem Bild; `null` = unbekannt (Laden gescheitert). */
const externalCount = ref<number | null>(null);
const countLoading = ref(true);

const migrateRunning = ref(false);
const migrateResult = ref<string | null>(null);
const cleanupRunning = ref(false);
const cleanupResult = ref<string | null>(null);

onMounted(loadCount);

async function loadCount() {
  countLoading.value = true;
  try {
    externalCount.value = (await adminApi.countExternalImages()).count;
  } catch {
    externalCount.value = null;
  } finally {
    countLoading.value = false;
  }
}

function errorText(e: unknown) {
  return (e as Error).message || "Fehler";
}

async function migrateImages() {
  const n = externalCount.value ?? 0;
  const ok = await confirm({
    title: `Bilder von ${n} ${n === 1 ? "Rezept" : "Rezepten"} übernehmen?`,
    text: "Lädt jedes verlinkte Bild herunter und speichert es am Rezept. Kann einige Minuten dauern; nicht erreichbare Bilder bleiben verlinkt.",
    confirmLabel: "Übernehmen",
    cancelLabel: "Nicht jetzt",
  });
  if (!ok) return;
  migrateRunning.value = true;
  migrateResult.value = null;
  try {
    const r = await adminApi.migrateImages();
    migrateResult.value =
      `${r.migrated} übernommen` +
      (r.failed ? `, ${r.failed} nicht erreichbar.` : ".");
    void store.loadRecipesFromApi();
  } catch (e) {
    migrateResult.value = "Fehlgeschlagen: " + errorText(e);
  } finally {
    migrateRunning.value = false;
    await loadCount();
  }
}

async function cleanupImages() {
  const ok = await confirm({
    title: "Verwaiste Bilder bereinigen?",
    text: "Entfernt Bild-Einträge, deren Dateien fehlen, und veraltete Bild-Verweise in Rezepten. Das lässt sich nicht rückgängig machen.",
    confirmLabel: "Bereinigen",
    cancelLabel: "Nicht bereinigen",
    danger: true,
  });
  if (!ok) return;
  cleanupRunning.value = true;
  cleanupResult.value = null;
  try {
    const removed = await adminApi.cleanupImages();
    const stripped = await adminApi.stripImageIds();
    const parts: string[] = [];
    if (removed.removed > 0) {
      parts.push(`${removed.removed} verwaiste Bild-Einträge entfernt`);
    }
    if (stripped.cleaned > 0) {
      parts.push(`${stripped.cleaned} Rezepte mit veraltetem Bild-Verweis`);
    }
    cleanupResult.value = parts.length
      ? parts.join(", ") + "."
      : "Nichts zu bereinigen.";
    if (parts.length) void store.loadRecipesFromApi();
  } catch (e) {
    cleanupResult.value = "Fehlgeschlagen: " + errorText(e);
  } finally {
    cleanupRunning.value = false;
  }
}
</script>

<template>
  <ul class="admin-card admin-list">
    <li class="admin-row admin-row-stack">
      <div class="admin-row-main">
        <div class="admin-row-title">Verlinkte Bilder</div>
        <div class="admin-row-sub" data-testid="external-count">
          <template v-if="countLoading">Zähle …</template>
          <template v-else-if="externalCount === null"
            >Anzahl nicht verfügbar.</template
          >
          <template v-else-if="externalCount === 0"
            >Alle Bilder liegen auf dem Server.</template
          >
          <template v-else
            >{{ externalCount }}
            {{ externalCount === 1 ? "Rezept zeigt" : "Rezepte zeigen" }}
            ein Bild nur per Link.</template
          >
        </div>
        <div
          v-if="migrateResult"
          class="admin-result"
          role="status"
          data-testid="migrate-result"
        >
          {{ migrateResult }}
        </div>
      </div>
      <button
        v-if="externalCount"
        type="button"
        class="admin-btn"
        :disabled="migrateRunning"
        @click="migrateImages"
      >
        <span
          v-if="migrateRunning"
          class="spinner-border spinner-border-sm"
          aria-hidden="true"
        ></span>
        <i v-else class="bi bi-images" aria-hidden="true"></i>
        Bilder übernehmen
      </button>
    </li>
    <li class="admin-row admin-row-stack">
      <div class="admin-row-main">
        <div class="admin-row-title">Verwaiste Bilder bereinigen</div>
        <div class="admin-row-sub">
          Entfernt Bild-Einträge ohne Datei und veraltete Verweise.
        </div>
        <div
          v-if="cleanupResult"
          class="admin-result"
          role="status"
          data-testid="cleanup-result"
        >
          {{ cleanupResult }}
        </div>
      </div>
      <button
        type="button"
        class="admin-btn admin-btn-danger"
        :disabled="cleanupRunning"
        @click="cleanupImages"
      >
        <span
          v-if="cleanupRunning"
          class="spinner-border spinner-border-sm"
          aria-hidden="true"
        ></span>
        <i v-else class="bi bi-trash3" aria-hidden="true"></i>
        Bereinigen
      </button>
    </li>
  </ul>
</template>
