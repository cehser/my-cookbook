/**
 * Gerätediagnose für Seitenwechsel (W.101). Zeichnet je Navigation
 * (`popstate` bzw. Router-Wechsel) Zeitpunkte und die ersten Frames auf:
 * Scrollposition, Ansicht im DOM, Lage der Kopfleiste `.view-header` und der
 * ersten `section-label`, `history.scrollRestoration`. Dazu einmalig Safe
 * Area, Viewport und Anzeigemodus. Zweck: brauner Balken nach der
 * Wischgeste und Randzone oben am iPhone belegen.
 *
 * Nur im Speicher (Ringpuffer der letzten Navigationen), nichts an den
 * Server. Keine Personendaten: Routen-Namen und IDs, keine Pfade (Slug =
 * Rezepttitel), keine Inhalte. Läuft nur nach `startDiagnostics`
 * (Schalter in `diagnosticsSwitch.ts`); `getBoundingClientRect` erzwingt
 * Layout, die Frame-Schleife endet nach `FRAME_COUNT` Bildern.
 */
import { shallowRef, triggerRef } from "vue";
import type { RouteLocationNormalized, Router } from "vue-router";
import { onTestReset } from "./testReset";
import {
  HEADER_LEAVING_CLASS,
  headerVariant,
  lastHeaderHide,
} from "./leaveHeader";

/** Navigationen im Ringpuffer */
export const MAX_RECORDS = 5;
/** Frames je Anstoß (popstate, Router-Wechsel, neue Ansicht) */
export const FRAME_COUNT = 10;
/** Ereignisse so lange nach dem Anstoß gehören noch zur selben Navigation */
const ATTACH_WINDOW_MS = 2000;

export interface Box {
  top: number;
  bottom: number;
  /** im Viewport sichtbar (Höhe > 0, schneidet den Viewport) */
  visible: boolean;
  /** per Klasse ausgeblendet (W.104), nur wenn gesetzt */
  hidden?: true;
}

/** Ausblenden der Kopfleiste beim Rückweg (W.104) */
export interface HeaderHideInfo {
  /** aktive Variante (`stufe1`, `stufe2`) */
  variant: string;
  /** ms nach Auslösung des `popstate`, `null` = nicht ausgeblendet */
  t: number | null;
}

export interface DiagEvent {
  /** ms seit dem Anstoß der Navigation */
  t: number;
  /** popstate, afterEach, view, frame, pageshow, visibilitychange */
  e: string;
  /** Zusatz, z. B. Frame-Nummer, `persisted`, Sichtbarkeit */
  d?: string;
  scrollY: number;
  /** `id` der Ansicht in `.app-shell`, mehrere mit `+` */
  view: string | null;
  /** `.view-header` im DOM: Lage, sonst `null` */
  header: Box | null;
  /** erste `section-label` in `.app-shell`: Oberkante, sonst `null` */
  label: number | null;
  restoration: string;
}

export interface NavRecord {
  /** Uhrzeit des Anstoßes (ISO) */
  at: string;
  trigger: string;
  from?: string;
  to?: string;
  /** nur bei `popstate`: hat W.104 die Kopfleiste ausgeblendet? */
  headerHide?: HeaderHideInfo;
  events: DiagEvent[];
}

export interface DiagEnv {
  safeTop: number;
  safeBottom: number;
  bodyPaddingTop: string;
  innerWidth: number;
  innerHeight: number;
  visualViewport: {
    width: number;
    height: number;
    offsetTop: number;
    scale: number;
  } | null;
  devicePixelRatio: number;
  standalone: boolean;
  userAgent: string;
}

/** Aufzeichnungen, neueste zuletzt (reaktiv für die Anzeige im Profil) */
export const diagRecords = shallowRef<NavRecord[]>([]);
/** Umgebung, gemessen beim Start */
export const diagEnv = shallowRef<DiagEnv | null>(null);

let running = false;
let current: NavRecord | null = null;
let currentStart = 0;
let framesLeft = 0;
let frameNo = 0;
let rafId: number | null = null;
let observer: MutationObserver | null = null;
let observedShell: Element | null = null;
let lastView: string | null = null;
let removeAfterEach: (() => void) | null = null;

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

