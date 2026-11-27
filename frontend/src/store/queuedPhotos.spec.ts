import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

/**
 * Anzeige vorgemerkter Fotos (12.8): Object-URLs aus der Upload-Vormerkung
 * über einer IndexedDB-Map, freigegeben nach Upload, Verwerfen und Löschen.
 */
const idb = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  sub: "user-a" as string | null,
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn(async (k: string) => structuredClone(idb.data.get(k))),
  set: vi.fn(async (k: string, v: unknown) => {
    idb.data.set(k, structuredClone(v));
  }),
  del: vi.fn(async (k: string) => {
    idb.data.delete(k);
  }),
  delMany: vi.fn(async (keys: string[]) => {
    for (const k of keys) idb.data.delete(k);
  }),
  keys: vi.fn(async () => [...idb.data.keys()]),
  update: vi.fn(async (k: string, fn: (old: unknown) => unknown) => {
    idb.data.set(k, structuredClone(fn(structuredClone(idb.data.get(k)))));
  }),
}));
vi.mock("@/js/idbUpdate", () => ({
  updateOrDelete: vi.fn(
    async (k: string, fn: (old: unknown) => unknown): Promise<void> => {
      const next = fn(structuredClone(idb.data.get(k)));
      if (next === undefined) idb.data.delete(k);
      else idb.data.set(k, structuredClone(next));
    },
  ),
}));
vi.mock("@/auth/userManager", () => ({
  currentUserSub: vi.fn(async () => idb.sub),
}));
vi.mock("@/auth/session", () => ({
  ensureAuth: vi.fn(async () => "valid"),
  isAuthenticated: vi.fn(async () => true),
  loginFollows: vi.fn(() => false),
  currentUserSub: vi.fn(async () => idb.sub),
}));
vi.mock("@/api/images", () => ({
  imageApi: {
    list: vi.fn(async () => []),
    upload: vi.fn(async () => ({ id: "img-server" })),
    delete: vi.fn(async () => undefined),
  },
}));
vi.mock("@/store/idbCleanup", () => ({
  scheduleIdbCleanup: vi.fn(() => null),
}));
vi.mock("@/api/recipes", () => ({
  recipeApi: {
    get: vi.fn(),
    delete: vi.fn(async () => undefined),
  },
}));

import { get } from "idb-keyval";
import { imageApi } from "@/api/images";
import { ensureAuth, isAuthenticated } from "@/auth/session";
import { scheduleIdbCleanup, type CleanupReport } from "@/store/idbCleanup";
import { queueImageUploads } from "@/js/draftImages";
import { queueUpdate } from "@/store/pendingUpdates";
import { useRecipeStore } from "@/store/recipeStore";
import {
  noteQueuedPhoto,
  refreshQueuedPhotos,
  resetQueuedPhotos,
  type QueuedPhotoUrls,
} from "@/store/queuedPhotos";
import type { Recipe } from "@/types/recipe";

const jpeg = (text: string) => new Blob([text], { type: "image/jpeg" });

const recipe = (uuid: string, extra: Partial<Recipe> = {}) =>
  ({
    recipe_uuid: uuid,
    recipe_name: uuid,
    ingredients: [{ name: "Mehl" }],
    steps: [{ step: "Backen" }],
    sections: [],
    ...extra,
  }) as unknown as Recipe;

let created = 0;
let createObjectURL: ReturnType<typeof vi.spyOn>;
let revokeObjectURL: ReturnType<typeof vi.spyOn>;

let urls: QueuedPhotoUrls = {};
const apply = (next: QueuedPhotoUrls) => {
  urls = next;
};
const refresh = (sub: string | null = "user-a") =>
  refreshQueuedPhotos(sub, apply);

beforeEach(() => {
  vi.resetAllMocks();
  idb.data.clear();
  idb.sub = "user-a";
  created = 0;
  urls = {};
  resetQueuedPhotos();
  createObjectURL = vi
    .spyOn(URL, "createObjectURL")
    .mockImplementation(() => `blob:test/${++created}`);
  revokeObjectURL = vi
    .spyOn(URL, "revokeObjectURL")
    .mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  resetQueuedPhotos();
  vi.restoreAllMocks();
});

