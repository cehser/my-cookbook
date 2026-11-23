import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";
import { createMemoryHistory, createRouter, type Router } from "vue-router";
import type { Settings } from "@/types/settings";

const store = vi.hoisted(() => ({
  settings: {} as Settings,
}));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/components/admin/AdminUsers.vue", () => ({
  default: { template: "<div class='users' />" },
}));
vi.mock("@/components/admin/AdminShares.vue", () => ({
  default: { template: "<div class='shares' />" },
}));
vi.mock("@/components/admin/AdminExportImport.vue", () => ({
  default: { template: "<div class='export-import' />" },
}));
vi.mock("@/components/admin/AdminAi.vue", () => ({
  default: { template: "<div class='ai' />" },
}));
vi.mock("@/components/admin/AdminMaintenance.vue", () => ({
  default: { template: "<div class='maintenance' />" },
}));

import Administration from "./Administration.vue";

let router: Router;

async function render(settings: Settings, path = "/administration") {
  store.settings = reactive(settings);
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/administration", component: Administration },
      { path: "/settings", component: { template: "<div />" } },
    ],
  });
  await router.push(path);
  const w = mount(Administration, {
    global: { plugins: [router] },
    attachTo: document.body,
  });
  await flushPromises();
  return w;
}

describe("Administration", () => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("eine Seite mit fünf Abschnitten in fester Reihenfolge, je mit Anker", async () => {
    const w = await render({ role: "admin" });
    const sections = w.findAll("section");
    expect(sections.map((s) => s.attributes("id"))).toEqual([
      "nutzer",
      "freigaben",
      "export-import",
      "ki-import",
      "wartung",
    ]);
    expect(sections.map((s) => s.find("h2").text())).toEqual([
      "Nutzer",
      "Freigaben",
      "Export und Import",
      "KI-Import",
      "Wartung",
    ]);
    // Seitenstruktur (X-09): genau ein h1
    expect(w.findAll("h1").map((h) => h.text())).toEqual(["Verwaltung"]);
    for (const c of ["users", "shares", "export-import", "ai", "maintenance"])
      expect(w.find(`.${c}`).exists(), c).toBe(true);
    // Sprungleiste verlinkt jeden Abschnitt
    expect(w.findAll(".admin-toc a").map((a) => a.attributes("href"))).toEqual([
      "#nutzer",
      "#freigaben",
      "#export-import",
      "#ki-import",
      "#wartung",
    ]);
    // Keine Rezeptliste und kein „Einstellungen“-Sammelbecken mehr
    expect(w.text()).not.toContain("Einstellungen");
    expect(w.text()).not.toContain("Neues Rezept");
    w.unmount();
  });

  it("Kopfzeile mit Zurück zum Profil", async () => {
    const w = await render({ role: "admin" });
    expect(w.find(".view-header h1").text()).toBe("Verwaltung");
    await w.find("button[aria-label='Zurück zum Profil']").trigger("click");
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/settings");
    w.unmount();
  });

  it("springt zum Anker aus dem Hash (Profilzeile → #nutzer)", async () => {
    const w = await render({ role: "admin" }, "/administration#nutzer");
    expect(scrollIntoView).toHaveBeenCalledOnce();
    expect(scrollIntoView.mock.contexts[0]).toBe(
      document.getElementById("nutzer"),
    );
    w.unmount();
  });

  it("Sprungleiste setzt den Hash und springt, auch zum selben Ziel erneut", async () => {
    const w = await render({ role: "admin" });
    await w.find("a[href='#wartung']").trigger("click");
    await flushPromises();
    expect(router.currentRoute.value.hash).toBe("#wartung");
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(
      document.getElementById("wartung"),
    );
    await w.find("a[href='#wartung']").trigger("click");
    await flushPromises();
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
    w.unmount();
  });

  it("hält das Ziel, wenn Abschnitte darüber nachladen, bis zur ersten Eingabe", async () => {
    let onResize: (() => void) | null = null;
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          onResize = cb;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    try {
      const w = await render({ role: "admin" }, "/administration#freigaben");
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      onResize!(); // Nutzer geladen, Seite wächst
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
      expect(scrollIntoView.mock.contexts.at(-1)).toBe(
        document.getElementById("freigaben"),
      );
      window.dispatchEvent(new Event("touchstart"));
      expect(disconnect).toHaveBeenCalledOnce();
      w.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ohne Admin-Rolle in der Oberfläche keine Abschnitte", async () => {
    const w = await render({ role: "editor" });
    expect(w.findAll("section")).toHaveLength(0);
    expect(w.find(".view-header").exists()).toBe(true);
    w.unmount();
  });

  it("verlässt die Seite, wenn die eigene Rolle nicht mehr admin ist", async () => {
    const w = await render({ role: "admin" });
    store.settings.role = "editor";
    await flushPromises();
    expect(router.currentRoute.value.path).toBe("/settings");
    expect(w.findAll("section")).toHaveLength(0);
    w.unmount();
  });
});
