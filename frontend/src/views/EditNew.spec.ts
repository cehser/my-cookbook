import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { computed, reactive, ref } from "vue";
import type { Recipe } from "@/types/recipe";

// 7.1: Anlegen erst beim Speichern (Modus „neu“) und Fotos im Entwurf
// (IndexedDB). Echte `useDraft`, `useDraftImages`, `draftImages`; die
// IndexedDB ist eine Map, die einen „Neustart“ (erneutes Mounten) übersteht.

const { store, toast, choose, confirm, router, route, current, leave, idb } =
  vi.hoisted(() => ({
    store: {
      settings: { role: "editor" },
      recipes: [] as Recipe[],
      userSub: "user-a" as string | null,
      listRevisions: {} as Record<string, string>,
      setRecipe: vi.fn(),
      appendRecipe: vi.fn(),
      loadCompleteRecipe: vi.fn(),
      uploadQueuedImages: vi.fn(),
      localStatus: (() => null) as (id: string) => "pending" | null,
      // Vorgemerkte Fotos (12.8); der Mock von `useRecipeHelper` macht das
      // Objekt reaktiv und legt es vor das Bild des Rezepts
      queuedPhotos: {} as Record<string, string>,
      noteQueuedPhoto(uuid: string, photo: Blob | null) {
        this.queuedPhotos[uuid] = photo ? `blob:queued-${uuid}` : "";
      },
    },
    toast: vi.fn(),
    choose: vi.fn(),
    confirm: vi.fn(),
    router: { push: vi.fn(), back: vi.fn(), replace: vi.fn() },
    route: { query: {} as Record<string, string> },
    current: { value: null as Recipe | null, picture: "" },
    leave: { guard: null as null | (() => Promise<boolean> | boolean) },
    idb: new Map<string, unknown>(),
  }));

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
vi.mock("@/js/idbUpdate", async () =>
  (await import("@/test/fakeIdbUpdate")).fakeIdbUpdate(idb),
);
vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ choose, confirm }),
}));
// Wie der echte Helfer: Ein Rezept, das nicht in der Liste steht, lädt er
// nicht (kein GET); `isLoaded` bleibt dann `false`
vi.mock("@/composables/useRecipeHelper", () => {
  store.queuedPhotos = reactive(store.queuedPhotos);
  return {
    useRecipeHelper: () => {
      const id = current.value?.recipe_uuid ?? "";
      const picture = current.picture;
      return {
        current_recipe: ref(current.value),
        isLoaded: ref(current.value !== null),
        loadedRevision: ref("rev-1"),
        loadFailed: ref(false),
        do_recalc: ref(false),
        selected: ref(0),
        picture_src: ref(""),
        // Vorgemerktes Foto vor dem Bild des Rezepts (wie der echte Helfer)
        own_picture_src: computed(() => store.queuedPhotos[id] ?? picture),
        setYieldsUnit: vi.fn(),
        setYieldsValue: vi.fn(),
        loadRecipe: vi.fn(),
      };
    },
  };
});
vi.mock("@/composables/useEditHistory", () => ({
  useEditHistory: (
    _s: unknown,
    loaded: { value: boolean },
    opts: { onLoaded?: () => void },
  ) => {
    queueMicrotask(() => loaded.value && opts.onLoaded?.());
    return {
      undo: vi.fn(),
      redo: vi.fn(),
      canUndo: ref(false),
      canRedo: ref(false),
      reset: vi.fn(),
    };
  },
}));
vi.mock("sortablejs", () => ({
  default: { create: () => ({ destroy() {} }) },
}));
vi.mock("vue-router", () => ({
  useRouter: () => router,
  useRoute: () => route,
  onBeforeRouteLeave: (g: () => Promise<boolean> | boolean) => {
    leave.guard = g;
  },
}));

import { LOCAL_PENDING_TEXT } from "@/js/appendFeedback";
import { NEW_RECIPE_EMPTY_TEXT, TITLE_MISSING_TEXT } from "@/js/recipeRows";
import { duplicateRecipe } from "@/js/recipes";
import {
  resetStagedRecipes,
  stageNewRecipe,
  writeNewRecipeDraft,
} from "@/composables/useNewRecipe";
import EditView from "./Edit.vue";
import { resetStorageQuota, STORAGE_LOW_TEXT } from "@/js/storageQuota";

const wrappers: VueWrapper[] = [];

/** Editor öffnen: `id` mit Kennzeichen „neu“ bzw. ein vorhandenes Rezept. */
async function open(
  id: string,
  { flagged = true, existing = null as Recipe | null } = {},
) {
  route.query = flagged ? { neu: "1" } : {};
  current.value = existing ? structuredClone(existing) : null;
  const w = mount(EditView, {
    props: { id },
    attachTo: document.body,
    global: {
      stubs: {
        RecipeDisplay: true,
        SourceImages: true,
        BModal: true,
        TagPicker: true,
      },
    },
  });
  wrappers.push(w);
  await flushPromises();
  return w;
}

