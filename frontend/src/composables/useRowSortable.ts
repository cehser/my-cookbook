import { onBeforeUnmount, watch, type Ref } from "vue";
import Sortable from "sortablejs";

interface RowSortableOptions {
  /** Griff, Vorgabe `.drag-handle` */
  handle?: string;
  /** Gruppe: Einträge lassen sich zwischen Listen derselben Gruppe ziehen */
  group?: string;
  /** Verschoben innerhalb der Liste (lokale Indizes) */
  onReorder: (oldLocalIdx: number, newLocalIdx: number) => void;
  /** Aus einer anderen Liste hereingezogen (`data-original-index` der Zeile) */
  onAdd?: (originalIndex: number, newLocalIdx: number) => void;
}

/**
 * Ziehen am Griff (Zeilen: sichtbar nur ab 768 px, D6; Abschnitte).
 * SortableJS verschiebt das DOM selbst; das wird sofort zurückgenommen, Vue
 * rendert die Liste aus den Daten neu. Folgt dem Element: Erscheint die Liste
 * erst später (`v-if`), entsteht Sortable dann.
 */
export function useRowSortable(
  list: Ref<HTMLElement | undefined>,
  options: RowSortableOptions,
) {
  let sortable: Sortable | null = null;

  function destroy() {
    sortable?.destroy();
    sortable = null;
  }

  watch(
    list,
    (el) => {
      destroy();
      if (!el) return;
      sortable = Sortable.create(el, {
        group: options.group,
        handle: options.handle ?? ".drag-handle",
        animation: 150,
        ghostClass: "sortable-ghost",
        dragClass: "sortable-drag",
        onUpdate(evt) {
          const { item, from, oldIndex } = evt;
          from.removeChild(item);
          from.insertBefore(item, from.children[oldIndex!] || null);
          options.onReorder(evt.oldIndex!, evt.newIndex!);
        },
        onAdd(evt) {
          const origIdx = parseInt(evt.item.dataset.originalIndex!);
          evt.from.insertBefore(
            evt.item,
            evt.from.children[evt.oldIndex!] || null,
          );
          options.onAdd?.(origIdx, evt.newIndex!);
        },
      });
    },
    { flush: "post", immediate: true },
  );

  onBeforeUnmount(destroy);
}