function shell(): Element | null {
  return document.querySelector(".app-shell");
}

function viewIds(): string | null {
  const root = shell();
  if (!root) return null;
  const ids = Array.from(root.children, (el) => el.id || el.tagName);
  return ids.length ? ids.join("+") : null;
}

function box(el: Element | null): Box | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const result: Box = {
    top: round(r.top),
    bottom: round(r.bottom),
    visible: r.height > 0 && r.bottom > 0 && r.top < window.innerHeight,
  };
  if (el.classList.contains(HEADER_LEAVING_CLASS)) result.hidden = true;
  return result;
}

/** Hat der Router zu diesem `popstate` die Kopfleiste ausgeblendet? */
function headerHideFor(event: PopStateEvent): HeaderHideInfo {
  const hide = lastHeaderHide();
  const own = hide !== null && hide.at >= event.timeStamp;
  return {
    variant: hide && own ? hide.variant : headerVariant(),
    t: own ? round(hide.at - event.timeStamp) : null,
  };
}

/** Höhe eines CSS-Werts in px über ein unsichtbares Messelement */
function measure(height: string): number {
  const el = document.createElement("div");
  el.style.cssText = `position:fixed;top:0;left:0;width:0;visibility:hidden;pointer-events:none;height:${height}`;
  document.body.appendChild(el);
  const h = el.getBoundingClientRect().height;
  el.remove();
  return round(h);
}

function measureEnv(): DiagEnv {
  const vv = window.visualViewport;
  return {
    safeTop: measure("env(safe-area-inset-top, 0px)"),
    safeBottom: measure("env(safe-area-inset-bottom, 0px)"),
    bodyPaddingTop: getComputedStyle(document.body).paddingTop,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    visualViewport: vv
      ? {
          width: round(vv.width),
          height: round(vv.height),
          offsetTop: round(vv.offsetTop),
          scale: vv.scale,
        }
      : null,
    devicePixelRatio: window.devicePixelRatio,
    standalone:
      window.matchMedia?.("(display-mode: standalone)").matches === true ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    userAgent: navigator.userAgent,
  };
}

/** Route ohne Pfad (Slug = Rezepttitel): Name und ggf. ID */
function describe(route: RouteLocationNormalized): string {
  const id = route.params.id;
  const name = String(route.name ?? (route.matched.length ? "?" : "unbekannt"));
  return typeof id === "string" && id ? `${name}:${id}` : name;
}

function begin(trigger: string): NavRecord {
  current = { at: new Date().toISOString(), trigger, events: [] };
  currentStart = performance.now();
  frameNo = 0;
  const list = [...diagRecords.value, current];
  diagRecords.value = list.slice(-MAX_RECORDS);
  return current;
}

/** Laufende Navigation, sonst eine neue mit diesem Anstoß */
function recordFor(trigger: string): NavRecord {
  if (current && performance.now() - currentStart <= ATTACH_WINDOW_MS)
    return current;
  return begin(trigger);
}

function snap(record: NavRecord, e: string, d?: string): void {
  const root = shell();
  const event: DiagEvent = {
    t: round(performance.now() - currentStart),
    e,
    scrollY: round(window.scrollY),
    view: viewIds(),
    header: box(document.querySelector(".view-header")),
    label: box(root?.querySelector(".section-label") ?? null)?.top ?? null,
    restoration: history.scrollRestoration,
  };
  if (d !== undefined) event.d = d;
  record.events.push(event);
  triggerRef(diagRecords);
}

function tick(): void {
  rafId = null;
  if (!running || !current) return;
  frameNo++;
  snap(current, "frame", String(frameNo));
  framesLeft--;
  if (framesLeft > 0) rafId = requestAnimationFrame(tick);
}

/** Frames ab jetzt aufzeichnen (verlängert eine laufende Schleife) */
function startFrames(): void {
  framesLeft = FRAME_COUNT;
  watchShell();
  if (rafId === null) rafId = requestAnimationFrame(tick);
}

