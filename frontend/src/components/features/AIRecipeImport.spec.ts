import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  flushPromises,
  mount,
  type DOMWrapper,
  type VueWrapper,
} from "@vue/test-utils";

const store = vi.hoisted(() => ({
  settings: { role: "editor" },
  appendRecipe: vi.fn(),
}));
const push = vi.hoisted(() => vi.fn());

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/api/images", () => ({ imageApi: { upload: vi.fn() } }));
vi.mock("@/api/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/ai")>();
  return {
    ...actual,
    aiApi: { importImages: vi.fn(), importText: vi.fn() },
  };
});

vi.mock("@/js/imageResize", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/js/imageResize")>();
  return { ...actual, resizeImage: vi.fn() };
});

import { imageApi } from "@/api/images";
import { ImageResizeError, resizeImage } from "@/js/imageResize";
import { imageOriginText } from "@/js/linkedImage";
import { aiApi, type AIImportResponse } from "@/api/ai";
import { useImportPages } from "@/composables/useImportPages";
import { consumeStaged } from "@/composables/useNewRecipe";
import AIRecipeImport from "./AIRecipeImport.vue";

const aiRecipe = { recipe: { recipe_name: "Apfelkuchen" }, model: "m" };
const page = (text: string) => new Blob([text], { type: "image/jpeg" });

function button(w: VueWrapper | DOMWrapper<Element>, label: string) {
  const b = w.findAll("button").find((x) => x.text().includes(label));
  if (!b) throw new Error(`Button „${label}“ fehlt`);
  return b;
}

/** Reiter 0 = Fotos, 1 = Text oder Link (beide gerendert). */
const pane = (w: VueWrapper, i: 0 | 1) => w.findAll(".tab-pane")[i];

/** Seiten direkt in den Zustand legen; liefert die Blobs in Reihenfolge. */
function addPages(...texts: string[]) {
  const blobs = texts.map(page);
  blobs.forEach((b) => useImportPages().addPage(b, page("t")));
  return blobs;
}

/** Antwort, die erst auf Zuruf kommt; Abbruch über das Signal → AbortError. */
function pendingCall() {
  let resolve!: (value: AIImportResponse) => void;
  let signal: AbortSignal | undefined;
  const impl = (_input: unknown, opts?: { signal?: AbortSignal }) =>
    new Promise<AIImportResponse>((res, rej) => {
      resolve = res;
      signal = opts?.signal;
      signal?.addEventListener("abort", () =>
        rej(new DOMException("aborted", "AbortError")),
      );
    });
  return {
    impl,
    resolve: (v: AIImportResponse) => resolve(v),
    signal: () => signal,
  };
}

/** Zwei Seiten aufnehmen und bei offenem Dialog erkennen lassen. */
async function recognizeTwoPages() {
  const blobs = addPages("1", "2");
  vi.mocked(aiApi.importImages).mockResolvedValue(aiRecipe);

  const w = mount(AIRecipeImport);
  await button(pane(w, 0), "Erkennen").trigger("click");
  await flushPromises();
  return { w, blobs };
}

/** Ziel der Navigation: Editor im Modus „neu“ (7.1) */
const NEW_EDITOR = /^\/edit\/[0-9a-f-]{36}\/apfelkuchen\?neu=1$/;

/**
 * Erkennung bei geschlossenem Dialog, ohne dass ein Entwurf entstand (hier
 * fehlt `ImportNotice`, wie ohne Sitzung, W.66); liefert den wieder geöffneten.
 */
async function recognizedWhileClosed() {
  addPages("1");
  const call = pendingCall();
  vi.mocked(aiApi.importImages).mockImplementation(call.impl);
  const first = mount(AIRecipeImport);
  await button(pane(first, 0), "Erkennen").trigger("click");
  closeDialog(first);
  call.resolve(aiRecipe);
  await flushPromises();
  return { again: openDialog(), call };
}

/** Wie das Sheet in HomeView: Inhalt nur bei offenem Dialog gemountet */
function openDialog() {
  useImportPages().dialogOpen.value = true;
  return mount(AIRecipeImport);
}

function closeDialog(w: VueWrapper) {
  useImportPages().dialogOpen.value = false;
  w.unmount();
}

beforeEach(() => {
  vi.resetAllMocks();
  useImportPages().resetImport();
  // Gemountet heißt offen (Sheet); geschlossen nur über closeDialog
  useImportPages().dialogOpen.value = true;
});