type Vm = { current_recipe: Recipe };
const recipeOf = (w: VueWrapper) => (w.vm as unknown as Vm).current_recipe;
const statusText = (w: VueWrapper) =>
  w.find("[data-testid=edit-status]").text();
const save = async (w: VueWrapper) => {
  await w.find(".edit-save").trigger("click");
  await flushPromises();
};

async function chooseImage(w: VueWrapper, name = "foto.jpg") {
  const input = w.find("[data-testid=image-input]");
  Object.defineProperty(input.element, "files", {
    value: [new File(["bild"], name, { type: "image/jpeg" })],
    configurable: true,
  });
  await input.trigger("change");
  await flushPromises();
}

/** Inhalt eintragen: Titel, eine Zutat */
async function fill(w: VueWrapper, title = "Zwetschgenkuchen") {
  recipeOf(w).recipe_name = title;
  recipeOf(w).ingredients[0].name = "Zwetschgen";
  await flushPromises();
}

/** Verlassen über den Route-Guard mit der Wahl im Sheet */
async function leaveWith(choice: string | null) {
  choose.mockResolvedValue(choice);
  const result = await leave.guard!();
  await flushPromises();
  return result;
}

const draftKeys = () =>
  Object.keys(localStorage).filter((k) => k.startsWith("draft:"));
const idbKeys = () => [...idb.keys()].sort();
const draftEntry = (key: string) =>
  JSON.parse(localStorage.getItem(key)!) as {
    sub?: string;
    isNew?: boolean;
    recipe: Recipe;
  };

const EXISTING = {
  recipe_uuid: "r1",
  recipe_name: "Apfelkuchen",
  ingredients: [
    { name: "Äpfel", amounts: [{ amount: 3, unit: "" }], section: "" },
  ],
  steps: [],
  sections: [{ section: "" }],
  lastUpdated: "",
} as unknown as Recipe;

beforeEach(() => {
  vi.resetAllMocks();
  toast.mockReturnValue({ hide: vi.fn(), closed: new Promise(() => {}) });
  store.uploadQueuedImages.mockResolvedValue({
    uploaded: 1,
    dropped: 0,
    remaining: 0,
  });
  store.userSub = "user-a";
  store.recipes = [];
  for (const id of Object.keys(store.queuedPhotos)) {
    delete store.queuedPhotos[id];
  }
  current.picture = "";
  localStorage.clear();
  idb.clear();
  leave.guard = null;
  resetStagedRecipes();
});
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  document.body.innerHTML = "";
});

