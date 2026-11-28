import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Router } from "vue-router";

/**
 * Chunk-Fehler-Handler (`vite:preloadError`, Textabgleich, Schleifenschutz).
 * Gescheiterte Lazy-Imports werden durch einen Guard simuliert, der das
 * Vite-Ereignis feuert und wirft: Beides landet wie im Build in
 * `router.onError` mit dem Ziel der Navigation.
 */

const reloadOnce = vi.hoisted(() => vi.fn());
vi.mock("@/js/reload", () => ({ reloadOnce }));
vi.mock("@/views/HomeView.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/auth/guards", () => ({
  requireAuth: () => true,
  // Rollen am Guard ablesbar (Route „Verwaltung“ nur admin)
  requireRole: (...roles: string[]) => Object.assign(() => true, { roles }),
}));
vi.mock("@/auth/session", () => ({ setLoginTargetResolver: vi.fn() }));

let router: Router;
let failWith: { error: Error; preloadEvent: boolean } | null;

const CHROME_CHUNK_ERROR =
  "Failed to fetch dynamically imported module: /assets/Favorites-abc.js";

function firePreloadError() {
  window.dispatchEvent(new Event("vite:preloadError"));
}

async function navigate(path: string) {
  await router.push(path).catch(() => undefined);
}

/**
 * Frischer Router (neues Modul). Die History des alten zuerst abbauen: Sie
 * hängt sonst weiter am `popstate` von `window`, navigiert bei jedem Zurück
 * mit und schiebt den Verlauf bei einem Fehlschlag (etwa „duplicated“, weil
 * sie schon dort steht) per `history.go` zurück (W.95, Nacharbeit 1).
 */
async function loadRouter() {
  router?.options.history.destroy();
  vi.resetModules();
  router = (await import("@/router")).default;
}

beforeEach(async () => {
  vi.resetAllMocks();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  failWith = null;
  await loadRouter();
  router.beforeEach(() => {
    if (!failWith) return;
    if (failWith.preloadEvent) firePreloadError();
    throw failWith.error;
  });
  await navigate("/");
});

afterEach(() => {
  vi.useRealTimers();
  router.options.history.destroy();
});

describe("Chunk-Fehler-Handler", () => {
  it("vite:preloadError während der Navigation → Neuladen auf das Ziel", async () => {
    failWith = { error: new Error("irgendwas"), preloadEvent: true };
    await navigate("/favorites");
    expect(reloadOnce).toHaveBeenCalledWith("/favorites");
  });

  it("Textabgleich als Rückfall ohne Ereignis", async () => {
    failWith = {
      error: new TypeError(CHROME_CHUNK_ERROR),
      preloadEvent: false,
    };
    await navigate("/search?q=x");
    expect(reloadOnce).toHaveBeenCalledWith("/search?q=x");
  });

  it("vite:preloadError außerhalb einer Navigation zählt nicht", async () => {
    firePreloadError(); // z. B. Lazy-Komponente in einem Dialog
    failWith = { error: new Error("anderer Fehler"), preloadEvent: false };
    await navigate("/favorites");
    expect(reloadOnce).not.toHaveBeenCalled();
  });

  it("anderer Navigationsfehler → kein Neuladen", async () => {
    failWith = { error: new Error("Guard kaputt"), preloadEvent: false };
    await navigate("/favorites");
    expect(reloadOnce).not.toHaveBeenCalled();
  });

  it("Schleifenschutz: höchstens ein Neuladen je 10 s", async () => {
    failWith = { error: new Error("x"), preloadEvent: true };
    await navigate("/favorites");
    vi.setSystemTime(new Date("2026-11-15T12:00:09Z"));
    await navigate("/search");
    expect(reloadOnce).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-11-15T12:00:11Z"));
    await navigate("/settings");
    expect(reloadOnce).toHaveBeenCalledTimes(2);
    expect(reloadOnce).toHaveBeenLastCalledWith("/settings");
  });

  it("Schleifenschutz gilt über ein Neuladen hinweg (sessionStorage)", async () => {
    failWith = { error: new Error("x"), preloadEvent: true };
    await navigate("/favorites");
    expect(sessionStorage.getItem("my-cookbook-chunk-reload")).not.toBeNull();
    const before = reloadOnce.mock.calls.length;
    await loadRouter();
    router.beforeEach(() => {
      firePreloadError();
      throw new Error("x");
    });
    await navigate("/search");
    expect(reloadOnce.mock.calls.length).toBe(before);
  });
});