describe("AIRecipeImport: Rohantwort (JSON)", () => {
  /** Text erkennen lassen; liefert den Dialog mit Ergebnis. */
  async function recognizeAs(role: string) {
    store.settings.role = role;
    vi.mocked(aiApi.importText).mockResolvedValue(aiRecipe);
    const w = mount(AIRecipeImport);
    await w.find("textarea").setValue("Apfelkuchen: 3 Äpfel …");
    await button(pane(w, 1), "Erkennen").trigger("click");
    await flushPromises();
    // Direkt in den Editor; die Rohantwort bleibt zur Fehlersuche stehen
    expect(push).toHaveBeenCalledOnce();
    return w;
  }

  it("nur für admin", async () => {
    const w = await recognizeAs("admin");
    expect(w.text()).toContain("Rohantwort (JSON) anzeigen");
    expect(w.find("pre").text()).toContain("Apfelkuchen");
    w.unmount();
  });

  it("nicht für editor", async () => {
    const w = await recognizeAs("editor");
    expect(w.text()).not.toContain("Rohantwort");
    w.unmount();
  });

  afterAll(() => {
    store.settings.role = "editor";
  });
});

describe("AIRecipeImport: Texte (A-02)", () => {
  it("Reiter und Knöpfe tragen verschiedene Texte, ein Verb „Erkennen“", () => {
    addPages("1");
    const w = mount(AIRecipeImport);
    const tabs = w.findAll("[role=tab]").map((t) => t.text());
    expect(tabs).toEqual(["Fotos", "Text oder Link"]);
    const labels = w.findAll("button:not([role=tab])").map((b) => b.text());
    expect(labels).toContain("Seite hinzufügen");
    expect(labels).not.toContain("Fotos");
    expect(labels.filter((l) => l.includes("Erkennen"))).toHaveLength(2);
    expect(w.text()).not.toMatch(/extrahieren|KI-Import|AI-Rezept/);
    w.unmount();
  });

  it("Hinweis „in Lesereihenfolge“ steht vor der Auswahl", () => {
    const w = mount(AIRecipeImport);
    const html = pane(w, 0).html();
    expect(html.indexOf("Lesereihenfolge")).toBeLessThan(
      html.indexOf("Fotos wählen"),
    );
    w.unmount();
  });
});

describe("AIRecipeImport: Schließen und Wiederöffnen", () => {
  // AppSheet mountet den Inhalt nur bei offenem Dialog: Schließen = unmount.
  it("Seiten und Text bleiben erhalten", async () => {
    addPages("1", "2");
    const first = mount(AIRecipeImport);
    await first.find("textarea").setValue("Notiz");
    first.unmount();

    const again = mount(AIRecipeImport);
    expect(again.findAll(".page-item")).toHaveLength(2);
    expect((again.find("textarea").element as HTMLTextAreaElement).value).toBe(
      "Notiz",
    );
    again.unmount();
  });

  it("geschlossen während der Erkennung: läuft weiter, ohne Entwurf Ergebnis beim Öffnen, „In den Editor“", async () => {
    const { again, call } = await recognizedWhileClosed();
    expect(call.signal()?.aborted).toBe(false);
    // Ende bei geschlossenem Dialog gemeldet (ImportNotice legt den Entwurf an)
    expect(useImportPages().background.value).toEqual({
      ok: true,
      from: "images",
    });
    // Kein Sprung ohne Zutun, solange der Dialog zu war
    expect(push).not.toHaveBeenCalled();
    expect(again.text()).toContain("Rezept erkannt: Apfelkuchen");

    await button(again, "In den Editor").trigger("click");
    await flushPromises();
    expect(push.mock.calls[0][0]).toMatch(NEW_EDITOR);
    expect(again.emitted("imported")).toHaveLength(1);
    expect(store.appendRecipe).not.toHaveBeenCalled();
    again.unmount();
  });

  it("wieder geöffnet, solange die Erkennung läuft: Statuszeile steht", async () => {
    addPages("1");
    vi.mocked(aiApi.importImages).mockImplementation(pendingCall().impl);
    const first = mount(AIRecipeImport);
    await button(pane(first, 0), "Erkennen").trigger("click");
    closeDialog(first);

    const again = openDialog();
    expect(again.find("[role=status]").text()).toContain("Rezept wird erkannt");
    again.unmount();
  });
});