describe("Edit, Modus „neu“ (FAB)", () => {
  it("öffnet ohne Laden: leerer Titel mit Fokus, je eine leere Zutat- und Schrittzeile", async () => {
    const w = await open("n1");
    expect(store.loadCompleteRecipe).not.toHaveBeenCalled();
    expect(w.text()).not.toContain("konnte nicht geladen werden");
    expect(w.find("h1").text()).toBe("Neues Rezept");
    expect(recipeOf(w).recipe_uuid).toBe("n1");
    expect(recipeOf(w).recipe_name).toBe("");
    expect(document.activeElement?.id).toBe("v2-name");
    expect(w.findAll("[data-field=name]")).toHaveLength(1);
    expect(
      w.findAll("textarea[data-field=step], [data-field=step]").length,
    ).toBe(1);
    expect(statusText(w)).toBe("Nicht gespeichert");
  });

  it("nur geöffnet: still verlassen, kein POST, kein Entwurf", async () => {
    await open("n1");
    expect(await leave.guard!()).toBe(true);
    expect(choose).not.toHaveBeenCalled();
    wrappers.splice(0).forEach((x) => x.unmount());
    await flushPromises();
    expect(store.appendRecipe).not.toHaveBeenCalled();
    expect(draftKeys()).toEqual([]);
    expect(idbKeys()).toEqual([]);
  });

  it("Speichern ohne Zutat und Schritt gesperrt, mit Hinweis; ohne Titel ebenso", async () => {
    const w = await open("n1");
    recipeOf(w).recipe_name = "Nur Titel";
    await flushPromises();
    await save(w);
    expect(toast).toHaveBeenCalledWith(NEW_RECIPE_EMPTY_TEXT, "warning");

    recipeOf(w).recipe_name = " ";
    recipeOf(w).steps[0].step = "Backen";
    await save(w);
    expect(toast).toHaveBeenCalledWith(TITLE_MISSING_TEXT, "warning");
    expect(store.appendRecipe).not.toHaveBeenCalled();
  });

  it("Verwerfen lässt nichts zurück: kein POST, kein Entwurf, keine Fotos", async () => {
    const w = await open("n1");
    await fill(w);
    await chooseImage(w);
    expect(idbKeys()).toEqual(["draftImages:user-a:n1"]);

    expect(await leaveWith("discard")).toBe(true);
    wrappers.splice(0).forEach((x) => x.unmount());
    await flushPromises();

    expect(store.appendRecipe).not.toHaveBeenCalled();
    expect(store.recipes).toEqual([]);
    expect(draftKeys()).toEqual([]);
    expect(idbKeys()).toEqual([]);
  });

  it("Als Entwurf behalten: samt Foto, je Nutzer, als „neu“; wieder öffnen und speichern legt genau einmal an", async () => {
    const w = await open("n1");
    await fill(w);
    await chooseImage(w);
    expect(statusText(w)).toBe("Entwurf gesichert");

    const actions = () =>
      (choose.mock.calls[0][0] as { actions: { key: string }[] }).actions.map(
        (a) => a.key,
      );
    expect(await leaveWith("keep")).toBe(true);
    expect(actions()).toEqual(["save", "keep", "discard"]);
    expect((choose.mock.calls[0][0] as { title: string }).title).toBe(
      "Neues Rezept „Zwetschgenkuchen“ speichern?",
    );
    wrappers.splice(0).forEach((x) => x.unmount());
    expect(draftKeys()).toEqual(["draft:user-a:n1"]);
    expect(draftEntry("draft:user-a:n1")).toMatchObject({
      sub: "user-a",
      isNew: true,
      recipe: { recipe_name: "Zwetschgenkuchen" },
    });
    expect(store.appendRecipe).not.toHaveBeenCalled();

    // Wieder öffnen (Home „Entwürfe“): Rezept und Foto zurück
    const again = await open("n1");
    expect(recipeOf(again).recipe_name).toBe("Zwetschgenkuchen");
    expect(again.text()).toContain("Auswahl aufheben");
    expect(statusText(again)).toBe("Entwurf gesichert");

    store.appendRecipe.mockResolvedValue({
      status: "created",
      detail: { id: "n1" },
    });
    await save(again);

    expect(store.appendRecipe).toHaveBeenCalledOnce();
    expect(store.appendRecipe.mock.calls[0][0]).toMatchObject({
      recipe_uuid: "n1",
      recipe_name: "Zwetschgenkuchen",
      ingredients: [expect.objectContaining({ name: "Zwetschgen" })],
      // leere Schrittzeile fällt weg
      steps: [],
    });
    expect(toast).toHaveBeenCalledWith("Gespeichert.", "success");
    // Foto: aus dem Entwurf in die Upload-Vormerkung, Upload angestoßen
    expect(idbKeys()).toEqual(["imageUploads:user-a:n1"]);
    expect(store.uploadQueuedImages).toHaveBeenCalledOnce();
    expect(draftKeys()).toEqual([]);
    // Danach ein normales Rezept: Route ohne Kennzeichen, Kopf „Gespeichert“
    expect(router.replace).toHaveBeenCalledWith("/edit/n1/zwetschgenkuchen");
    expect(statusText(again)).toBe("Gespeichert");
    expect(again.find("h1").text()).toBe("Rezept bearbeiten");

    // Zweites Speichern: PUT statt zweitem POST
    store.setRecipe.mockResolvedValue({ status: "saved" });
    recipeOf(again).subtitle = "wie bei Oma";
    await flushPromises();
    await save(again);
    expect(store.appendRecipe).toHaveBeenCalledOnce();
    expect(store.setRecipe).toHaveBeenCalledOnce();
  });

  it("offline speichern: `local`, vorgemerkt, Fotos warten in der Upload-Vormerkung", async () => {
    store.appendRecipe.mockResolvedValue({ status: "local" });
    const w = await open("n1");
    await fill(w);
    await chooseImage(w);

    await save(w);

    expect(toast).toHaveBeenCalledWith(LOCAL_PENDING_TEXT, "warning");
    // Kein Upload jetzt: Das Rezept ist noch nicht auf dem Server
    expect(store.uploadQueuedImages).not.toHaveBeenCalled();
    expect(idbKeys()).toEqual(["imageUploads:user-a:n1"]);
    const queued = idb.get("imageUploads:user-a:n1") as {
      photo: { name: string; type: string };
    };
    expect(queued.photo).toMatchObject({
      name: "foto.jpg",
      type: "image/jpeg",
    });
    expect(router.replace).toHaveBeenCalledWith("/edit/n1/zwetschgenkuchen");
  });

  it("Speichern scheitert: bleibt neu, Entwurf und Foto bleiben", async () => {
    store.appendRecipe.mockResolvedValue({
      status: "failed",
      error: new Error("x"),
    });
    const w = await open("n1");
    await fill(w);
    await chooseImage(w);
    await save(w);
    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining("Rezept nicht angelegt"),
      "danger",
    );
    expect(idbKeys()).toEqual(["draftImages:user-a:n1"]);
    expect(w.find("h1").text()).toBe("Neues Rezept");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("Schutz: Kennzeichen an einer vorhandenen ID öffnet das Rezept normal", async () => {
    store.recipes = [EXISTING];
    const w = await open("r1", { existing: EXISTING });
    expect(w.find("h1").text()).toBe("Rezept bearbeiten");
    expect(recipeOf(w).recipe_name).toBe("Apfelkuchen");
  });
});

describe("Edit, Modus „neu“: KI-Import und Duplizieren", () => {
  it("KI-Import: erkanntes Rezept und Vorlage im Entwurf, Verlassen fragt", async () => {
    const page = new Blob(["seite"], { type: "image/jpeg" });
    const recipe = {
      ...EXISTING,
      recipe_uuid: "k1",
      recipe_name: "Erkannt",
    } as Recipe;
    stageNewRecipe(recipe, { sources: [page], changed: true });
    const w = await open("k1");

    expect(recipeOf(w).recipe_name).toBe("Erkannt");
    expect(
      w.findComponent({ name: "SourceImages" }).props("pages"),
    ).toHaveLength(1);
    expect(idbKeys()).toEqual(["draftImages:user-a:k1"]);
    expect(statusText(w)).not.toBe("Gespeichert");
    expect(store.appendRecipe).not.toHaveBeenCalled();

    // Speichern: anlegen, dann die Vorlage hochladen (vorgemerkt)
    store.appendRecipe.mockResolvedValue({
      status: "created",
      detail: { id: "k1" },
    });
    await save(w);
    const queued = idb.get("imageUploads:user-a:k1") as { sources: unknown[] };
    expect(queued.sources).toHaveLength(1);
    expect(store.uploadQueuedImages).toHaveBeenCalledOnce();
  });

  it("KI-Import als Entwurf (W.66, Dialog war zu): öffnet über den Link auf Home mit Rezept und Vorlage, ohne zweiten Eintrag, Verlassen fragt", async () => {
    const page = new Blob(["seite"], { type: "image/jpeg" });
    const recipe = {
      ...EXISTING,
      recipe_uuid: "k3",
      recipe_name: "Erkannt",
    } as Recipe;
    expect(await writeNewRecipeDraft("user-a", recipe, [page])).toBe("k3");
    expect(draftEntry("draft:user-a:k3")).toMatchObject({
      sub: "user-a",
      isNew: true,
    });

    // Link aus „Entwürfe“: newRecipeUrl, also ohne Vorlage im Speicher
    const w = await open("k3");
    expect(recipeOf(w).recipe_name).toBe("Erkannt");
    expect(
      w.findComponent({ name: "SourceImages" }).props("pages"),
    ).toHaveLength(1);
    expect(draftKeys()).toEqual(["draft:user-a:k3"]);
    expect(idbKeys()).toEqual(["draftImages:user-a:k3"]);
    expect(await leaveWith(null)).toBe(false);
    expect(choose).toHaveBeenCalledOnce();
  });

  it("KI-Import ohne Änderung verlassen: fragt (Ergebnis nicht still verwerfen)", async () => {
    stageNewRecipe({ ...EXISTING, recipe_uuid: "k2" } as Recipe, {
      changed: true,
    });
    await open("k2");
    expect(await leaveWith(null)).toBe(false);
    expect(choose).toHaveBeenCalledOnce();
  });

  it("Duplizieren: Kopie ohne Bilder, nur geöffnet still verlassen, kein POST", async () => {
    const copy = duplicateRecipe({
      ...EXISTING,
      first_image_id: "img-1",
      imageurl: "https://example.org/a.jpg",
      created_by: "user-b",
    } as Recipe);
    expect(copy.recipe_uuid).not.toBe("r1");
    expect(copy.recipe_name).toBe("Apfelkuchen (Kopie)");
    expect(copy.first_image_id).toBeUndefined();
    expect(copy.imageurl).toBeNull();
    expect(copy.created_by).toBeUndefined();

    stageNewRecipe(copy);
    const w = await open(copy.recipe_uuid);
    expect(recipeOf(w).recipe_name).toBe("Apfelkuchen (Kopie)");
    expect(await leave.guard!()).toBe(true);
    expect(store.appendRecipe).not.toHaveBeenCalled();
  });
});

describe("Edit: Fotos im Entwurf eines bestehenden Rezepts", () => {
  beforeEach(() => {
    store.recipes = [EXISTING];
  });

  it("nur Foto gewählt: Entwurf gesichert, behalten möglich, bleibt über das Schließen", async () => {
    const w = await open("r1", { flagged: false, existing: EXISTING });
    await chooseImage(w);
    expect(statusText(w)).toBe("Entwurf gesichert");
    // Mit dem Entwurf: seine Basis (12.4, E-B)
    expect(idbKeys()).toEqual(["draftBase:user-a:r1", "draftImages:user-a:r1"]);

    expect(await leaveWith("keep")).toBe(true);
    const sheet = choose.mock.calls[0][0] as {
      actions: { key: string }[];
      text?: string;
    };
    expect(sheet.actions.map((a) => a.key)).toContain("keep");
    expect(sheet.text).toBeUndefined();
    wrappers.splice(0).forEach((x) => x.unmount());
    expect(draftKeys()).toEqual(["draft:user-a:r1"]);

    const again = await open("r1", { flagged: false, existing: EXISTING });
    expect(again.text()).toContain("Auswahl aufheben");
    expect(statusText(again)).toBe("Entwurf gesichert");
  });

  it("12.4: Basis in draftBase: mit dem ersten Entwurf, weg mit dem Speichern", async () => {
    const w = await open("r1", { flagged: false, existing: EXISTING });
    recipeOf(w).recipe_name = "Geändert";
    await flushPromises();
    expect(await leaveWith("keep")).toBe(true);
    await flushPromises();

    expect(draftEntry("draft:user-a:r1")).toMatchObject({
      baseRevision: "rev-1",
    });
    expect(idb.get("draftBase:user-a:r1")).toMatchObject({
      sub: "user-a",
      uuid: "r1",
      revision: "rev-1",
      // Basis ist die geladene Fassung, nicht der Entwurf
      recipe: { recipe_name: EXISTING.recipe_name },
    });

    store.setRecipe.mockResolvedValue({ status: "saved" });
    await save(w);
    expect(draftKeys()).toEqual([]);
    expect(idbKeys()).toEqual([]);
  });

  it("12.4: Verwerfen beim Verlassen löscht die Basis mit", async () => {
    const w = await open("r1", { flagged: false, existing: EXISTING });
    recipeOf(w).recipe_name = "Geändert";
    await flushPromises();
    await leaveWith("keep");
    await flushPromises();
    expect(idbKeys()).toEqual(["draftBase:user-a:r1"]);

    await leaveWith("discard");
    await flushPromises();
    expect(draftKeys()).toEqual([]);
    expect(idbKeys()).toEqual([]);
  });

  it("Foto entfernen liegt ebenso im Entwurf", async () => {
    const w = await open("r1", { flagged: false, existing: EXISTING });
    // Entfernen braucht ein Bild: Zustand direkt setzen wie der Knopf
    (w.vm as unknown as { delete_image: boolean }).delete_image = true;
    await flushPromises();
    expect(idb.get("draftImages:user-a:r1")).toMatchObject({ photo: null });
  });

  it("IndexedDB nicht verfügbar: ehrlicher Hinweis, Status „Nicht gespeichert“, kein „Als Entwurf behalten“ nur fürs Foto", async () => {
    const { set } = await import("idb-keyval");
    vi.mocked(set).mockRejectedValue(new Error("QuotaExceeded"));
    const w = await open("r1", { flagged: false, existing: EXISTING });
    await chooseImage(w);
    expect(statusText(w)).toBe("Nicht gespeichert");
    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining("Foto nicht im Entwurf gesichert"),
      "warning",
    );
    await leaveWith(null);
    const sheet = choose.mock.calls[0][0] as { actions: { key: string }[] };
    expect(sheet.actions.map((a) => a.key)).toEqual(["save", "discard"]);
  });

  it("über der Obergrenze: nicht im Entwurf, Hinweis", async () => {
    const w = await open("r1", { flagged: false, existing: EXISTING });
    const input = w.find("[data-testid=image-input]");
    const big = new File(["x"], "gross.jpg", { type: "image/jpeg" });
    Object.defineProperty(big, "size", { value: 26 * 1024 * 1024 });
    Object.defineProperty(input.element, "files", {
      value: [big],
      configurable: true,
    });
    await input.trigger("change");
    await flushPromises();
    expect(idbKeys()).toEqual([]);
    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining("höchstens 25 MB"),
      "warning",
    );
    expect(statusText(w)).toBe("Nicht gespeichert");
  });

  it("Nutzerwechsel: Entwurf und Fotos eines anderen Nutzers bleiben unsichtbar", async () => {
    // user-b hat einen Entwurf samt Foto
    store.userSub = "user-b";
    const b = await open("r1", { flagged: false, existing: EXISTING });
    recipeOf(b).recipe_name = "Fremd";
    await chooseImage(b);
    expect(await leaveWith("keep")).toBe(true);
    wrappers.splice(0).forEach((x) => x.unmount());

    store.userSub = "user-a";
    const a = await open("r1", { flagged: false, existing: EXISTING });
    expect(recipeOf(a).recipe_name).toBe("Apfelkuchen");
    expect(a.text()).not.toContain("Auswahl aufheben");
    expect(statusText(a)).toBe("Gespeichert");
    // Der fremde Entwurf bleibt unangetastet
    expect(draftKeys()).toEqual(["draft:user-b:r1"]);
    expect(idbKeys()).toEqual(["draftBase:user-b:r1", "draftImages:user-b:r1"]);
  });
});

