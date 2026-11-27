import { computed, nextTick, ref } from "vue";
import { onTestReset } from "@/js/testReset";

/**
 * Sichtbare Toasts (W.80): `useToast` meldet jeden Toast an (`trackToast`)
 * und mit dem Ausblenden wieder ab. Solange einer sichtbar ist, misst ein
 * `ResizeObserver` den Toast-Container von bootstrap-vue-next (samt dessen
 * Innenabstand `p-3`) und setzt die Höhe als `--toast-stack-height` an `body`.
 * Das FAB weicht damit nach oben aus (`HomeView`, über `toastsVisible`).
 * Eigenes Modul, damit Specs, die `useToast` mocken, es nicht mitmocken müssen.
 */

const CONTAINER = ".toast-container";
const VAR = "--toast-stack-height";

const count = ref(0);
let observer: ResizeObserver | null = null;

/** Mindestens ein Toast ist sichtbar. */
export const toastsVisible = computed(() => count.value > 0);

function measure(): void {
  const heights = Array.from(
    document.querySelectorAll<HTMLElement>(CONTAINER),
    (el) => el.offsetHeight,
  );
  document.body.style.setProperty(VAR, `${Math.max(0, ...heights)}px`);
}

/** Nach dem Rendern des Orchestrators: Container beobachten, sofort messen */
function observe(): void {
  if (count.value === 0) return;
  if (typeof ResizeObserver !== "undefined") {
    observer ??= new ResizeObserver(measure);
    observer.disconnect();
    for (const el of document.querySelectorAll(CONTAINER)) observer.observe(el);
  }
  measure();
}

function update(): void {
  if (count.value > 0) {
    void nextTick(observe);
    return;
  }
  observer?.disconnect();
  document.body.style.removeProperty(VAR);
}

let generation = 0;

/** Toast angezeigt; zählt, bis `closed` erfüllt (oder abgelehnt) ist. */
export function trackToast(closed: Promise<unknown>): void {
  const gen = generation;
  count.value++;
  update();
  const done = () => {
    if (gen !== generation) return;
    count.value--;
    update();
  };
  closed.then(done, done);
}

/** Für Specs: Toasts, die nie schließen (BApp ausgehängt), vergessen */
export function resetToastStack(): void {
  generation++;
  count.value = 0;
  update();
}
onTestReset(resetToastStack);
