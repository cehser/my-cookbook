/**
 * Kopfleiste beim Verlassen per Verlauf ausblenden (W.104, Versuch).
 *
 * Am iPhone (PWA) blitzt nach der Wischgeste Rezept → Startseite oben kurz
 * die braune Kopfleiste auf, obwohl sie seit ~385 ms nicht mehr im DOM ist
 * (Diagnose W.101). Annahme (nicht belegt): WebKit zeigt im ersten Frame nach
 * der Geste noch die eigene Compositing-Ebene der haftenden Kopfleiste.
 *
 * Stufe 1: Beim `popstate` (Router-History, synchron vor den Guards) die
 * `.view-header` der verlassenen Rezeptansicht sofort `visibility: hidden`.
 * Stufe 2 (Schalter im Diagnose-Abschnitt, Vorgabe aus): zusätzlich
 * `position: static`, also ohne eigene Ebene für das Haften.
 * Scheitert die Navigation, wird die Kopfleiste wieder sichtbar.
 */
import { onTestReset } from "./testReset";

/** Klasse für Stufe 1 (`visibility: hidden`, App.vue) */
export const HEADER_LEAVING_CLASS = "view-header-leaving";
/** Zusatzklasse für Stufe 2 (`position: static`, App.vue) */
export const HEADER_RELEASED_CLASS = "view-header-released";
/** localStorage-Schlüssel des Schalters für Stufe 2, gilt je Gerät */
export const HEADER_VARIANT_KEY = "my-cookbook-header-variant";

export type HeaderVariant = "stufe1" | "stufe2";

export interface HeaderHide {
  /** `performance.now()` beim Ausblenden */
  at: number;
  variant: HeaderVariant;
}

let lastHide: HeaderHide | null = null;

/** Aktive Variante auf diesem Gerät */
export function headerVariant(): HeaderVariant {
  try {
    return localStorage.getItem(HEADER_VARIANT_KEY) === "stufe2"
      ? "stufe2"
      : "stufe1";
  } catch {
    return "stufe1";
  }
}

/** Schalter im Profil (Diagnose): Stufe 2 an bzw. aus */
export function setHeaderVariant(variant: HeaderVariant): void {
  try {
    if (variant === "stufe2") localStorage.setItem(HEADER_VARIANT_KEY, variant);
    else localStorage.removeItem(HEADER_VARIANT_KEY);
  } catch {
    // ohne localStorage bleibt Stufe 1
  }
}

/** Letztes Ausblenden (für die Diagnose), sonst `null` */
export function lastHeaderHide(): HeaderHide | null {
  return lastHide;
}

/**
 * Kopfleiste sofort unsichtbar schalten. Der Aufrufer (Router) entscheidet,
 * dass die Rezeptansicht per Verlauf verlassen wird.
 */
export function hideLeavingHeader(): void {
  const header = document.querySelector(".view-header");
  if (!header) return;
  const variant = headerVariant();
  header.classList.add(HEADER_LEAVING_CLASS);
  if (variant === "stufe2") header.classList.add(HEADER_RELEASED_CLASS);
  lastHide = { at: performance.now(), variant };
}

/** Kopfleiste wieder sichtbar (gescheiterte Navigation, Ansicht bleibt) */
export function restoreHeader(): void {
  document
    .querySelectorAll(`.${HEADER_LEAVING_CLASS}`)
    .forEach((el) =>
      el.classList.remove(HEADER_LEAVING_CLASS, HEADER_RELEASED_CLASS),
    );
}

onTestReset(() => {
  lastHide = null;
});
