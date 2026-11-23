import { h } from "vue";
import { useToast as useBootstrapToast } from "bootstrap-vue-next";
import type { ColorVariant } from "bootstrap-vue-next";

// Anzeigedauer: bootstrap-vue-next 0.44 setzte sie selbst (5 s), ab 1.x
// zeigt create() ohne modelValue nichts an.
const TOAST_DURATION_MS = 5000;

/** Knopf im Toast, z. B. „Rückgängig“; schließt den Toast nach dem Klick. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  action?: ToastAction;
  /** Anzeigedauer in ms (Vorgabe 5 s) */
  durationMs?: number;
  /**
   * Countdown beim Überfahren mit der Maus nicht anhalten: für Toasts, deren
   * Knopf an eine feste Frist gebunden ist (Rückgängig beim Löschen, U.18)
   */
  noHoverPause?: boolean;
}

/** Laufender Toast: vorzeitig schließen, Ende abwarten */
export interface ToastHandle {
  hide: () => void;
  /** erfüllt, sobald der Toast ausgeblendet ist */
  closed: Promise<void>;
}

export function useToast() {
  const { create } = useBootstrapToast();

  const showToast = (
    message: string,
    variant: ColorVariant = "primary",
    options: ToastOptions = {},
  ): ToastHandle => {
    const { action, durationMs = TOAST_DURATION_MS, noHoverPause } = options;
    const toast = create({
      position: "bottom-end",
      body: message,
      variant,
      solid: true,
      modelValue: durationMs,
      noHoverPause,
      slots: action
        ? {
            default: ({ hide }) =>
              h("div", { class: "toast-with-action" }, [
                h("span", message),
                h(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-sm btn-light toast-action",
                    onClick: () => {
                      action.onClick();
                      hide?.();
                    },
                  },
                  action.label,
                ),
              ]),
          }
        : undefined,
    });
    // show() endet mit dem Ausblenden; danach aus dem Orchestrator entfernen,
    // sonst sammeln sich ausgeblendete Toasts im Store
    const closed = toast.show().then(() => toast.destroy());
    return { hide: () => toast.hide(), closed };
  };

  return {
    showToast,
    toast: showToast,
  };
}
