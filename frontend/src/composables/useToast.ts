import { h } from "vue";
import { useToast as useBootstrapToast } from "bootstrap-vue-next";
import { trackToast } from "@/composables/toastStack";

/**
 * Art des Toasts (W.84): Hinweis neutral (Vorgabe), Erfolg und Warnung
 * gedämpft, Fehler kräftig. Farben aus den Tokens über `app-toast-<art>` in
 * `bootstrap-theme.css`, nicht über die `variant` von bootstrap-vue-next:
 * Die setzt `text-bg-<variant>` mit `!important` und Bootstraps eigenen
 * Farben (Hinweis türkis).
 */
export type ToastVariant = "info" | "success" | "warning" | "danger";

/** Klassen am Toast; exportiert für Specs. */
export const toastClass = (variant: ToastVariant): string =>
  `app-toast app-toast-${variant}`;

// Anzeigedauer: bootstrap-vue-next 0.44 setzte sie selbst (5 s), ab 1.x
// zeigt create() ohne modelValue nichts an.
const TOAST_DURATION_MS = 5000;

/** Schmal (Phone): Toasts mittig, sonst unten rechts (W.80) */
const NARROW_QUERY = "(max-width: 767.98px)";

/**
 * Lage beim Anzeigen: Die Position von bootstrap-vue-next statt eigener
 * Regeln gegen dessen `!important`-Klassen (`start-50 translate-middle-x`
 * bzw. `end-0`). Ein bereits sichtbarer Toast wandert beim Drehen nicht mit.
 */
function toastPosition(): "bottom-center" | "bottom-end" {
  return window.matchMedia?.(NARROW_QUERY).matches
    ? "bottom-center"
    : "bottom-end";
}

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
    variant: ToastVariant = "info",
    options: ToastOptions = {},
  ): ToastHandle => {
    const { action, durationMs = TOAST_DURATION_MS, noHoverPause } = options;
    const toast = create({
      position: toastPosition(),
      body: message,
      toastClass: toastClass(variant),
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
    // Stapelhöhe für das Ausweichen des FAB (W.80)
    trackToast(closed);
    return { hide: () => toast.hide(), closed };
  };

  return {
    showToast,
    toast: showToast,
  };
}
