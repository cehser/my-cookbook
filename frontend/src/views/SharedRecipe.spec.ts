import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DOMWrapper,
  flushPromises,
  mount,
  type VueWrapper,
} from "@vue/test-utils";

// PDF (U.23): Renderer, Download, Toast und Verkleinern ersetzt; Sheet und
// `useRecipePdf` echt. Keine Pinia, keine Sitzung: Griffe die Seite darauf
// zu, scheiterte der Mount („getActivePinia“) bzw. riefe sie mehr als die
// beiden erwarteten URLs ab.
const { renderPdf, saveBlob, toast, shrinkImage } = vi.hoisted(() => ({
  renderPdf: vi.fn<(definition: object) => Promise<Blob>>(
    async () => new Blob(["%PDF-1.7"], { type: "application/pdf" }),
  ),
  saveBlob: vi.fn(),
  toast: vi.fn(),
  shrinkImage: vi.fn(
    async () => new Blob([new Uint8Array([255, 216])], { type: "image/jpeg" }),
  ),
}));

vi.mock("@/js/pdfRenderer", () => ({ renderPdf }));
vi.mock("@/js/download", () => ({ saveBlob }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/js/imageResize", () => ({ shrinkImage }));

import SharedRecipe from "./SharedRecipe.vue";
import { PDF_NO_IMAGE_TEXT } from "@/composables/useRecipePdf";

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
    attachTo: document.body,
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

describe("SharedRecipe: Als PDF teilen (U.23)", () => {
  const body = () => new DOMWrapper(document.body);
  const btn = (text: string) =>
    body()
      .findAll("button")
      .find((b) => b.text().includes(text));
  const pdfBtn = (w: VueWrapper) =>
    w.find('button[aria-label="Als PDF teilen"]');

  /** Antworten je URL: geteiltes Rezept und Bild; alles andere ist ein Fehler */
  function routes(image: () => Promise<Response>) {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === "/api/v1/shared/abc") {
        return new Response(
          JSON.stringify({ ...sharedBody, first_image_id: "img-1" }),
          { status: 200 },
        );
      }
      if (url === "/api/v1/images/img-1") return image();
      throw new Error(`unerwarteter Abruf: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  const jpeg = async () =>
    new Response(new Blob([new Uint8Array([255, 216, 255])]), {
      status: 200,
      headers: { "Content-Type": "image/jpeg" },
    });

  function stubShare() {
    Object.defineProperty(navigator, "share", {
      value: vi.fn(async () => {}),
      configurable: true,
    });
    Object.defineProperty(navigator, "canShare", {
      value: vi.fn(() => true),
      configurable: true,
    });
  }

  const definitionText = () =>
    JSON.stringify(
      (renderPdf.mock.calls[0]![0] as { content: unknown }).content,
    );

  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    delete (navigator as { share?: unknown }).share;
    delete (navigator as { canShare?: unknown }).canShare;
  });

  it("Knopf erst mit geladenem Rezept, nicht bei Fehler", async () => {
    respond(404);
    const failed = await mountShared();
    expect(pdfBtn(failed).exists()).toBe(false);

    routes(jpeg);
    const loaded = await mountShared();
    expect(pdfBtn(loaded).exists()).toBe(true);
    expect(pdfBtn(loaded).text()).toContain("PDF");
  });

  /** PDF-Knopf tippen und warten, bis das Sheet fertig ist (Nachladen) */
  async function createPdf(w: VueWrapper, done: () => void) {
    await pdfBtn(w).trigger("click");
    await vi.waitFor(done);
    await flushPromises();
  }

  const sheetOpen = (w: VueWrapper) =>
    w.findComponent({ name: "RecipePdfSheet" }).props("show") as boolean;

  it("erzeugt ohne Store und Sitzung, mit öffentlichem Bild, und lädt herunter", async () => {
    const fetchMock = routes(jpeg);
    const w = await mountShared();
    await createPdf(w, () => expect(saveBlob).toHaveBeenCalled());

    // nur Rezept und Bild, ohne Anmeldung (kein Authorization-Header)
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      "/api/v1/shared/abc",
      "/api/v1/images/img-1",
    ]);
    const imageInit = fetchMock.mock.calls[1]![1];
    expect(new Headers(imageInit?.headers).has("Authorization")).toBe(false);
    expect(shrinkImage).toHaveBeenCalledTimes(1);
    expect(renderPdf).toHaveBeenCalledTimes(1);
    expect(definitionText()).toContain("Linsensuppe");
    expect(definitionText()).toContain('"image":"data:image/jpeg;base64,');
    expect(saveBlob).toHaveBeenCalledWith(expect.any(File), "linsensuppe.pdf");
    expect(toast).toHaveBeenCalledWith("PDF heruntergeladen.", "success");
    expect(sheetOpen(w)).toBe(false);
  });

  it("Bild nicht ladbar: PDF ohne Bild mit Hinweis", async () => {
    routes(async () => new Response("", { status: 404 }));
    const w = await mountShared();
    await createPdf(w, () => expect(saveBlob).toHaveBeenCalled());

    expect(renderPdf).toHaveBeenCalledTimes(1);
    expect(definitionText()).not.toContain('"image"');
    expect(saveBlob).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      `PDF heruntergeladen. ${PDF_NO_IMAGE_TEXT}`,
      "warning",
    );
  });

  it("mit Teilen-Unterstützung: „Teilen“ als eigener Tipp", async () => {
    stubShare();
    routes(jpeg);
    const w = await mountShared();
    await createPdf(w, () => expect(btn("Teilen")).toBeDefined());

    expect(saveBlob).not.toHaveBeenCalled();
    expect(navigator.share).not.toHaveBeenCalled();
    await btn("Teilen")!.trigger("click");
    await flushPromises();
    expect(navigator.share).toHaveBeenCalledWith({
      files: [expect.any(File)],
      title: "Linsensuppe",
    });
    expect(sheetOpen(w)).toBe(false);
  });
});
