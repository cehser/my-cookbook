import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { ref } from "vue";

// IndexedDB als Map (wie idbCleanup.spec.ts)
const idb = vi.hoisted(() => new Map<string, unknown>());
vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => structuredClone(idb.get(key))),
  set: vi.fn(async (key: string, value: unknown) => {
    idb.set(key, structuredClone(value));
  }),
  del: vi.fn(async (key: string) => {
    idb.delete(key);
  }),
  keys: vi.fn(async () => [...idb.keys()]),
}));

const store = vi.hoisted(() => ({ userSub: "user-a" as string | null }));
const push = vi.hoisted(() => vi.fn(async () => undefined));
const toast = vi.hoisted(() => vi.fn());

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
// Echte Helfer (isNavigationFailure), nur der Router ist ein Mock
vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRouter: () => ({ push }),
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ toast, showToast: toast }),
}));
vi.mock("@/auth/userManager", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/auth/userManager")>()),
  currentUserSub: vi.fn(async () => null),
}));
vi.mock("@/api/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/ai")>();
  return {
    ...actual,
    aiApi: { importImages: vi.fn(), importText: vi.fn() },
  };
});

import { aiApi, aiErrorMessage, type AIImportResponse } from "@/api/ai";
import { currentUserSub } from "@/auth/userManager";
import { useImportPages } from "@/composables/useImportPages";
import { useDraftIndex } from "@/composables/useDraftIndex";
import { findDraft } from "@/composables/useDraft";
import {
  consumeStaged,
  newRecipeUrl,
  resetStagedRecipes,
} from "@/composables/useNewRecipe";
import { readDraftImages } from "@/js/draftImages";
import type { ToastOptions } from "@/composables/useToast";
import ImportNotice from "./ImportNotice.vue";

const aiRecipe: AIImportResponse = {
  recipe: { recipe_name: "Apfelkuchen" },
  model: "m",
} as AIImportResponse;
const page = (text: string) => new Blob([text], { type: "image/jpeg" });

let wrapper: VueWrapper | null = null;

/** Empfänger einhängen (in der App: App.vue) */
function mountNotice() {
  wrapper = mount(ImportNotice);
}

/** Erkennung über den Text-Weg mit fertiger Antwort */
async function recognizeText() {
  vi.mocked(aiApi.importText).mockResolvedValue(aiRecipe);
  const state = useImportPages();
  state.textInput.value = "Apfelkuchen: 3 Äpfel …";
  await state.recognize("text");
  await flushPromises();
}

/** Zwei Seiten aufnehmen und erkennen lassen */
async function recognizeImages() {
  const blobs = [page("seite-1"), page("seite-2")];
  blobs.forEach((b) => useImportPages().addPage(b, page("t")));
  vi.mocked(aiApi.importImages).mockResolvedValue(aiRecipe);
  await useImportPages().recognize("images");
  await flushPromises();
  return blobs;
}

/** Letzter Toast: Text, Variante, Aktion */
function lastToast() {
  const call = toast.mock.calls.at(-1) as
    [string, string, ToastOptions | undefined] | undefined;
  if (!call) throw new Error("kein Toast");
  const [message, variant, options] = call;
  return {
    message,
    variant,
    action: options?.action,
    durationMs: options?.durationMs,
  };
}

/**
 * Echter Router hinter dem `push`-Mock: von `from` aus; `leave` = Antwort
 * eines Leave-Guards (false: „Weiter bearbeiten“, Navigation bleibt aus).
 */
async function realPush(from: string, leave: boolean) {
  const { createMemoryHistory, createRouter } = await import("vue-router");
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", component: { render: () => null } },
      { path: "/edit/:id", component: { render: () => null } },
    ],
  });
  await router.push(from);
  router.beforeEach((_to, current) =>
    current.path.startsWith("/edit") ? leave : true,
  );
  push.mockImplementation(((to: string) =>
    router.push(to)) as unknown as () => Promise<undefined>);
}

const draftKeys = () =>
  Object.keys(localStorage).filter((k) => k.startsWith("draft:"));

beforeEach(() => {
  vi.resetAllMocks();
  useImportPages().resetImport();
  localStorage.clear();
  idb.clear();
  resetStagedRecipes();
  store.userSub = "user-a";
  mountNotice();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.unstubAllGlobals();
});

