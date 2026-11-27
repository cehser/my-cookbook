import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter, type Router } from "vue-router";
import {
  FRAME_COUNT,
  MAX_RECORDS,
  clearDiagnostics,
  diagEnv,
  diagRecords,
  diagnosticsReport,
  diagnosticsRunning,
  startDiagnostics,
  stopDiagnostics,
} from "./diagnostics";
import { HEADER_VARIANT_KEY, hideLeavingHeader } from "./leaveHeader";

// Frames von Hand: jeder Aufruf von `nextFrame` führt die wartenden aus
let frames: FrameRequestCallback[] = [];
function nextFrame() {
  const run = frames;
  frames = [];
  run.forEach((cb) => cb(performance.now()));
}
function flushFrames() {
  for (let i = 0; i < 50 && frames.length; i++) nextFrame();
}

const View = { template: "<div />" };
function makeRouter(): Router {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", name: "Gallery", component: View },
      { path: "/recipe/:id/:slug?", name: "Recipe", component: View },
    ],
  });
}

/** `.app-shell` mit einer Ansicht; Rezept mit Kopfleiste */
function showView(id: "home-view" | "recipe-view") {
  const shell =
    document.querySelector(".app-shell") ??
    document.body.appendChild(document.createElement("main"));
  shell.className = "app-shell";
  shell.innerHTML =
    id === "recipe-view"
      ? `<div id="recipe-view"><div class="view-header"></div></div>`
      : `<div id="home-view"><h2 class="section-label">Zuletzt geöffnet</h2></div>`;
}

describe("diagnostics (W.101)", () => {
  let router: Router;

  beforeEach(async () => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      frames = [];
    });
    router = makeRouter();
    await router.push("/recipe/r-1/apfelkuchen-von-oma");
    showView("recipe-view");
  });

  afterEach(() => {
    stopDiagnostics();
    clearDiagnostics();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("zeichnet eine Rück-Navigation mit popstate, Router, neuer Ansicht und Frames auf", async () => {
    startDiagnostics(router);
    expect(diagEnv.value).toMatchObject({
      innerHeight: window.innerHeight,
      userAgent: navigator.userAgent,
    });

    // Rückweg: popstate vor dem Router, dann Wechsel und neue Ansicht
    window.dispatchEvent(new PopStateEvent("popstate"));
    await router.push("/");
    showView("home-view");
    await Promise.resolve(); // MutationObserver
    flushFrames();

    expect(diagRecords.value).toHaveLength(1);
    const rec = diagRecords.value[0]!;
    expect(rec).toMatchObject({
      trigger: "popstate",
      from: "Recipe:r-1",
      to: "Gallery",
    });
    const kinds = rec.events.map((e) => e.e);
    expect(kinds.slice(0, 3)).toEqual(["popstate", "afterEach", "view"]);
    // Schleife endet nach FRAME_COUNT Frames
    expect(kinds.filter((k) => k === "frame")).toHaveLength(FRAME_COUNT);
    expect(frames).toHaveLength(0);

    const [popstate, , view] = rec.events;
    expect(popstate).toMatchObject({
      view: "recipe-view",
      header: { visible: false },
      label: null,
      restoration: history.scrollRestoration,
    });
    expect(view).toMatchObject({ view: "home-view", header: null });
    expect(view!.label).not.toBeNull();
  });

  it("Router vor dem eigenen Listener (Chromium): ein Eintrag für den Rückweg", async () => {
    startDiagnostics(router);
    // Auslösung vor dem Router-Wechsel, Zustellung an die Diagnose danach
    const event = new PopStateEvent("popstate");
    await router.push("/");
    showView("home-view");
    await Promise.resolve();
    window.dispatchEvent(event);
    flushFrames();

    expect(diagRecords.value).toHaveLength(1);
    const rec = diagRecords.value[0]!;
    expect(rec).toMatchObject({
      trigger: "popstate",
      from: "Recipe:r-1",
      to: "Gallery",
    });
    const pop = rec.events.find((e) => e.e === "popstate")!;
    expect(pop.d).toMatch(/^nach Router, ausgelöst t=-?\d/);
  });

  it("W.104: vermerkt Ausblenden der Kopfleiste und Variante je Rückweg", async () => {
    startDiagnostics(router);
    // Router blendet beim popstate aus (vor der Zustellung an die Diagnose)
    const event = new PopStateEvent("popstate");
    hideLeavingHeader();
    window.dispatchEvent(event);
    await router.push("/");
    flushFrames();

    const rec = diagRecords.value[0]!;
    expect(rec.headerHide?.variant).toBe("stufe1");
    expect(rec.headerHide?.t).toBeGreaterThanOrEqual(0);
    const pop = rec.events.find((e) => e.e === "popstate")!;
    expect(pop.header).toMatchObject({ hidden: true });
    expect(JSON.parse(diagnosticsReport()).records[0].headerHide).toEqual(
      rec.headerHide,
    );

    // Gegenprobe: Rückweg ohne Ausblenden (Stufe 2 aktiv) → t null
    localStorage.setItem(HEADER_VARIANT_KEY, "stufe2");
    clearDiagnostics();
    showView("recipe-view");
    window.dispatchEvent(new PopStateEvent("popstate"));
    const next = diagRecords.value[0]!;
    expect(next.headerHide).toEqual({ variant: "stufe2", t: null });
    expect(next.events[0]!.header).not.toHaveProperty("hidden");
    localStorage.removeItem(HEADER_VARIANT_KEY);
  });

  it("enthält keine Pfade bzw. Slugs und ist gültiges JSON", async () => {
    startDiagnostics(router);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await router.push("/");
    flushFrames();

    const report = diagnosticsReport();
    expect(report).not.toContain("apfelkuchen");
    const parsed = JSON.parse(report) as { records: unknown[]; env: unknown };
    expect(parsed.records).toHaveLength(1);
    expect(parsed.env).toEqual(diagEnv.value);
  });

  it("Ringpuffer: nur die letzten Navigationen", async () => {
    startDiagnostics(router);
    for (let i = 0; i < MAX_RECORDS + 2; i++) {
      await router.push(i % 2 ? "/" : "/recipe/r-2");
    }
    expect(diagRecords.value).toHaveLength(MAX_RECORDS);
    expect(diagRecords.value.every((r) => r.trigger === "router")).toBe(true);
  });

  it("gestoppt: keine Listener, kein Router-Hook, keine Frames", async () => {
    startDiagnostics(router);
    stopDiagnostics();
    expect(diagnosticsRunning()).toBe(false);

    window.dispatchEvent(new PopStateEvent("popstate"));
    document.dispatchEvent(new Event("visibilitychange"));
    await router.push("/");
    expect(diagRecords.value).toHaveLength(0);
    expect(frames).toHaveLength(0);
  });

  it("Leeren verwirft die Aufzeichnungen", async () => {
    startDiagnostics(router);
    await router.push("/");
    expect(diagRecords.value).toHaveLength(1);
    clearDiagnostics();
    expect(diagRecords.value).toHaveLength(0);
  });
});
