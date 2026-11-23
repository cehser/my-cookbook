import { computed, shallowRef } from "vue";

/**
 * Rückfragen als Promise statt `window.confirm`. Eine Instanz app-weit:
 * `AppConfirmHost` in `App.vue` zeigt die jeweils erste offene Rückfrage als
 * Action-Sheet; weitere warten in der Reihe. Ein Routenwechsel bricht alle
 * offenen Rückfragen ab (`null`/`false`): Die Aktion gehörte zur verlassenen
 * Seite.
 *
 * ```ts
 * const { confirm, choose } = useConfirm();
 * if (!(await confirm({ title: "Rezept „X“ löschen?", confirmLabel: "Löschen",
 *   cancelLabel: "Behalten", danger: true }))) return;
 * const key = await choose({ title: "…", actions: [...], cancelLabel: "Weiter bearbeiten" });
 * ```
 */

export interface SheetAction<K extends string = string> {
  key: K;
  label: string;
  /** `danger` rot, `primary` hervorgehoben, sonst neutral */
  variant?: "primary" | "danger" | "default";
}

export interface ChoiceOptions<K extends string = string> {
  title: string;
  text?: string;
  actions: SheetAction<K>[];
  /** Vorgabe „Abbrechen“ */
  cancelLabel?: string;
}

export interface ConfirmOptions {
  title: string;
  text?: string;
  /** Verb der Aktion, z. B. „Löschen“ */
  confirmLabel: string;
  /** Vorgabe „Abbrechen“ */
  cancelLabel?: string;
  /** Rot statt hervorgehoben */
  danger?: boolean;
}

export interface ConfirmRequest {
  id: number;
  options: ChoiceOptions;
  resolve: (key: string | null) => void;
}

const queue = shallowRef<ConfirmRequest[]>([]);
let nextId = 1;
let hosts = 0;

function enqueue<K extends string>(
  options: ChoiceOptions<K>,
): Promise<K | null> {
  if (hosts === 0) {
    // Ohne Host bliebe das Promise ewig offen; sicherer Ausgang: nichts tun
    console.error("useConfirm: kein AppConfirmHost gemountet");
    return Promise.resolve(null);
  }
  return new Promise<K | null>((resolve) => {
    queue.value = [
      ...queue.value,
      {
        id: nextId++,
        options,
        resolve: resolve as (key: string | null) => void,
      },
    ];
  });
}

function confirmOptions(options: ConfirmOptions): ChoiceOptions<"confirm"> {
  return {
    title: options.title,
    text: options.text,
    actions: [
      {
        key: "confirm",
        label: options.confirmLabel,
        variant: options.danger ? "danger" : "primary",
      },
    ],
    cancelLabel: options.cancelLabel,
  };
}

/**
 * Je Aufrufer (Komponente) eine Instanz. Solange dessen Rückfrage offen ist,
 * liefert ein weiterer Aufruf sofort `null`/`false` und reiht nichts ein:
 * Ein Doppeltipp löst die Aktion nicht zweimal aus (`window.confirm`
 * blockierte das von selbst).
 */
export function useConfirm() {
  let open = false;

  async function choose<K extends string>(
    options: ChoiceOptions<K>,
  ): Promise<K | null> {
    if (open) return null;
    open = true;
    try {
      return await enqueue(options);
    } finally {
      open = false;
    }
  }

  async function confirm(options: ConfirmOptions): Promise<boolean> {
    return (await choose(confirmOptions(options))) === "confirm";
  }

  return { confirm, choose };
}
/** Nur für `AppConfirmHost`: aktuelle Rückfrage und Antwort darauf. */
export function useConfirmHost() {
  const current = computed(() => queue.value[0] ?? null);

  function register(): () => void {
    hosts++;
    return () => {
      hosts--;
      // Abgebauter Host: offene Rückfragen als abgebrochen beenden
      if (hosts === 0) cancelAll();
    };
  }

  /** Alle offenen und wartenden Rückfragen als abgebrochen beenden. */
  function cancelAll() {
    const pending = queue.value;
    queue.value = [];
    pending.forEach((r) => r.resolve(null));
  }

  function settle(id: number, key: string | null) {
    const request = queue.value.find((r) => r.id === id);
    if (!request) return;
    queue.value = queue.value.filter((r) => r.id !== id);
    request.resolve(key);
  }

  return { current, register, settle, cancelAll };
}