describe("Scroll-Wiederherstellung des Browsers (W.99)", () => {
  it("bleibt auto, auch auf der Startseite (kein manual mehr seit W.99)", async () => {
    await navigate("/favorites");
    await navigate("/");
    expect(history.scrollRestoration).toBe("auto");
  });
});

describe("Neue Navigation beginnt oben (W.95)", () => {
  const TOP = { top: 0, behavior: "instant" };
  let scrollTo: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  afterEach(() => {
    scrollTo.mockRestore();
  });

  /** Zurück im Verlauf (`popstate`), wartet auf das Ende der Navigation */
  async function back() {
    const done = new Promise<void>((resolve) => {
      const off = router.afterEach(() => {
        off();
        resolve();
      });
    });
    history.back();
    await done;
  }

  it.each(["/favorites", "/search", "/settings"])(
    "push von der Startseite auf %s → oben",
    async (path) => {
      await navigate(path);
      expect(router.currentRoute.value.path).toBe(path);
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith(TOP);
    },
  );

  it("replace → oben", async () => {
    await router.replace("/search");
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(TOP);
  });

  it("Zurück/Vor (popstate) → keine eigene Scrollsetzung", async () => {
    await navigate("/favorites");
    await navigate("/");
    scrollTo.mockClear();
    await back();
    expect(router.currentRoute.value.path).toBe("/favorites");
    expect(scrollTo).not.toHaveBeenCalled();
    // danach zählt ein push wieder als neue Navigation
    await navigate("/search");
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(TOP);
  });

  it("Rezept unverändert: kein Scrollen durch den Router (eigenes, W.83)", async () => {
    await navigate("/recipe/abc");
    expect(scrollTo).not.toHaveBeenCalled();
    expect(
      router
        .getRoutes()
        .filter((r) => r.meta.startsAtTop)
        .map((r) => r.name),
    ).toEqual(["Gallery", "Favorites", "Search", "Settings"]);
  });

  // W.102: Ohne gemerkte Position blieb `scrollY` der vorigen Seite stehen;
  // eine gemerkte stellt HomeView danach her (HomeView.spec.ts)
  it("Startseite per push (Bottom Nav) → oben", async () => {
    await navigate("/favorites");
    scrollTo.mockClear();
    await navigate("/");
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(TOP);
  });

  it("Startseite per Zurück → keine eigene Scrollsetzung (Browser stellt her)", async () => {
    await navigate("/favorites");
    scrollTo.mockClear();
    await back();
    expect(router.currentRoute.value.path).toBe("/");
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("Start auf der Startseite (Neuladen) → keine Scrollsetzung", async () => {
    await loadRouter();
    await navigate("/");
    expect(router.currentRoute.value.path).toBe("/");
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("innerhalb derselben Seite (Query) → keine Scrollsetzung", async () => {
    await navigate("/search");
    scrollTo.mockClear();
    await navigate("/search?q=x");
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("gescheiterte Navigation → keine Scrollsetzung", async () => {
    failWith = { error: new Error("Guard kaputt"), preloadEvent: false };
    await navigate("/favorites");
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe("Verwaltung", () => {
  it("nur für admin (Guard unverändert)", () => {
    const route = router.getRoutes().find((r) => r.name === "Administration");
    expect(route?.path).toBe("/administration");
    expect(
      (route?.beforeEnter as unknown as { roles: string[] }).roles,
    ).toEqual(["admin"]);
  });
});