describe("Edit: vorgemerktes Foto und Speicher (12.8)", () => {
  const preview = (w: VueWrapper) => w.find(".edit-image img");

  afterEach(() => {
    vi.unstubAllGlobals();
    resetStorageQuota();
  });

  it.each(["saved", "local"] as const)(
    "nach dem Speichern zeigt der Editor das vorgemerkte Foto (%s)",
    async (status) => {
      store.setRecipe.mockResolvedValue({ status });
      current.picture = "/i/img-alt";
      const w = await open("r1", { flagged: false, existing: EXISTING });
      expect(preview(w).attributes("src")).toBe("/i/img-alt");

      await chooseImage(w);
      await save(w);

      expect(idbKeys()).toContain("imageUploads:user-a:r1");
      // Felder leer, Vorschau aus der Upload-Vormerkung statt `committedPhoto`
      expect(w.text()).not.toContain("Auswahl aufheben");
      expect(preview(w).attributes("src")).toBe("blob:queued-r1");
    },
  );

  it.each(["saved", "local"] as const)(
    "Foto entfernt und gespeichert: Platzhalter statt Serverfoto (%s)",
    async (status) => {
      store.setRecipe.mockResolvedValue({ status });
      current.picture = "/i/img-alt";
      const w = await open("r1", { flagged: false, existing: EXISTING });
      const remove = w
        .findAll(".edit-image button")
        .find((b) => b.text() === "Entfernen")!;
      await remove.trigger("click");
      await save(w);

      expect(idb.get("imageUploads:user-a:r1")).toMatchObject({ photo: null });
      expect(store.queuedPhotos.r1).toBe("");
      expect(preview(w).exists()).toBe(false);
      expect(w.find(".edit-image-empty").exists()).toBe(true);
      expect(w.text()).not.toContain("Wird beim Speichern entfernt.");
      // Kein „Entfernen“ mehr auf dem Platzhalter
      expect(
        w.findAll(".edit-image button").some((b) => b.text() === "Entfernen"),
      ).toBe(false);
    },
  );

  it("wenig Speicher frei: Hinweis beim Wählen eines Fotos, einmal je Seitenladen", async () => {
    resetStorageQuota();
    vi.stubGlobal("navigator", {
      ...navigator,
      storage: {
        estimate: vi.fn(async () => ({ quota: 100, usage: 90 })),
      },
    });
    const w = await open("r1", { flagged: false, existing: EXISTING });

    await chooseImage(w, "a.jpg");
    await chooseImage(w, "b.jpg");

    const warnings = toast.mock.calls.filter(([t]) => t === STORAGE_LOW_TEXT);
    expect(warnings).toEqual([[STORAGE_LOW_TEXT, "warning"]]);
  });

  it("genug Speicher bzw. ohne API: kein Hinweis", async () => {
    resetStorageQuota();
    vi.stubGlobal("navigator", { ...navigator, storage: undefined });
    const w = await open("r1", { flagged: false, existing: EXISTING });
    await chooseImage(w);
    expect(toast).not.toHaveBeenCalledWith(STORAGE_LOW_TEXT, "warning");
  });
});