describe("ImportNotice: Dialog geschlossen (W.66)", () => {
  it("Erfolg: neuer Entwurf auf Home, Toast mit „Öffnen“ zum Editor, Import geleert", async () => {
    const { drafts } = useDraftIndex(ref("user-a"));
    expect(drafts.value).toEqual([]);

    await recognizeText();

    // Index (Home „Entwürfe“) liest neu, Titel stimmt
    expect(drafts.value).toHaveLength(1);
    const [draft] = drafts.value;
    expect(draft).toMatchObject({ isNew: true, name: "Apfelkuchen" });
    expect(draftKeys()).toEqual([`draft:user-a:${draft.uuid}`]);
    // Text-Weg: keine Vorlage
    expect(idb.size).toBe(0);

    const t = lastToast();
    expect(t.message).toBe("Rezept erkannt: Apfelkuchen");
    expect(t.variant).toBe("success");
    expect(t.action?.label).toBe("Öffnen");
    t.action!.onClick();
    expect(push).toHaveBeenCalledWith(newRecipeUrl(draft.uuid, "Apfelkuchen"));

    // Wie nach openInEditor: Ergebnis und Eingabe weg, Rohantwort bleibt
    const state = useImportPages();
    expect(state.result.value).toBeNull();
    expect(state.textInput.value).toBe("");
    expect(state.rawJson.value).toContain("Apfelkuchen");
    expect(state.background.value).toBeNull();
  });

  it("Foto-Weg: Seiten als Vorlage am Entwurf, Seiten geleert", async () => {
    const blobs = await recognizeImages();

    const [key] = draftKeys();
    const uuid = key.split(":").at(-1)!;
    const images = await readDraftImages("user-a", uuid);
    expect(images?.sources).toHaveLength(2);
    expect(await images!.sources![0].text()).toBe(await blobs[0].text());
    expect(await images!.sources![1].text()).toBe(await blobs[1].text());
    expect(useImportPages().pages.value).toEqual([]);
  });

  it("Neuladen nach dem Ergebnis: Modulzustand weg, Entwurf bleibt", async () => {
    await recognizeText();
    const [key] = draftKeys();
    const uuid = key.split(":").at(-1)!;

    // Neuladen: Modulzustand frisch, nur localStorage bleibt
    wrapper!.unmount();
    wrapper = null;
    useImportPages().resetImport();
    vi.resetModules();
    const { useDraftIndex: freshIndex } =
      await import("@/composables/useDraftIndex");

    expect(freshIndex(ref("user-a")).drafts.value).toEqual([
      { uuid, isNew: true, name: "Apfelkuchen" },
    ]);
    expect(findDraft(uuid, "user-a")?.entry?.recipe.recipe_name).toBe(
      "Apfelkuchen",
    );
  });

  it("URL-Import mit Bild (W.65): Herkunftshinweis liegt für den Editor bereit, nicht im Entwurf", async () => {
    const url = "https://www.chefkoch.de/rezepte/1/zopf.html";
    vi.mocked(aiApi.importText).mockResolvedValue({
      ...aiRecipe,
      image_source: "jsonld",
      recipe: { recipe_name: "Apfelkuchen", imageurl: "https://img/x.jpg" },
    } as AIImportResponse);
    useImportPages().textInput.value = url;
    await useImportPages().recognize("text");
    await flushPromises();

    const [key] = draftKeys();
    const uuid = key.split(":").at(-1)!;
    expect(localStorage.getItem(key)).not.toContain("jsonld");
    // Öffnen über Toast oder Home: Editor nimmt die Vorlage samt Hinweis
    expect(consumeStaged(uuid)?.imageOrigin).toEqual({
      url: "https://img/x.jpg",
      source: "jsonld",
      pageUrl: url,
    });
  });

  it("ohne Herkunft: keine Vorlage im Speicher", async () => {
    await recognizeText();
    const uuid = draftKeys()[0].split(":").at(-1)!;
    expect(consumeStaged(uuid)).toBeNull();
  });

  it("Kaltstart: Nutzer noch nicht im Store, aus der Sitzung gelesen", async () => {
    store.userSub = null;
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    await recognizeText();
    expect(draftKeys()).toHaveLength(1);
    expect(draftKeys()[0]).toMatch(/^draft:user-a:/);
  });

  it("Fehler: Toast mit der Meldung und „Erneut versuchen“, kein Entwurf", async () => {
    const err = new Error("kaputt");
    vi.mocked(aiApi.importText).mockRejectedValue(err);
    useImportPages().textInput.value = "Apfelkuchen";
    await useImportPages().recognize("text");
    await flushPromises();

    const t = lastToast();
    expect(t.message).toBe(aiErrorMessage(err));
    expect(t.variant).toBe("danger");
    expect(t.action?.label).toBe("Erneut versuchen");
    // Länger als die üblichen 5 s (Nacharbeit 1)
    expect(t.durationMs).toBe(15_000);
    expect(draftKeys()).toEqual([]);
    // Dialog zeigt den Fehler beim Öffnen weiter
    expect(useImportPages().error.value).toBe(aiErrorMessage(err));

    vi.mocked(aiApi.importText).mockResolvedValue(aiRecipe);
    t.action!.onClick();
    await flushPromises();
    expect(aiApi.importText).toHaveBeenCalledTimes(2);
    expect(lastToast().message).toBe("Rezept erkannt: Apfelkuchen");
  });

  it("Abbruch: nichts, auch keine späte Antwort", async () => {
    let resolve!: (v: AIImportResponse) => void;
    vi.mocked(aiApi.importText).mockImplementation(
      () => new Promise((res) => (resolve = res)),
    );
    const state = useImportPages();
    state.textInput.value = "Apfelkuchen";
    const running = state.recognize("text");
    state.cancelRecognition();
    resolve(aiRecipe);
    await running;
    await flushPromises();

    expect(toast).not.toHaveBeenCalled();
    expect(draftKeys()).toEqual([]);
    expect(state.background.value).toBeNull();
  });

  it("ohne Nutzer: kein Entwurf, Ergebnis bleibt im Dialog, Toast führt dorthin", async () => {
    store.userSub = null;
    await recognizeText();

    expect(draftKeys()).toEqual([]);
    expect(useImportPages().result.value?.recipe_name).toBe("Apfelkuchen");
    const t = lastToast();
    expect(t.message).toBe("Rezept erkannt, im KI-Import öffnen.");
    expect(t.action?.label).toBe("Öffnen");

    t.action!.onClick();
    await flushPromises();
    expect(push).toHaveBeenCalledWith("/");
    expect(useImportPages().dialogOpen.value).toBe(true);
  });

  it("Entwurf nicht schreibbar (Speicher voll): Vorlage wieder entfernt, Ergebnis bleibt im Dialog", async () => {
    // Spy auf setItem greift in happy-dom nicht (Rule frontend.md)
    const real = localStorage;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => real.getItem(k),
      removeItem: (k: string) => real.removeItem(k),
      setItem: () => {
        throw new DOMException("voll", "QuotaExceededError");
      },
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await recognizeImages();

    expect(idb.size).toBe(0);
    expect(useImportPages().result.value?.recipe_name).toBe("Apfelkuchen");
    expect(useImportPages().pages.value).toHaveLength(2);
    expect(lastToast().message).toBe("Rezept erkannt, im KI-Import öffnen.");
  });

  it("Speicher voll und Aufräumen scheitert: Toast kommt trotzdem (Nacharbeit 1)", async () => {
    const real = localStorage;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => real.getItem(k),
      removeItem: (k: string) => real.removeItem(k),
      setItem: () => {
        throw new DOMException("voll", "QuotaExceededError");
      },
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { del } = await import("idb-keyval");
    vi.mocked(del).mockRejectedValue(new Error("IDB weg"));
    await recognizeImages();

    expect(lastToast().message).toBe("Rezept erkannt, im KI-Import öffnen.");
    expect(useImportPages().result.value?.recipe_name).toBe("Apfelkuchen");
  });

  it("Ablegen wirft unerwartet: Toast zum Dialog statt keiner (Nacharbeit 1)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.mocked(currentUserSub).mockResolvedValue("user-a");
    store.userSub = null;
    // Zugriff auf den Nutzer wirft (z. B. kaputter Store)
    Object.defineProperty(store, "userSub", {
      configurable: true,
      get: () => {
        throw new Error("kaputt");
      },
    });
    try {
      await recognizeText();
    } finally {
      Object.defineProperty(store, "userSub", {
        configurable: true,
        writable: true,
        value: "user-a",
      });
    }

    expect(lastToast().message).toBe("Rezept erkannt, im KI-Import öffnen.");
    expect(useImportPages().result.value?.recipe_name).toBe("Apfelkuchen");
  });
});

