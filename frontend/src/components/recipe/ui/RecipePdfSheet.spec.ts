import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
} from "@vue/test-utils";
import type { Recipe } from "@/types/recipe";

const { renderPdf, saveBlob, toast } = vi.hoisted(() => ({
  renderPdf: vi.fn<(definition: object) => Promise<Blob>>(
    async () => new Blob(["%PDF-1.7"], { type: "application/pdf" }),
  ),
  saveBlob: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/js/pdfRenderer", () => ({ renderPdf }));
vi.mock("@/js/download", () => ({ saveBlob }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));

import RecipePdfSheet from "./RecipePdfSheet.vue";
import {
  PDF_ERROR_TEXT,
  PDF_IMAGE_TIMEOUT_MS,
  PDF_NO_IMAGE_TEXT,
  PDF_SHARE_ERROR_TEXT,
} from "@/composables/useRecipePdf";

enableAutoUnmount(afterEach);

const recipe: Recipe = {
  recipe_uuid: "r1",
  recipe_name: "Apfelkuchen mit Äpfeln",
  sections: [{ section: "" }],
  ingredients: [
    { name: "Mehl", amounts: [{ amount: 100, unit: "g" }], section: "" },
  ],
  steps: [{ step: "Backen.", section: "" }],
  lastUpdated: "",
};

const body = () => new DOMWrapper(document.body);
const btn = (text: string) =>
  body()
    .findAll("button")
    .find((b) => b.text().includes(text));

function render(imageSrc = "") {
  return mount(RecipePdfSheet, {
    props: {
      show: true,
      recipe,
      scaling: { portions: 8, unit: "Stück", factor: 2 },
      imageSrc,
    },
    attachTo: document.body,
  });
}

/** System-Teilen simulieren (`navigator.share`/`canShare`) */
function stubShare(share: (data: ShareData) => Promise<void>) {
  Object.defineProperty(navigator, "share", {
    value: vi.fn(share),
    configurable: true,
  });
  Object.defineProperty(navigator, "canShare", {
    value: vi.fn(() => true),
    configurable: true,
  });
}

describe("RecipePdfSheet", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    renderPdf.mockImplementation(
      async () => new Blob(["%PDF-1.7"], { type: "application/pdf" }),
    );
  });
  afterEach(() => {
    // happy-dom kennt kein `navigator.share`: wieder entfernen
    delete (navigator as { share?: unknown }).share;
    delete (navigator as { canShare?: unknown }).canShare;
    vi.unstubAllGlobals();
  });

  it("ohne Teilen-Unterstützung: Download mit Slug-Namen, Meldung, schließt", async () => {
    const w = render();
    expect(body().text()).toContain("PDF wird erstellt");
    await flushPromises();

    expect(renderPdf).toHaveBeenCalledTimes(1);
    const definition = renderPdf.mock.calls[0]![0] as { content: unknown };
    // Portionen der Ansicht kommen an
    expect(JSON.stringify(definition.content)).toContain("8 Stück");
    expect(saveBlob).toHaveBeenCalledTimes(1);
    const [file, name] = saveBlob.mock.calls[0]!;
    expect(name).toBe("apfelkuchen-mit-aepfeln.pdf");
    expect((file as File).type).toBe("application/pdf");
    expect(toast).toHaveBeenCalledWith("PDF heruntergeladen.", "success");
    expect(w.emitted("close")).toHaveLength(1);
  });

  it("mit Teilen-Unterstützung: erst „Teilen“ als eigener Tipp, dann System-Teilen", async () => {
    stubShare(async () => {});
    const w = render();
    await flushPromises();

    expect(saveBlob).not.toHaveBeenCalled();
    expect(navigator.share).not.toHaveBeenCalled();
    const share = btn("Teilen")!;
    expect(document.activeElement).toBe(share.element);
    expect(btn("Herunterladen")).toBeDefined();
    expect(body().text()).toContain("apfelkuchen-mit-aepfeln.pdf");

    await share.trigger("click");
    await flushPromises();
    expect(navigator.share).toHaveBeenCalledWith({
      files: [expect.any(File)],
      title: "Apfelkuchen mit Äpfeln",
    });
    expect(w.emitted("close")).toHaveLength(1);
  });

  it("Teilen scheitert: Hinweis auf Herunterladen; Abbruch meldet nichts", async () => {
    stubShare(async () => {
      throw new DOMException("x", "NotAllowedError");
    });
    const w = render();
    await flushPromises();
    await btn("Teilen")!.trigger("click");
    await flushPromises();
    expect(body().text()).toContain(PDF_SHARE_ERROR_TEXT);
    expect(w.emitted("close")).toBeUndefined();

    await btn("Herunterladen")!.trigger("click");
    expect(saveBlob).toHaveBeenCalledTimes(1);
    expect(w.emitted("close")).toHaveLength(1);
  });

  it("Abbruch im Teilen-Dialog: keine Meldung, Sheet bleibt", async () => {
    stubShare(async () => {
      throw new DOMException("x", "AbortError");
    });
    const w = render();
    await flushPromises();
    await btn("Teilen")!.trigger("click");
    await flushPromises();
    expect(body().find("[role=alert]").exists()).toBe(false);
    expect(w.emitted("close")).toBeUndefined();
  });

  it("Fehler bei der Erzeugung: Meldung, erneut versuchen", async () => {
    renderPdf.mockRejectedValueOnce(new Error("kaputt"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    render();
    await flushPromises();

    expect(body().find("[role=alert]").text()).toBe(PDF_ERROR_TEXT);
    expect(saveBlob).not.toHaveBeenCalled();

    await btn("Erneut versuchen")!.trigger("click");
    await flushPromises();
    expect(renderPdf).toHaveBeenCalledTimes(2);
    expect(saveBlob).toHaveBeenCalledTimes(1);
  });

  it("Bild nicht ladbar: PDF ohne Bild", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render("/api/v1/images/abc");
    await flushPromises();

    expect(fetch).toHaveBeenCalledWith("/api/v1/images/abc", {
      signal: expect.any(AbortSignal),
    });
    const definition = renderPdf.mock.calls[0]![0] as { content: unknown };
    expect(JSON.stringify(definition.content)).not.toContain('"image"');
    expect(saveBlob).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      `PDF heruntergeladen. ${PDF_NO_IMAGE_TEXT}`,
      "warning",
    );
  });

  it("Bild hängt: nach dem Timeout PDF ohne Bild mit Hinweis im Sheet", async () => {
    vi.useFakeTimers();
    try {
      stubShare(async () => {});
      // Antwort kommt nie; nur der Abbruch beendet den Abruf
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (_url: string, init: RequestInit) =>
            new Promise((_resolve, reject) => {
              init.signal!.addEventListener("abort", () =>
                reject(new DOMException("abgebrochen", "AbortError")),
              );
            }),
        ),
      );
      vi.spyOn(console, "warn").mockImplementation(() => {});
      render("/api/v1/images/abc");
      await vi.advanceTimersByTimeAsync(PDF_IMAGE_TIMEOUT_MS - 1);
      expect(renderPdf).not.toHaveBeenCalled();
      expect(body().text()).toContain("PDF wird erstellt");

      await vi.advanceTimersByTimeAsync(1);
      await flushPromises();
      expect(renderPdf).toHaveBeenCalledTimes(1);
      const definition = renderPdf.mock.calls[0]![0] as { content: unknown };
      expect(JSON.stringify(definition.content)).not.toContain('"image"');
      expect(body().text()).toContain(PDF_NO_IMAGE_TEXT);
      expect(btn("Teilen")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