describe("AIRecipeImport: Erkennung läuft (A-03)", () => {
  it("zeigt die Statuszeile mit Dauerhinweis und sperrt die Knöpfe", async () => {
    addPages("1");
    const call = pendingCall();
    vi.mocked(aiApi.importImages).mockImplementation(call.impl);
    const w = mount(AIRecipeImport);
    expect(w.text()).not.toContain("Rezept wird erkannt");

    await button(pane(w, 0), "Erkennen").trigger("click");

    const status = w.find("[role=status]");
    expect(status.text()).toContain("Rezept wird erkannt");
    expect(status.text()).toContain("zwei Minuten");
    expect(button(pane(w, 0), "Erkennen").attributes("disabled")).toBeDefined();

    call.resolve(aiRecipe);
    await flushPromises();
    expect(w.text()).not.toContain("Rezept wird erkannt");
    w.unmount();
  });

  it("Abbrechen bricht den Request ab und behält die Seiten", async () => {
    const blobs = addPages("1", "2");
    const call = pendingCall();
    vi.mocked(aiApi.importImages).mockImplementation(call.impl);
    const w = mount(AIRecipeImport);
    await button(pane(w, 0), "Erkennen").trigger("click");

    await button(w, "Abbrechen").trigger("click");
    await flushPromises();

    expect(call.signal()?.aborted).toBe(true);
    expect(w.text()).not.toContain("Rezept wird erkannt");
    expect(w.find(".alert-danger").exists()).toBe(false);
    expect(useImportPages().pages.value.map((p) => p.blob)).toEqual(blobs);
    expect(
      button(pane(w, 0), "Erkennen").attributes("disabled"),
    ).toBeUndefined();
    w.unmount();
  });

  it("eine späte Antwort nach dem Abbruch wird verworfen", async () => {
    addPages("1");
    let resolve!: (v: AIImportResponse) => void;
    // Antwort ignoriert das Signal (Request schon unterwegs)
    vi.mocked(aiApi.importImages).mockImplementation(
      () => new Promise((res) => (resolve = res)),
    );
    const w = mount(AIRecipeImport);
    await button(pane(w, 0), "Erkennen").trigger("click");
    await button(w, "Abbrechen").trigger("click");

    resolve(aiRecipe);
    await flushPromises();

    expect(w.text()).not.toContain("Rezept erkannt");
    expect(push).not.toHaveBeenCalled();
    w.unmount();
  });
});

describe("AIRecipeImport: Seitenreihenfolge (A-04)", () => {
  it("◀▶ ändert die Reihenfolge im Request", async () => {
    const [a, b, c] = addPages("a", "b", "c");
    vi.mocked(aiApi.importImages).mockResolvedValue(aiRecipe);
    const w = mount(AIRecipeImport);

    await w.find('[aria-label="Seite 1 nach hinten"]').trigger("click");
    await w.find('[aria-label="Seite 3 nach vorn"]').trigger("click");
    await button(pane(w, 0), "Erkennen").trigger("click");
    await flushPromises();

    expect(vi.mocked(aiApi.importImages).mock.calls[0][0]).toEqual([b, c, a]);
    w.unmount();
  });

  it("erste Seite nicht nach vorn, letzte nicht nach hinten", () => {
    addPages("a", "b");
    const w = mount(AIRecipeImport);
    const disabled = (label: string) =>
      w.find(`[aria-label="${label}"]`).attributes("disabled") !== undefined;
    expect(disabled("Seite 1 nach vorn")).toBe(true);
    expect(disabled("Seite 1 nach hinten")).toBe(false);
    expect(disabled("Seite 2 nach vorn")).toBe(false);
    expect(disabled("Seite 2 nach hinten")).toBe(true);
    w.unmount();
  });
});