/** Einhängen der neuen Ansicht: Kinder von `.app-shell` beobachten */
function watchShell(): void {
  const root = shell();
  if (!root || root === observedShell) return;
  observer?.disconnect();
  observedShell = root;
  lastView = viewIds();
  observer = new MutationObserver(() => {
    const view = viewIds();
    if (view === lastView) return;
    lastView = view;
    snap(recordFor("view"), "view");
  });
  observer.observe(root, { childList: true });
}

/**
 * Der Router hört früher auf `popstate` (Listener vor der Diagnose
 * registriert) und entscheidet ohne Makrotask (W.99): `afterEach` und die neue
 * Ansicht kommen dann vor diesem Listener. Entstand der laufende Eintrag erst
 * nach der Auslösung (`timeStamp`), gehört er zu diesem `popstate`; `d` nennt
 * die Auslösung relativ zum Eintrag.
 */
function onPopstate(event: PopStateEvent): void {
  let record: NavRecord;
  if (current?.trigger === "router" && currentStart >= event.timeStamp) {
    record = current;
    record.trigger = "popstate";
    snap(
      record,
      "popstate",
      `nach Router, ausgelöst t=${round(event.timeStamp - currentStart)}`,
    );
  } else {
    record = begin("popstate");
    snap(record, "popstate");
  }
  record.headerHide = headerHideFor(event);
  startFrames();
}

function onPageshow(event: PageTransitionEvent): void {
  snap(recordFor("pageshow"), "pageshow", event.persisted ? "persisted" : "");
  startFrames();
}

function onVisibility(): void {
  snap(
    recordFor("visibilitychange"),
    "visibilitychange",
    document.visibilityState,
  );
  if (document.visibilityState === "visible") startFrames();
}

function afterEach(
  to: RouteLocationNormalized,
  from: RouteLocationNormalized,
  failure?: unknown,
): void {
  // popstate eröffnet die Navigation, der Router-Wechsel gehört dazu
  const joins =
    current?.trigger === "popstate" &&
    !current.to &&
    performance.now() - currentStart <= ATTACH_WINDOW_MS;
  const record = joins && current ? current : begin("router");
  record.from = describe(from);
  record.to = describe(to);
  snap(record, "afterEach", failure ? "failure" : undefined);
  startFrames();
}

/** Aufzeichnung starten (idempotent); misst die Umgebung neu. */
export function startDiagnostics(router: Router): void {
  if (running) return;
  running = true;
  diagEnv.value = measureEnv();
  window.addEventListener("popstate", onPopstate, true);
  window.addEventListener("pageshow", onPageshow);
  document.addEventListener("visibilitychange", onVisibility);
  removeAfterEach = router.afterEach(afterEach);
  watchShell();
}

/** Aufzeichnung stoppen: alle Listener weg, Aufzeichnungen bleiben. */
export function stopDiagnostics(): void {
  running = false;
  window.removeEventListener("popstate", onPopstate, true);
  window.removeEventListener("pageshow", onPageshow);
  document.removeEventListener("visibilitychange", onVisibility);
  removeAfterEach?.();
  removeAfterEach = null;
  if (rafId !== null) cancelAnimationFrame(rafId);
  rafId = null;
  framesLeft = 0;
  observer?.disconnect();
  observer = null;
  observedShell = null;
  current = null;
}

export function diagnosticsRunning(): boolean {
  return running;
}

/** Aufzeichnungen leeren (Umgebung bleibt) */
export function clearDiagnostics(): void {
  current = null;
  diagRecords.value = [];
}

/**
 * Bericht als JSON, neueste Navigation zuerst, ein Ereignis je Zeile
 * (kompakt zum Kopieren, weiter gültiges JSON).
 */
export function diagnosticsReport(): string {
  const records = [...diagRecords.value].reverse().map((r) => {
    const { events, ...head } = r;
    const lines = events.map((e) => JSON.stringify(e)).join(",\n");
    return `${JSON.stringify(head).slice(0, -1)},"events":[\n${lines}\n]}`;
  });
  return `{"env":${JSON.stringify(diagEnv.value)},\n"records":[\n${records.join(",\n")}\n]}`;
}

onTestReset(() => {
  stopDiagnostics();
  diagRecords.value = [];
  diagEnv.value = null;
  frameNo = 0;
  lastView = null;
});
