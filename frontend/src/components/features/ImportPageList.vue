<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useMediaQuery } from "@vueuse/core";
import Sortable from "sortablejs";
import type { ImportPage } from "@/composables/useImportPages";

/**
 * Seiten des Foto-Imports in Lesereihenfolge. Umsortieren per ◀▶ je Seite
 * (immer, auch per Tastatur) und ab Tablet-Breite zusätzlich per Ziehen.
 */
const props = defineProps<{
  pages: ImportPage[];
  disabled?: boolean;
}>();

const emit = defineEmits<{
  remove: [id: number];
  /** Seite `id` an Position `to` (0-basiert) verschieben. */
  move: [id: number, to: number];
}>();

const list = ref<HTMLOListElement>();
const canDrag = useMediaQuery("(min-width: 768px)");
let sortable: Sortable | null = null;

function destroySortable() {
  sortable?.destroy();
  sortable = null;
}

watch(
  [list, canDrag],
  ([el, drag]) => {
    destroySortable();
    if (!el || !drag) return;
    sortable = Sortable.create(el, {
      // Gleich gesperrt anlegen: Der disabled-Watcher lief schon, als es noch kein Sortable gab
      disabled: !!props.disabled,
      animation: 150,
      filter: "button",
      preventOnFilter: false,
      onUpdate(evt) {
        // DOM zurücksetzen, Vue rendert die neue Reihenfolge selbst
        const { item, from, oldIndex, newIndex } = evt;
        from.removeChild(item);
        from.insertBefore(item, from.children[oldIndex!] || null);
        const page = props.pages[oldIndex!];
        if (page) emit("move", page.id, newIndex!);
      },
    });
  },
  { immediate: true },
);

watch(
  () => props.disabled,
  (value) => sortable?.option("disabled", !!value),
  { immediate: true },
);

onBeforeUnmount(destroySortable);

/** ◀▶: verschieben, den Fokus beim selben Knopf der Seite halten. */
async function shift(id: number, index: number, delta: -1 | 1) {
  emit("move", id, index + delta);
  await nextTick();
  const item = list.value?.querySelector<HTMLElement>(`[data-page="${id}"]`);
  const own = item?.querySelector<HTMLButtonElement>(
    delta < 0 ? ".page-prev" : ".page-next",
  );
  const other = item?.querySelector<HTMLButtonElement>(
    delta < 0 ? ".page-next" : ".page-prev",
  );
  (own && !own.disabled ? own : other)?.focus();
}
</script>

<template>
  <ol ref="list" class="page-list">
    <li
      v-for="(page, index) in pages"
      :key="page.id"
      :data-page="page.id"
      class="page-item"
    >
      <img :src="page.url" :alt="`Seite ${index + 1}`" class="page-thumb" />
      <span class="page-number">{{ index + 1 }}</span>
      <div class="page-actions">
        <BButton
          size="sm"
          variant="outline-secondary"
          class="page-prev"
          :disabled="disabled || index === 0"
          :aria-label="`Seite ${index + 1} nach vorn`"
          @click="shift(page.id, index, -1)"
        >
          <i class="bi bi-chevron-left" aria-hidden="true"></i>
        </BButton>
        <BButton
          size="sm"
          variant="danger"
          class="page-remove"
          :disabled="disabled"
          :aria-label="`Seite ${index + 1} entfernen`"
          @click="emit('remove', page.id)"
        >
          <i class="bi bi-trash" aria-hidden="true"></i>
        </BButton>
        <BButton
          size="sm"
          variant="outline-secondary"
          class="page-next"
          :disabled="disabled || index === pages.length - 1"
          :aria-label="`Seite ${index + 1} nach hinten`"
          @click="shift(page.id, index, 1)"
        >
          <i class="bi bi-chevron-right" aria-hidden="true"></i>
        </BButton>
      </div>
    </li>
  </ol>
</template>

<style scoped>
.page-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.page-item {
  position: relative;
  width: 110px;
}

.page-thumb {
  display: block;
  width: 110px;
  height: 140px;
  object-fit: cover;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.page-number {
  position: absolute;
  top: 4px;
  left: 4px;
  min-width: 1.5rem;
  padding: 0 0.4rem;
  border-radius: var(--radius-md);
  background: var(--color-image-label);
  color: var(--color-text-on-image);
  text-align: center;
  font-size: 0.85rem;
}

.page-actions {
  display: flex;
  justify-content: space-between;
  gap: 2px;
  margin-top: var(--space-1);
}

.page-actions .btn {
  flex: 1;
  min-height: 36px;
  padding: 0;
}

/* Platzhalter beim Ziehen (Sortable setzt die Klasse am Element selbst) */
.page-item.sortable-ghost {
  opacity: 0.4;
}

@media (min-width: 768px) {
  .page-thumb {
    cursor: grab;
  }
}
</style>