// Ablauf im Detail: composables/useRecipeImport.spec.ts. Hier die Verdrahtung.
describe("AIRecipeImport: Erkennen → Editor (7.1, A-02)", () => {
  it("bei offenem Dialog direkt in den Editor (Modus „neu“): kein POST, kein Upload, Zustand leer", async () => {
    const { w } = await recognizeTwoPages();

    expect(store.appendRecipe).not.toHaveBeenCalled();
    expect(imageApi.upload).not.toHaveBeenCalled();
    expect(w.emitted("imported")).toHaveLength(1);
    expect(push).toHaveBeenCalledOnce();
    expect(push.mock.calls[0][0]).toMatch(NEW_EDITOR);
    expect(useImportPages().pages.value).toEqual([]);
    expect(useImportPages().result.value).toBeNull();
    // Kein Entwurf und kein Toast über ImportNotice (W.66)
    expect(useImportPages().background.value).toBeNull();
    expect(w.text()).not.toContain("Rezept importieren");
    w.unmount();
  });

  it("Verwerfen leert Ergebnis und Rohantwort, Seiten bleiben", async () => {
    const { again } = await recognizedWhileClosed();

    await button(again, "Verwerfen").trigger("click");

    const state = useImportPages();
    expect(state.result.value).toBeNull();
    expect(state.rawJson.value).toBeNull();
    expect(state.pages.value).toHaveLength(1);
    expect(push).not.toHaveBeenCalled();
    again.unmount();
  });

  it("Text-Weg: in den Editor ohne Upload", async () => {
    vi.mocked(aiApi.importText).mockResolvedValue(aiRecipe);
    addPages("1");

    const w = mount(AIRecipeImport);
    await w.find("textarea").setValue("Apfelkuchen: 3 Äpfel …");
    await button(pane(w, 1), "Erkennen").trigger("click");
    await flushPromises();

    expect(imageApi.upload).not.toHaveBeenCalled();
    expect(push.mock.calls[0][0]).toMatch(NEW_EDITOR);
    w.unmount();
  });

  it.each([
    ["jsonld", "https://bilder.example/a.jpg", true],
    [null, "https://bilder.example/a.jpg", false],
    ["og", null, false],
  ] as const)(
    "URL-Import: Herkunft des Bilds (%s, Bild %s) geht in den Editor (W.65)",
    async (source, imageurl, expected) => {
      vi.mocked(aiApi.importText).mockResolvedValue({
        recipe: { recipe_name: "Apfelkuchen", imageurl },
        model: "m",
        image_source: source,
      });
      const w = mount(AIRecipeImport);
      await w.find("textarea").setValue(" https://rezepte.example/apfel ");
      await button(pane(w, 1), "Erkennen").trigger("click");
      await flushPromises();

      const id = String(push.mock.calls[0][0]).split("/")[2];
      const origin = consumeStaged(id)?.imageOrigin;
      expect(origin).toEqual(
        expected
          ? {
              url: imageurl,
              source,
              pageUrl: "https://rezepte.example/apfel",
            }
          : null,
      );
      w.unmount();
    },
  );

  it.each([
    ["Text", "Apfelkuchen, Bild https://bilder.example/a.jpg"],
    ["HTML", '<html><img src="https://bilder.example/a.jpg"></html>'],
  ])(
    "%s-Import: KI-Bild geht mit Herkunft „ai“ in den Editor (W.69)",
    async (_kind, text) => {
      vi.mocked(aiApi.importText).mockResolvedValue({
        recipe: {
          recipe_name: "Apfelkuchen",
          imageurl: "https://bilder.example/a.jpg",
        },
        model: "m",
        image_source: "ai",
      });
      const w = mount(AIRecipeImport);
      await w.find("textarea").setValue(text);
      await button(pane(w, 1), "Erkennen").trigger("click");
      await flushPromises();

      const id = String(push.mock.calls[0][0]).split("/")[2];
      const origin = consumeStaged(id)?.imageOrigin;
      expect(origin).toEqual({
        url: "https://bilder.example/a.jpg",
        source: "ai",
        pageUrl: "",
      });
      expect(imageOriginText(origin!)).toBe("Bild von der KI gefunden");
      w.unmount();
    },
  );

  it("setzt die Hinweise der Seitenauswahl danach zurück", async () => {
    vi.mocked(aiApi.importImages).mockResolvedValue(aiRecipe);
    vi.mocked(resizeImage)
      .mockResolvedValueOnce({ blob: page("1"), thumbnail: page("t") })
      .mockRejectedValueOnce(new ImageResizeError("HEIC nicht lesbar"));

    const w = mount(AIRecipeImport);
    const input = w.find('input[type="file"]');
    Object.defineProperty(input.element, "files", {
      value: [new File(["a"], "a.jpg"), new File(["b"], "b.heic")],
      configurable: true,
    });
    await input.trigger("change");
    await flushPromises();
    expect(w.find(".alert-warning").text()).toContain("HEIC nicht lesbar");

    await button(pane(w, 0), "Erkennen").trigger("click");
    await flushPromises();

    expect(w.find(".alert-warning").exists()).toBe(false);
    w.unmount();
  });
});