describe("refreshQueuedPhotos", () => {
  it("Foto als Object-URL, Entfernen als leer, ohne Foto-Änderung nichts", async () => {
    await queueImageUploads("user-a", "r1", { photo: jpeg("a") });
    await queueImageUploads("user-a", "r2", { photo: null });
    await queueImageUploads("user-a", "r3", { sources: [jpeg("s")] });

    await refresh();

    expect(urls).toEqual({ r1: "blob:test/1", r2: "" });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("fremder `sub` unsichtbar, ohne `sub` nichts", async () => {
    await queueImageUploads("user-b", "r1", { photo: jpeg("b") });
    await refresh();
    expect(urls).toEqual({});
    await queueImageUploads("user-a", "r2", { photo: jpeg("a") });
    await refresh(null);
    expect(urls).toEqual({});
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("unverändertes Foto behält seine URL, ein neues ersetzt und gibt frei", async () => {
    await queueImageUploads("user-a", "r1", { photo: jpeg("a") });
    await refresh();
    await refresh();
    expect(urls).toEqual({ r1: "blob:test/1" });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    await queueImageUploads("user-a", "r1", { photo: jpeg("b") });
    await refresh();
    expect(urls).toEqual({ r1: "blob:test/2" });
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
  });

  it("Vormerkung weg (Upload durch, verworfen): URL freigegeben", async () => {
    await queueImageUploads("user-a", "r1", { photo: jpeg("a") });
    await refresh();
    idb.data.clear();
    await refresh();
    expect(urls).toEqual({});
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
  });

  it("Vormerkung vor 12.8 (ohne Kennung) bleibt lesbar und stabil", async () => {
    await queueImageUploads("user-a", "r1", { photo: jpeg("a") });
    const key = "imageUploads:user-a:r1";
    const { photoId: _, ...legacy } = idb.data.get(key) as {
      photoId?: string;
    };
    idb.data.set(key, legacy);
    await refresh();
    await refresh();
    expect(urls).toEqual({ r1: "blob:test/1" });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("eben vorgemerktes Foto (`noteQueuedPhoto`) behält beim Lesen seine URL", async () => {
    const photo = jpeg("a");
    const id = await queueImageUploads("user-a", "r1", { photo });
    noteQueuedPhoto({ uuid: "r1", photo, id: id! }, apply);
    expect(urls).toEqual({ r1: "blob:test/1" });
    await refresh();
    expect(urls).toEqual({ r1: "blob:test/1" });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("während eines Abgleichs vorgemerkt: die ältere Lesung verdrängt das neue Foto nicht (Nacharbeit 1)", async () => {
    await queueImageUploads("user-a", "r1", { photo: jpeg("alt") });
    await refresh();
    expect(urls).toEqual({ r1: "blob:test/1" });

    // Abgleich liest den alten Eintrag, die Antwort kommt erst später
    const key = "imageUploads:user-a:r1";
    const stale = structuredClone(idb.data.get(key));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(get).mockClear();
    vi.mocked(get).mockImplementationOnce(async () => {
      await gate;
      return stale;
    });
    const running = refresh();
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(1));

    // Editor speichert ein neues Foto und zeigt es sofort
    const photo = jpeg("neu");
    const id = await queueImageUploads("user-a", "r1", { photo });
    noteQueuedPhoto({ uuid: "r1", photo, id: id! }, apply);
    expect(urls).toEqual({ r1: "blob:test/2" });

    release();
    await running;

    expect(urls).toEqual({ r1: "blob:test/2" });
    expect(revokeObjectURL).not.toHaveBeenCalledWith("blob:test/2");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
    expect(createObjectURL).toHaveBeenCalledTimes(2);
  });

  it("gleichzeitige Aufrufe: ein Nachlauf, keine doppelten URLs", async () => {
    await queueImageUploads("user-a", "r1", { photo: jpeg("a") });
    await Promise.all([refresh(), refresh(), refresh()]);
    expect(urls).toEqual({ r1: "blob:test/1" });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});

describe("Store: vorgemerkte Fotos", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  async function storeWithPhoto() {
    const store = useRecipeStore();
    store.userSub = "user-a";
    store.recipes = [recipe("r1", { first_image_id: "img-old" })];
    await queueImageUploads("user-a", "r1", { photo: jpeg("neu") });
    await store.refreshQueuedPhotos();
    expect(store.queuedPhotos).toEqual({ r1: "blob:test/1" });
    return store;
  }

  it("nach dem Upload: Serverfoto, URL freigegeben", async () => {
    const store = await storeWithPhoto();

    await store.uploadQueuedImages();

    expect(store.recipes[0].first_image_id).toBe("img-server");
    expect(store.queuedPhotos).toEqual({});
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
  });

  it("neues Foto während des Uploads (W.86): Anzeige bleibt beim neuen, kein Serverfoto dazwischen", async () => {
    const store = await storeWithPhoto();
    const shown: (string | undefined)[] = [];
    store.$subscribe(() => shown.push(store.queuedPhotos.r1), {
      flush: "sync",
    });
    let next: Promise<unknown> | undefined;
    vi.mocked(imageApi.upload).mockImplementationOnce(async () => {
      // Editor speichert ein neueres Foto (`commit`): vormerken, zeigen, anstoßen
      const photo = jpeg("neuer");
      const id = await queueImageUploads("user-a", "r1", { photo });
      store.noteQueuedPhoto("r1", photo, id!);
      next = store.uploadQueuedImages();
      return { id: "img-server-alt" } as never;
    });

    await store.uploadQueuedImages();

    expect(store.queuedPhotos).toEqual({ r1: "blob:test/2" });
    expect(shown.every((url) => !!url)).toBe(true);
    expect(revokeObjectURL).not.toHaveBeenCalledWith("blob:test/2");

    await next;
    expect(store.recipes[0].first_image_id).toBe("img-server");
    expect(store.queuedPhotos).toEqual({});
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/2");
  });

  it("Upload wartet auf offene Änderung: Foto bleibt sichtbar", async () => {
    const store = await storeWithPhoto();
    await queueUpdate("user-a", recipe("r1"), {
      recipe: recipe("r1"),
      revision: "rev-1",
    });

    await store.uploadQueuedImages();

    expect(store.queuedPhotos).toEqual({ r1: "blob:test/1" });
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it("„Meine verwerfen“: Upload-Vormerkung weg, URL freigegeben", async () => {
    const store = await storeWithPhoto();
    await queueUpdate("user-a", recipe("r1", { recipe_name: "lokal" }), {
      recipe: recipe("r1"),
      revision: "rev-1",
    });
    await store.refreshUpdates();

    await store.discardMine("r1");

    expect(idb.data.has("imageUploads:user-a:r1")).toBe(false);
    expect(store.queuedPhotos).toEqual({});
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
  });

  it("Rezept gelöscht (`forgetImages`): URL freigegeben", async () => {
    const store = await storeWithPhoto();

    await store.forgetImages("r1");

    expect(store.queuedPhotos).toEqual({});
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
  });

  it("nach dem Neuladen (`loadAllOnce`, offline): vorgemerktes Foto aus der IndexedDB", async () => {
    vi.mocked(ensureAuth).mockResolvedValue("offline");
    await queueImageUploads("user-a", "r1", { photo: jpeg("neu") });
    await queueImageUploads("user-a", "r2", { photo: null });
    const store = useRecipeStore();
    expect(store.queuedPhotos).toEqual({});

    await store.loadAllOnce();

    await vi.waitFor(() =>
      expect(store.queuedPhotos).toEqual({ r1: "blob:test/1", r2: "" }),
    );
  });

  it("Aufräumen entfernt verwaiste Upload-Vormerkung: URL freigegeben", async () => {
    vi.mocked(ensureAuth).mockResolvedValue("offline");
    await queueImageUploads("user-a", "r1", { photo: jpeg("neu") });
    vi.mocked(scheduleIdbCleanup).mockImplementationOnce(async () => {
      idb.data.delete("imageUploads:user-a:r1");
      return { uploads: 1 } as CleanupReport;
    });
    const store = useRecipeStore();

    await store.loadAllOnce();

    await vi.waitFor(() => {
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
      expect(store.queuedPhotos).toEqual({});
    });
  });

  it("„Meine als Kopie behalten“: Foto wandert zur Kopie (neue Kennung), alte URL freigegeben", async () => {
    vi.mocked(ensureAuth).mockResolvedValue("offline");
    vi.mocked(isAuthenticated).mockResolvedValue(false);
    const store = await storeWithPhoto();
    await queueUpdate("user-a", recipe("r1", { recipe_name: "lokal" }), {
      recipe: recipe("r1"),
      revision: "rev-1",
    });
    // Eintrag als Konflikt markieren (wie nach einem 409)
    const entries = idb.data.get("pendingUpdates") as Record<string, unknown>[];
    idb.data.set(
      "pendingUpdates",
      entries.map((e) => ({
        ...e,
        state: "conflict",
        server: recipe("r1", { recipe_name: "Server" }),
        serverRevision: "rev-2",
      })),
    );
    await store.refreshUpdates();
    const before = idb.data.get("imageUploads:user-a:r1") as {
      photoId: string;
    };

    const result = await store.keepAsCopy("r1");

    expect(result.status).toBe("copied");
    const copyId = (result as { recipe: Recipe }).recipe.recipe_uuid;
    const moved = idb.data.get(`imageUploads:user-a:${copyId}`) as {
      photoId: string;
    };
    expect(moved.photoId).toBeTruthy();
    expect(moved.photoId).not.toBe(before.photoId);
    expect(idb.data.has("imageUploads:user-a:r1")).toBe(false);
    expect(store.queuedPhotos).toEqual({ [copyId]: "blob:test/2" });
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
  });
});
