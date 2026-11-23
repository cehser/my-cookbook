/**
 * Hilfen für Overlays (`AppSheet`, `AppMenu`): Stapel offener Sheets,
 * Scroll-Sperre, Fokusfalle und die Wischschwelle. Ohne Vue, damit die
 * Logik ohne DOM-Gesten testbar ist (happy-dom kennt keine Touch-Gesten).
 */

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/** Fokussierbare Elemente in Dokumentreihenfolge (ohne `hidden`/`inert`). */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.closest("[hidden],[inert]"),
  );
}

/**
 * Fokusfalle: Tab am letzten bzw. Umschalt+Tab am ersten Element springt
 * ans andere Ende; Fokus außerhalb wird hereingeholt. Liefert `true`, wenn
 * der Fokus umgesetzt wurde (dann `preventDefault`).
 */
export function trapTab(root: HTMLElement, ev: KeyboardEvent): boolean {
  if (ev.key !== "Tab") return false;
  const items = focusableIn(root);
  if (!items.length) {
    root.focus();
    return true;
  }
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const active = document.activeElement;
  if (!active || !root.contains(active)) {
    (ev.shiftKey ? last : first).focus();
    return true;
  }
  if (ev.shiftKey && (active === first || active === root)) {
    last.focus();
    return true;
  }
  if (!ev.shiftKey && active === last) {
    first.focus();
    return true;
  }
  return false;
}

// --- Stapel: nur das oberste Overlay reagiert auf Escape und Tab ---------

const stack: symbol[] = [];

/** Legt das Overlay oben auf; liefert die Tiefe (1 = unterstes) für `z-index`. */
export function pushOverlay(id: symbol): number {
  stack.push(id);
  return stack.length;
}

export function removeOverlay(id: symbol): void {
  const i = stack.indexOf(id);
  if (i >= 0) stack.splice(i, 1);
}

export function isTopOverlay(id: symbol): boolean {
  return stack[stack.length - 1] === id;
}

// --- Scroll-Sperre mit Zähler (verschachtelte Overlays) -------------------
// `useScrollLock` aus VueUse taugt dafür nicht: Eine zweite Instanz auf
// `body` hebt beim Schließen die Sperre der ersten auf.

let locks = 0;
let savedOverflow = "";

export function lockScroll(): void {
  if (locks++ === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
}

export function unlockScroll(): void {
  if (locks === 0) return;
  if (--locks === 0) document.body.style.overflow = savedOverflow;
}

// --- Wischen nach unten ---------------------------------------------------

/** Mindestweg, ab dem ein langsamer Zug schließt (px). */
export const SWIPE_DISTANCE = 100;
/** Mindestweg für einen schnellen Wisch (px). */
export const SWIPE_MIN_FLICK = 30;
/** Geschwindigkeit, ab der ein kurzer Wisch schließt (px/ms). */
export const SWIPE_VELOCITY = 0.5;

/**
 * Schließt ein Zug nach unten das Sheet? `dy` Weg nach unten in px (negativ =
 * nach oben), `ms` Dauer des Zugs.
 */
export function swipeDismisses(dy: number, ms: number): boolean {
  if (dy >= SWIPE_DISTANCE) return true;
  if (dy < SWIPE_MIN_FLICK) return false;
  return dy / Math.max(ms, 1) >= SWIPE_VELOCITY;
}