describe("Edit: verlinktes Bild entfernen (E6, U.25)", () => {
  const LINK = "https://example.org/a.jpg";
  const LINKED = { ...EXISTING, imageurl: LINK } as Recipe;
  const editImage = (w: VueWrapper) => w.find(".edit-image");
  const removeButton = (w: VueWrapper) =>
    w.findAll(".edit-image button").find((b) => b.text() === "Entfernen");
  const hint = (w: VueWrapper) => w.findComponent({ name: "LinkedImageHint" });

  beforeEach(() => {
    store.recipes = [LINKED];
    current.picture = LINK;
    (store as { canEdit?: boolean }).canEdit = true;
  });
  afterEach(() => {
    delete (store as { canEdit?: boolean }).canEdit;
  });

  async function openAndRemove() {
    const w = await open("r1", { flagged: false, existing: LINKED });
    expect(hint(w).exists()).toBe(true);
    await removeButton(w)!.trigger("click");
    await flushPromises();
    return w;
  }

  it.each(["saved", "local"] as const)(
    "Entfernen markiert erst, Speichern sendet `imageurl` leer (%s)",
    async (status) => {
      store.setRecipe.mockResolvedValue({ status });
      const w = await openAndRemove();
      // Vorgemerkt wie bei einem Foto: Vorschau leer, Hinweis weg, im Entwurf
      expect(w.text()).toContain("Wird beim Speichern entfernt.");
      expect(editImage(w).find("img").exists()).toBe(false);
      expect(hint(w).exists()).toBe(false);
      expect(recipeOf(w).imageurl).toBe(LINK);
      expect(idb.get("draftImages:user-a:r1")).toMatchObject({ photo: null });
      expect(statusText(w)).toBe("Entwurf gesichert");

      await save(w);

      expect(store.setRecipe).toHaveBeenCalledWith(
        expect.objectContaining({ imageurl: null }),
        expect.anything(),
      );
      expect(recipeOf(w).imageurl).toBeNull();
      expect(editImage(w).find("img").exists()).toBe(false);
      expect(w.text()).not.toContain("Wird beim Speichern entfernt.");
      expect(hint(w).exists()).toBe(false);
      expect(statusText(w)).not.toBe("Nicht gespeichert");
      expect(w.find(".edit-save").attributes("disabled")).toBeDefined();
    },
  );

  it("„Behalten“ nimmt das Entfernen zurück: nichts zu speichern, Link bleibt", async () => {
    const w = await openAndRemove();
    const keep = w
      .findAll(".edit-image-note button")
      .find((b) => b.text() === "Behalten")!;
    await keep.trigger("click");
    await flushPromises();

    expect(hint(w).exists()).toBe(true);
    // Keine Entwurfsfotos mehr; eine Basis (12.4) nur, solange ein Entwurf liegt
    expect(idbKeys().filter((k) => !k.startsWith("draftBase:"))).toEqual([]);
    expect(idbKeys().includes("draftBase:user-a:r1")).toBe(
      draftKeys().includes("draft:user-a:r1"),
    );
    expect(statusText(w)).toBe("Gespeichert");
  });

  it("Verwerfen beim Verlassen: Markierung und Entwurf weg, Link unverändert", async () => {
    const w = await openAndRemove();
    expect(await leaveWith("discard")).toBe(true);
    expect(idbKeys()).toEqual([]);
    expect(recipeOf(w).imageurl).toBe(LINK);
    expect(store.setRecipe).not.toHaveBeenCalled();
  });

  it("Entwurf: Markierung übersteht das Schließen, Speichern leert danach den Link", async () => {
    await openAndRemove();
    expect(await leaveWith("keep")).toBe(true);
    wrappers.splice(0).forEach((x) => x.unmount());

    const again = await open("r1", { flagged: false, existing: LINKED });
    expect(again.text()).toContain("Wird beim Speichern entfernt.");
    expect(hint(again).exists()).toBe(false);

    store.setRecipe.mockResolvedValue({ status: "saved" });
    await save(again);
    expect(store.setRecipe).toHaveBeenCalledWith(
      expect.objectContaining({ imageurl: null }),
      expect.anything(),
    );
  });

  it("Speichern scheitert: Link und Markierung bleiben, „Behalten“ holt das Bild zurück", async () => {
    // Gesendeten Stand beim Aufruf festhalten (das Objekt ist der Editor)
    const sent: unknown[] = [];
    store.setRecipe.mockImplementation(async (r: Recipe) => {
      sent.push(r.imageurl);
      return { status: "failed", error: new Error("x") };
    });
    const w = await openAndRemove();
    await save(w);

    expect(sent).toEqual([null]);
    expect(recipeOf(w).imageurl).toBe(LINK);
    expect(w.text()).toContain("Wird beim Speichern entfernt.");
  });

  it("Modus „neu“ (KI-Import mit Bild-Link): Entfernen, Anlegen ohne `imageurl`", async () => {
    const sent: unknown[] = [];
    store.appendRecipe.mockImplementation(async (r: Recipe) => {
      sent.push(r.imageurl);
      return { status: "created", detail: { id: "k3" } };
    });
    stageNewRecipe({ ...LINKED, recipe_uuid: "k3" } as Recipe, {
      changed: true,
    });
    const w = await open("k3");
    expect(recipeOf(w).imageurl).toBe(LINK);
    // Neues Rezept: kein Hinweis „Bild nur verlinkt“, aber „Entfernen“
    expect(hint(w).exists()).toBe(false);
    await removeButton(w)!.trigger("click");
    await flushPromises();

    await save(w);

    expect(sent).toEqual([null]);
    expect(recipeOf(w).imageurl).toBeNull();
  });

  describe("Herkunft des Bilds beim KI-Import per URL (W.65)", () => {
    const origin = (source: "jsonld" | "og" | "ai") => ({
      url: LINK,
      source,
      pageUrl: "https://www.chefkoch.de/rezepte/1/x.html",
    });
    const note = (w: VueWrapper) => w.find(".edit-image-origin");

    async function openImported(source: "jsonld" | "og" | "ai" | null) {
      stageNewRecipe({ ...LINKED, recipe_uuid: "k4" } as Recipe, {
        changed: true,
        imageOrigin: source ? origin(source) : null,
      });
      return open("k4");
    }

    it.each([
      ["jsonld", "Bild aus den Seitenangaben von chefkoch.de"],
      ["og", "Bild aus den Seitenangaben von chefkoch.de"],
      ["ai", "Bild von der KI gefunden"],
    ] as const)("Hinweis an der Vorschau (%s)", async (source, text) => {
      const w = await openImported(source);
      expect(editImage(w).find("img").exists()).toBe(true);
      expect(note(w).text()).toBe(text);
    });

    it("Weg über den Entwurf (W.66, Dialog war zu): Rezept aus dem Entwurf, Hinweis aus der Vorlage", async () => {
      // Wie saveAsDraft: Entwurf schreiben, Vorlage mit Herkunft bereitlegen
      const imported = {
        ...LINKED,
        recipe_uuid: "k5",
        recipe_name: "Aus dem Entwurf",
      } as Recipe;
      await writeNewRecipeDraft("user-a", imported);
      stageNewRecipe(
        { ...imported, recipe_name: "Vorlage" },
        { changed: true, imageOrigin: origin("jsonld") },
      );
      const w = await open("k5");

      expect(recipeOf(w).recipe_name).toBe("Aus dem Entwurf");
      expect(note(w).text()).toBe("Bild aus den Seitenangaben von chefkoch.de");
      expect(draftKeys()).toEqual(["draft:user-a:k5"]);
    });

    it("ohne Herkunft kein Hinweis", async () => {
      const w = await openImported(null);
      expect(editImage(w).find("img").exists()).toBe(true);
      expect(note(w).exists()).toBe(false);
    });

    it("Entfernen blendet ihn aus, auch nach „Behalten“", async () => {
      const w = await openImported("jsonld");
      await removeButton(w)!.trigger("click");
      await flushPromises();
      expect(note(w).exists()).toBe(false);
      await w
        .findAll(".edit-image-note button")
        .find((b) => b.text() === "Behalten")!
        .trigger("click");
      await flushPromises();
      expect(editImage(w).find("img").exists()).toBe(true);
      expect(note(w).exists()).toBe(false);
    });

    it("Ersetzen blendet ihn aus, auch nach „Auswahl aufheben“", async () => {
      const w = await openImported("ai");
      await chooseImage(w);
      expect(note(w).exists()).toBe(false);
      await w
        .findAll(".edit-image button")
        .find((b) => b.text() === "Auswahl aufheben")!
        .trigger("click");
      await flushPromises();
      expect(note(w).exists()).toBe(false);
    });

    it("nach dem Speichern weg, nicht im Rezept", async () => {
      const sent: Recipe[] = [];
      store.appendRecipe.mockImplementation(async (r: Recipe) => {
        sent.push(JSON.parse(JSON.stringify(r)) as Recipe);
        return { status: "created", detail: { id: "k4" } };
      });
      const w = await openImported("og");
      expect(note(w).exists()).toBe(true);
      await save(w);
      expect(sent).toHaveLength(1);
      // Weder Herkunft noch Seite im Rezept (die Vorlage hat keine `source_url`)
      const json = JSON.stringify(sent[0]);
      expect(json).not.toContain(origin("og").pageUrl);
      expect(Object.values(sent[0])).not.toContain("og");
      expect(Object.keys(sent[0])).not.toEqual(
        expect.arrayContaining(["imageOrigin"]),
      );
      expect(sent[0].imageurl).toBe(LINK);
      expect(note(w).exists()).toBe(false);
    });
  });

  it("Foto ersetzt den Link: Speichern sendet `imageurl` leer (kein Download)", async () => {
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const w = await open("r1", { flagged: false, existing: LINKED });
    await chooseImage(w);
    await save(w);
    expect(store.setRecipe).toHaveBeenCalledWith(
      expect.objectContaining({ imageurl: null }),
      expect.anything(),
    );
    expect(idbKeys()).toEqual(["imageUploads:user-a:r1"]);
  });
});
