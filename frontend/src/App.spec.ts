import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import {
  defineComponent,
  h,
  Transition,
  nextTick,
  onActivated,
  onMounted,
  ref,
  shallowRef,
  type Component,
} from "vue";

const replace = vi.fn();
const store = {
  dataSource: "api",
  loadAll: vi.fn(),
  reloadIfStale: vi.fn(),
};

const route = vi.hoisted(() => ({
  name: undefined as string | undefined,
  meta: {} as Record<string, unknown>,
}));
vi.mock("vue-router", async () => {
  const { reactive } = await import("vue");
  const reactiveRoute = reactive(route);
  return {
    useRoute: () => reactiveRoute,
    useRouter: () => ({ replace }),
  };
});
vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/router", () => ({ restoreSession: vi.fn() }));
vi.mock("@/auth/oidc", () => ({ onUserLoaded: vi.fn(() => vi.fn()) }));
const hint = ref<string | null>(null);
vi.mock("@/auth/session", () => ({
  onResume: vi.fn(),
  onOnline: vi.fn(),
  get sessionHint() {
    return hint;
  },
}));

import { useRoute } from "vue-router";
import { restoreSession } from "@/router";
import { onOnline, onResume } from "@/auth/session";
import App from "@/App.vue";

const mounted: ReturnType<typeof mount>[] = [];

function mountApp(routerView: unknown = true) {
  const w = mount(App, {
    global: {
      stubs: {
        BApp: { template: "<div><slot /></div>" },
        BottomNav: true,
        TransferNotice: true,
        ImportNotice: true,
        AppConfirmHost: true,
        RouterView: routerView as true,
      },
    },
  });
  mounted.push(w);
  return w;
}

