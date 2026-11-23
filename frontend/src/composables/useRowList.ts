import { nextTick, type Ref } from "vue";

/**
 * Hilfen für eine Zeilenliste im Editor (Zutaten, Schritte):
 * - `rowKey`: stabiler Schlüssel je Eintrag (Objektidentität), damit Zustand
 *   und Fokus beim Verschieben, Löschen und Wiederherstellen mit der Zeile
 *   gehen statt an der Position zu bleiben. Zeilen ändern ihren Eintrag
 *   deshalb an Ort und Stelle; Rückgängig/Entwurf ersetzen das ganze Rezept,
 *   dann entstehen die Zeilen neu.
 * - `focusField`: Feld `[data-field=…]` der n-ten Zeile fokussieren (−1 =
 *   letzte), nach dem nächsten Rendern; für „Weiter“ und neue Zeilen (4.2).
 */
export function useRowList(list: Ref<HTMLElement | undefined>) {
  const keys = new WeakMap<object, number>();
  let next = 0;

  function rowKey(item: object): number {
    let key = keys.get(item);
    if (key === undefined) {
      key = ++next;
      keys.set(item, key);
    }
    return key;
  }

  async function focusField(index: number, field: string) {
    await nextTick();
    const fields = list.value?.querySelectorAll<HTMLElement>(
      `[data-field="${field}"]`,
    );
    if (!fields?.length) return;
    fields[index < 0 ? fields.length + index : index]?.focus();
  }

  return { rowKey, focusField };
}