describe("ImportNotice: „Öffnen“ zum Dialog (Nacharbeit 1)", () => {
  /** Ergebnis ohne Entwurf (kein Nutzer): Toast führt zum Dialog */
  async function fallbackToast() {
    store.userSub = null;
    await recognizeText();
    return lastToast();
  }

  it("Navigation bleibt aus (Editor: „Weiter bearbeiten“): Dialog bleibt zu, nächste Erkennung wird Entwurf", async () => {
    await realPush("/edit/x", false);
    const t = await fallbackToast();

    t.action!.onClick();
    await flushPromises();
    expect(push).toHaveBeenCalledWith("/");
    expect(useImportPages().dialogOpen.value).toBe(false);

    // Weiterhin „Dialog zu“: Ergebnis wird Entwurf mit Toast
    store.userSub = "user-a";
    await recognizeText();
    expect(draftKeys()).toHaveLength(1);
    expect(lastToast().message).toBe("Rezept erkannt: Apfelkuchen");
  });

  it("aus dem Editor auf die Startseite: Dialog offen", async () => {
    await realPush("/edit/x", true);
    const t = await fallbackToast();
    t.action!.onClick();
    await flushPromises();
    expect(useImportPages().dialogOpen.value).toBe(true);
  });

  it("schon auf der Startseite (`duplicated`): Dialog offen", async () => {
    await realPush("/", true);
    const t = await fallbackToast();
    t.action!.onClick();
    await flushPromises();
    expect(useImportPages().dialogOpen.value).toBe(true);
  });
});

describe("ImportNotice: Dialog offen", () => {
  it("Editor wie heute: kein Entwurf vorher, kein Toast", async () => {
    useImportPages().dialogOpen.value = true;
    await recognizeText();

    expect(toast).not.toHaveBeenCalled();
    expect(draftKeys()).toEqual([]);
    expect(useImportPages().background.value).toBeNull();
    // Ergebnis für AIRecipeImport (→ openInEditor)
    expect(useImportPages().result.value?.recipe_name).toBe("Apfelkuchen");
  });
});