function setOnline(online: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => online,
  });
  window.dispatchEvent(new Event(online ? "online" : "offline"));
}

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("App.vue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.dataSource = "api";
    hint.value = null;
    useRoute().name = undefined;
    useRoute().meta = {};
    window.history.replaceState({}, "", "/");
    setVisibility("visible");
    setOnline(true);
  });

  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
  });

  it("umschließt die Router-Ansicht mit <main> (X-09)", () => {
    const w = mountApp();
    expect(w.findAll("main")).toHaveLength(1);
    expect(w.find("main router-view-stub").exists()).toBe(true);
  });

  it("lädt beim Start die Daten", async () => {
    mountApp();
    await flushPromises();
    expect(store.loadAll).toHaveBeenCalledTimes(1);
  });

  it("springt beim Kaltstart auf / zur gespeicherten Route", async () => {
    vi.mocked(restoreSession).mockReturnValue("/recipe/abc");
    mountApp();
    await flushPromises();
    expect(replace).toHaveBeenCalledWith("/recipe/abc");
  });

  it("bleibt ohne gespeicherte Route auf der Startseite", async () => {
    vi.mocked(restoreSession).mockReturnValue(null);
    mountApp();
    await flushPromises();
    expect(replace).not.toHaveBeenCalled();
  });

  it("stellt die Route auf anderen Pfaden nicht wieder her", async () => {
    window.history.replaceState({}, "", "/favorites");
    vi.mocked(restoreSession).mockReturnValue("/recipe/abc");
    mountApp();
    await flushPromises();
    expect(restoreSession).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("prüft beim Wechsel in den Vordergrund die Sitzung und lädt nach", async () => {
    vi.mocked(onResume).mockResolvedValue("valid");
    mountApp();
    await flushPromises();
    setVisibility("hidden");
    await flushPromises();
    expect(onResume).not.toHaveBeenCalled();
    setVisibility("visible");
    await flushPromises();
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(store.reloadIfStale).toHaveBeenCalledTimes(1);
  });

  it("lädt bei abgelehnter Sitzung nicht nach", async () => {
    vi.mocked(onResume).mockResolvedValue("rejected");
    mountApp();
    await flushPromises();
    setVisibility("hidden");
    setVisibility("visible");
    await flushPromises();
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(store.reloadIfStale).not.toHaveBeenCalled();
  });

  it("klärt bei wieder online die Sitzung und lädt nach", async () => {
    vi.mocked(onOnline).mockResolvedValue("valid");
    setOnline(false);
    mountApp();
    await flushPromises();
    setOnline(true);
    await flushPromises();
    expect(onOnline).toHaveBeenCalledTimes(1);
    expect(store.reloadIfStale).toHaveBeenCalledTimes(1);
  });

  it("lädt bei wieder online ohne Sitzung nicht nach (Login folgt)", async () => {
    vi.mocked(onOnline).mockResolvedValue("rejected");
    setOnline(false);
    mountApp();
    await flushPromises();
    setOnline(true);
    await flushPromises();
    expect(onOnline).toHaveBeenCalledTimes(1);
    expect(store.reloadIfStale).not.toHaveBeenCalled();
  });

  it("hebt Toasts nur mit Bottom Nav an (W.68)", async () => {
    const lifted = () => document.body.classList.contains("toasts-clear-nav");
    useRoute().meta = { mode: "browsing" };
    const w = mountApp();
    await flushPromises();
    expect(lifted()).toBe(true);

    // Editor u. a.: keine Bottom Nav, Toasts bleiben unten
    useRoute().meta = { mode: "edit" };
    await flushPromises();
    expect(lifted()).toBe(false);

    useRoute().meta = { mode: "browsing" };
    await flushPromises();
    expect(lifted()).toBe(true);
    w.unmount();
    mounted.splice(mounted.indexOf(w), 1);
    expect(lifted()).toBe(false);
  });

  it("hält nur die Startseite vor: Home → Rezept → Home ohne neuen Mount (W.79)", async () => {
    const counts = { home: 0, homeActivated: 0, recipe: 0 };
    const Home = defineComponent({
      name: "HomeView",
      setup() {
        onMounted(() => counts.home++);
        onActivated(() => counts.homeActivated++);
        return () => h("p", "Home");
      },
    });
    const Recipe = defineComponent({
      name: "RecipeView",
      setup() {
        onMounted(() => counts.recipe++);
        return () => h("p", "Rezept");
      },
    });
    // Router-Ansicht als Stub: reicht die aktuelle Komponente an den Slot
    const current = shallowRef<Component>(Home);
    const RouterViewStub = defineComponent({
      setup:
        (_, { slots }) =>
        () =>
          slots.default?.({ Component: h(current.value) }),
    });

    const w = mountApp(RouterViewStub);
    await flushPromises();
    for (const next of [Recipe, Home, Recipe, Home]) {
      current.value = next;
      await flushPromises();
    }
    expect(w.text()).toContain("Home");
    expect(counts).toEqual({ home: 1, homeActivated: 3, recipe: 2 });
  });

  it("Seitenwechsel ohne Überblendung: Ansicht, Bottom Nav und Toast-Lage folgen der Route im selben Durchlauf (W.91)", async () => {
    const view = (id: string) =>
      defineComponent({ name: id, render: () => h("div", { id }) });
    const views: Record<string, Component> = {
      Gallery: view("home-view"),
      Recipe: view("recipe"),
      Search: view("search-view"),
      Edit: view("edit-v2"),
    };
    const modes: Record<string, "browsing" | "cook" | "edit"> = {
      Gallery: "browsing",
      Recipe: "cook",
      Search: "browsing",
      Edit: "edit",
    };
    // Router-Ansicht als Stub: Komponente nach dem Namen der Route
    const RouterViewStub = defineComponent({
      setup: (_, { slots }) => {
        const r = useRoute();
        return () => slots.default?.({ Component: h(views[String(r.name)]!) });
      },
    });
    const go = (name: string) => {
      useRoute().name = name;
      useRoute().meta = { mode: modes[name] };
    };
    go("Gallery");
    const w = mountApp(RouterViewStub);
    await flushPromises();
    expect(w.findComponent(Transition).exists()).toBe(false);

    for (const name of ["Recipe", "Gallery", "Search", "Gallery", "Edit"]) {
      go(name);
      // Ein Tick: kein Zwischenstand mit alter Seite und neuer Route
      await nextTick();
      const nav = modes[name] === "browsing";
      const shown = w
        .findAll(".app-shell > div")
        .map((d) => d.attributes("id"));
      expect(shown).toEqual([views[name]!.name]);
      expect(w.find("bottom-nav-stub").exists()).toBe(nav);
      expect(w.find(".app-shell").classes("has-bottom-nav")).toBe(nav);
      expect(document.body.classList.contains("toasts-clear-nav")).toBe(nav);
    }

    w.unmount();
    mounted.splice(mounted.indexOf(w), 1);
  });

  it("zeigt den Hinweis der Sitzung im Banner", async () => {
    const w = mountApp();
    await flushPromises();
    expect(w.find(".session-hint").exists()).toBe(false);
    hint.value = "no-data";
    await flushPromises();
    expect(w.find(".session-hint").text()).toContain(
      "Keine Verbindung, noch keine Daten",
    );
  });
});
