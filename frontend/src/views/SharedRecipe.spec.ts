import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import SharedRecipe from "./SharedRecipe.vue";

/** Nachgebauter WakeLockSentinel (Muster aus `useWakeLock.spec.ts`). */
class FakeSentinel extends EventTarget {
  released = false;
  type = "screen" as const;
  onrelease = null;
  release = vi.fn(async () => {
    if (this.released) return;
    this.released = true;
    this.dispatchEvent(new Event("release"));
  });
}

let sentinels: FakeSentinel[];
let request: ReturnType<typeof vi.fn>;
/** Alle Hosts; afterEach hängt übrig gebliebene aus (sonst hören sie weiter auf visibilitychange). */
const hosts: VueWrapper[] = [];

const sharedBody = {
  recipe_name: "Linsensuppe",
  data: { ingredients: [], steps: [] },
  tags: [],
  shared_by: "Anna",
  shared_at: "2026-11-20T10:00:00Z",
  first_image_id: null,
};

function respond(status: number, body: unknown = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
}

async function mountShared() {
  const wrapper = mount(SharedRecipe, {
    props: { token: "abc" },
    global: { stubs: { RecipeDisplay: true } },
  });
  hosts.push(wrapper);
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  sentinels = [];
  request = vi.fn(async () => {
    const s = new FakeSentinel();
    sentinels.push(s);
    return s;
  });
  Object.defineProperty(navigator, "wakeLock", {
    value: { request },
    configurable: true,
  });
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});

afterEach(() => {
  for (const w of hosts.splice(0)) {
    if (!w.vm.$.isUnmounted) w.unmount();
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "wakeLock");
});

describe("SharedRecipe: Bildschirm anlassen", () => {
  it("fordert die Sperre an, sobald das Rezept geladen ist", async () => {
    respond(200, sharedBody);
    const wrapper = await mountShared();
    expect(wrapper.findComponent({ name: "RecipeDisplay" }).exists()).toBe(
      true,
    );
    expect(request).toHaveBeenCalledWith("screen");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([404, 410, 500])(
    "fordert bei Status %i keine Sperre an",
    async (status) => {
      respond(status);
      const wrapper = await mountShared();
      expect(wrapper.find(".alert-warning").exists()).toBe(true);
      expect(request).not.toHaveBeenCalled();
    },
  );

  it("fordert bei Netzwerkfehler keine Sperre an", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await mountShared();
    expect(request).not.toHaveBeenCalled();
  });

  it("fordert während des Ladens keine Sperre an", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const wrapper = await mountShared();
    expect(wrapper.find(".spinner-border").exists()).toBe(true);
    expect(request).not.toHaveBeenCalled();
  });

  it("gibt die Sperre beim Verlassen frei", async () => {
    respond(200, sharedBody);
    const wrapper = await mountShared();
    wrapper.unmount();
    await flushPromises();
    expect(sentinels[0].release).toHaveBeenCalled();
  });

  it("tut ohne API nichts und zeigt keinen Hinweis", async () => {
    Reflect.deleteProperty(navigator, "wakeLock");
    respond(200, sharedBody);
    const wrapper = await mountShared();
    expect(request).not.toHaveBeenCalled();
    expect(wrapper.text()).not.toContain("nicht unterstützt");
  });
});

describe("SharedRecipe: Seitenstruktur (X-09)", () => {
  it("Laden und Fehler: verborgenes h1, geladen: keins (Rezeptname aus RecipeDisplay)", async () => {
    respond(404);
    const failed = await mountShared();
    expect(failed.findAll("h1").map((h) => h.text())).toEqual([
      "Geteiltes Rezept",
    ]);

    respond(200, sharedBody);
    const loaded = await mountShared();
    expect(loaded.findAll("h1")).toHaveLength(0);
  });
});
