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
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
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
import { aiApi, type AIImportResponse } from "@/api/ai";
import { useImportPages } from "@/composables/useImportPages";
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

/** Zwei Seiten aufnehmen, erkennen lassen, importieren. */
async function importTwoPages() {
  const blobs = addPages("1", "2");
  vi.mocked(aiApi.importImages).mockResolvedValue(aiRecipe);

  const w = mount(AIRecipeImport);
  await button(pane(w, 0), "Erkennen").trigger("click");
  await flushPromises();
  await button(w, "Rezept importieren").trigger("click");
  await flushPromises();
  return { w, blobs };
}

const created = (id: string) => ({ status: "created", detail: { id } });

beforeEach(() => {
  vi.resetAllMocks();
  useImportPages().resetImport();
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
    expect(w.text()).toContain("Rezept importieren"); // Ergebnis liegt vor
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
  it("Seiten, Text und Ergebnis bleiben erhalten", async () => {
    addPages("1", "2");
    vi.mocked(aiApi.importImages).mockResolvedValue(aiRecipe);
    const first = mount(AIRecipeImport);
    await first.find("textarea").setValue("Notiz");
    await button(pane(first, 0), "Erkennen").trigger("click");
    await flushPromises();
    first.unmount();

    const again = mount(AIRecipeImport);
    expect(again.findAll(".page-item")).toHaveLength(2);
    expect((again.find("textarea").element as HTMLTextAreaElement).value).toBe(
      "Notiz",
    );
    expect(again.text()).toContain("Rezept erkannt");
    expect(again.find(".recipe-preview h6").text()).toBe("Apfelkuchen");
    again.unmount();
  });

  it("geschlossen während der Erkennung: läuft weiter, Ergebnis beim Öffnen", async () => {
    addPages("1");
    const call = pendingCall();
    vi.mocked(aiApi.importImages).mockImplementation(call.impl);
    const first = mount(AIRecipeImport);
    await button(pane(first, 0), "Erkennen").trigger("click");
    first.unmount();

    call.resolve(aiRecipe);
    await flushPromises();

    const again = mount(AIRecipeImport);
    expect(call.signal()?.aborted).toBe(false);
    expect(again.find(".recipe-preview h6").text()).toBe("Apfelkuchen");
    again.unmount();
  });

  it("wieder geöffnet, solange die Erkennung läuft: Statuszeile steht", async () => {
    addPages("1");
    vi.mocked(aiApi.importImages).mockImplementation(pendingCall().impl);
    const first = mount(AIRecipeImport);
    await button(pane(first, 0), "Erkennen").trigger("click");
    first.unmount();

    const again = mount(AIRecipeImport);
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

    expect(w.find(".recipe-preview").exists()).toBe(false);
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
describe("AIRecipeImport: Rezept importieren", () => {
  it("legt das Rezept an, speichert die Seiten als Vorlage und öffnet die Bearbeitung", async () => {
    store.appendRecipe.mockResolvedValue(created("neu-1"));
    vi.mocked(imageApi.upload).mockResolvedValue({} as never);

    const { w, blobs } = await importTwoPages();

    expect(store.appendRecipe).toHaveBeenCalledOnce();
    expect(vi.mocked(imageApi.upload).mock.calls).toEqual([
      ["neu-1", blobs[0], "source"],
      ["neu-1", blobs[1], "source"],
    ]);
    expect(w.emitted("imported")).toHaveLength(1);
    expect(toast).toHaveBeenCalledWith(
      'Rezept "Apfelkuchen" importiert.',
      "success",
    );
    expect(push).toHaveBeenCalledWith("/edit/neu-1/apfelkuchen");
    expect(useImportPages().pages.value).toEqual([]);
    expect(w.text()).not.toContain("Rezept erkannt");
    w.unmount();
  });

  it("geschlossen während des Speicherns: kein zweiter POST, Meldung kommt, danach leer", async () => {
    addPages("1");
    vi.mocked(aiApi.importImages).mockResolvedValue(aiRecipe);
    vi.mocked(imageApi.upload).mockResolvedValue({} as never);
    let resolve!: (v: unknown) => void;
    store.appendRecipe.mockImplementation(
      () => new Promise((res) => (resolve = res)),
    );
    const first = mount(AIRecipeImport);
    await button(pane(first, 0), "Erkennen").trigger("click");
    await flushPromises();
    await button(first, "Rezept importieren").trigger("click");
    first.unmount(); // Sheet zu

    const again = mount(AIRecipeImport); // Sheet wieder auf
    expect(again.find("[role=status]").text()).toContain("gespeichert");
    const importButton = button(again, "Rezept importieren");
    expect(importButton.attributes("disabled")).toBeDefined();
    await importButton.trigger("click");
    again.unmount(); // und wieder zu

    resolve(created("neu-5"));
    await flushPromises();

    expect(store.appendRecipe).toHaveBeenCalledOnce();
    expect(toast).toHaveBeenCalledWith(
      'Rezept "Apfelkuchen" importiert.',
      "success",
    );
    expect(push).toHaveBeenCalledWith("/edit/neu-5/apfelkuchen");

    const after = mount(AIRecipeImport);
    expect(after.find(".recipe-preview").exists()).toBe(false);
    expect(after.findAll(".page-item")).toHaveLength(0);
    after.unmount();
  });

  it("Verwerfen leert Ergebnis und Rohantwort", async () => {
    addPages("1");
    vi.mocked(aiApi.importImages).mockResolvedValue(aiRecipe);
    const w = mount(AIRecipeImport);
    await button(pane(w, 0), "Erkennen").trigger("click");
    await flushPromises();

    await button(w, "Verwerfen").trigger("click");

    const state = useImportPages();
    expect(state.result.value).toBeNull();
    expect(state.rawJson.value).toBeNull();
    expect(state.pages.value).toHaveLength(1);
    w.unmount();
  });

  it("abgelehnt: Meldung im Dialog, Ergebnis und Seiten bleiben", async () => {
    store.appendRecipe.mockResolvedValue({
      status: "failed",
      error: new Error("403"),
    });

    const { w } = await importTwoPages();

    expect(w.emitted("imported")).toBeUndefined();
    expect(push).not.toHaveBeenCalled();
    expect(w.find(".alert-danger").text()).toContain("nicht angelegt");
    expect(w.text()).toContain("Rezept importieren");
    expect(useImportPages().pages.value).toHaveLength(2);
    w.unmount();
  });

  it("Text-Import öffnet die Bearbeitung ohne Upload", async () => {
    store.appendRecipe.mockResolvedValue(created("neu-3"));
    vi.mocked(aiApi.importText).mockResolvedValue(aiRecipe);
    // Seiten aus dem Foto-Weg dürfen beim Text-Import nicht hochgeladen werden
    addPages("1");

    const w = mount(AIRecipeImport);
    await w.find("textarea").setValue("Apfelkuchen: 3 Äpfel …");
    await button(pane(w, 1), "Erkennen").trigger("click");
    await flushPromises();
    await button(w, "Rezept importieren").trigger("click");
    await flushPromises();

    expect(imageApi.upload).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/edit/neu-3/apfelkuchen");
    w.unmount();
  });

  it("setzt die Hinweise der Seitenauswahl nach dem Import zurück", async () => {
    store.appendRecipe.mockResolvedValue(created("neu-4"));
    vi.mocked(imageApi.upload).mockResolvedValue({} as never);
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

    // Analyse und Import (der Hinweis bleibt bis dahin stehen)
    await button(pane(w, 0), "Erkennen").trigger("click");
    await flushPromises();
    await button(w, "Rezept importieren").trigger("click");
    await flushPromises();

    expect(w.find(".alert-warning").exists()).toBe(false);
    w.unmount();
  });
});
