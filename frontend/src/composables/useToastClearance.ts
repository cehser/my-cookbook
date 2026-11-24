import { getCurrentScope, onScopeDispose, toValue, watchEffect } from "vue";
import type { MaybeRefOrGetter } from "vue";

/** Was die Toasts frei lassen müssen: Bottom Nav bzw. FAB (darüber) */
export type ToastClearance = "nav" | "fab";

/**
 * Toasts über Bottom Nav bzw. FAB anheben (W.68): setzt, solange `active`
 * gilt, die Klasse `toasts-clear-<kind>` an `body`; die Regel in `App.vue`
 * gibt dem Toast-Container von bootstrap-vue-next damit einen Abstand nach
 * unten (`margin-bottom`; dessen `bottom-0`/`p-3` sind `!important`). Endet
 * mit dem Scope (Komponente ausgehängt) und entfernt die Klasse. Eigenes
 * Modul, damit Specs, die `useToast` mocken, es nicht mitmocken müssen.
 */
export function useToastClearance(
  kind: ToastClearance,
  active: MaybeRefOrGetter<boolean>,
): void {
  const cls = `toasts-clear-${kind}`;
  watchEffect(() => document.body.classList.toggle(cls, !!toValue(active)));
  if (getCurrentScope()) {
    onScopeDispose(() => document.body.classList.remove(cls));
  }
}
