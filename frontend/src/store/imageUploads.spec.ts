import { beforeEach, describe, expect, it, vi } from "vitest";

// Upload-Vormerkung der Fotos (7.1) über eine IndexedDB als Map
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
vi.mock("@/js/idbUpdate", async () =>
  (await import("@/test/fakeIdbUpdate")).fakeIdbUpdate(idb),
);
vi.mock("@/api/images", () => ({
  imageApi: {
    list: vi.fn(async () => []),
    delete: vi.fn(async () => undefined),
    upload: vi.fn(async () => ({ id: "img-new" })),
  },
}));

import { ApiError } from "@/api/client";
import { imageApi } from "@/api/images";
import {
  forgetRecipeImages,
  queueImageUploads,
  readDraftImages,
  writeDraftImages,
  DraftImagesTooLargeError,
  MAX_DRAFT_IMAGE_BYTES,
} from "@/js/draftImages";
import { uploadQueuedImages } from "@/store/imageUploads";

const jpeg = (text: string, name?: string) =>
  name
    ? new File([text], name, { type: "image/jpeg" })
    : new Blob([text], { type: "image/jpeg" });
const textOf = (b: unknown) => (b as Blob).text();

beforeEach(() => {
  vi.resetAllMocks();
  idb.clear();
  vi.mocked(imageApi.list).mockResolvedValue([]);
  vi.mocked(imageApi.upload).mockResolvedValue({ id: "img-new" } as never);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("draftImages", () => {
  it("Fotos im Entwurf: je Nutzer, Foto mit Namen, Vorlagen in Reihenfolge", async () => {
    await writeDraftImages("user-a", "r1", {
      photo: jpeg("foto", "foto.jpg"),
      sources: [jpeg("s1"), jpeg("s2")],
    });
    const back = await readDraftImages("user-a", "r1");
    expect((back!.photo as File).name).toBe("foto.jpg");
    expect(await textOf(back!.photo)).toBe("foto");
    expect(await Promise.all(back!.sources!.map(textOf))).toEqual(["s1", "s2"]);
    // anderer Nutzer sieht nichts
    expect(await readDraftImages("user-b", "r1")).toBeNull();
  });

  it("ohne Änderung: Eintrag entfällt; über der Grenze: nichts geschrieben", async () => {
    await writeDraftImages("user-a", "r1", { photo: null });
    expect([...idb.keys()]).toEqual(["draftImages:user-a:r1"]);
    await writeDraftImages("user-a", "r1", {});
    expect([...idb.keys()]).toEqual([]);

    const big = jpeg("x");
    Object.defineProperty(big, "size", { value: MAX_DRAFT_IMAGE_BYTES + 1 });
    await expect(
      writeDraftImages("user-a", "r1", { photo: big }),
    ).rejects.toBeInstanceOf(DraftImagesTooLargeError);
    expect([...idb.keys()]).toEqual([]);
  });
});

describe("forgetRecipeImages", () => {
  it("entfernt Entwurfsfotos und Upload-Vormerkung des Rezepts, andere bleiben", async () => {
    await writeDraftImages("user-a", "r1", { photo: jpeg("a") });
    await queueImageUploads("user-a", "r1", { photo: jpeg("b") });
    await queueImageUploads("user-a", "r2", { photo: jpeg("c") });
    await forgetRecipeImages("user-a", "r1");
    expect([...idb.keys()]).toEqual(["imageUploads:user-a:r2"]);
  });
});

describe("uploadQueuedImages", () => {
  const onPhoto = vi.fn();
  const run = (skip: string[] = []) =>
    uploadQueuedImages({ sub: "user-a", skip: new Set(skip), onPhoto });

  it("vorgemerktes (noch nicht angelegtes) Rezept wartet, danach Upload: Foto ersetzt, Vorlagen als source", async () => {
    await queueImageUploads("user-a", "n1", {
      photo: jpeg("foto", "foto.jpg"),
      sources: [jpeg("s1")],
    });

    expect(await run(["n1"])).toEqual({
      uploaded: 0,
      dropped: 0,
      remaining: 0,
    });
    expect(imageApi.upload).not.toHaveBeenCalled();

    vi.mocked(imageApi.list).mockResolvedValue([{ id: "alt" }] as never);
    expect(await run()).toMatchObject({ uploaded: 1 });
    expect(imageApi.delete).toHaveBeenCalledWith("n1", "alt");
    const calls = vi.mocked(imageApi.upload).mock.calls;
    expect(calls.map((c) => [c[0], c[2]])).toEqual([
      ["n1", undefined],
      ["n1", "source"],
    ]);
    expect(onPhoto).toHaveBeenCalledWith("n1", "img-new");
    expect([...idb.keys()]).toEqual([]);
  });

  it("fremde Vormerkungen bleiben unberührt", async () => {
    await queueImageUploads("user-b", "r9", { photo: jpeg("b") });
    await run();
    expect(imageApi.upload).not.toHaveBeenCalled();
    expect([...idb.keys()]).toEqual(["imageUploads:user-b:r9"]);
  });

  it("Ausfall nach dem Foto: Rest bleibt vorgemerkt, nächster Lauf lädt nur den Rest", async () => {
    await queueImageUploads("user-a", "r1", {
      photo: jpeg("foto"),
      sources: [jpeg("s1"), jpeg("s2")],
    });
    vi.mocked(imageApi.upload)
      .mockResolvedValueOnce({ id: "img-new" } as never)
      .mockResolvedValueOnce({ id: "s-1" } as never)
      .mockRejectedValueOnce(new TypeError("offline"));
    expect(await run()).toMatchObject({ uploaded: 0, remaining: 1 });

    vi.mocked(imageApi.upload).mockResolvedValue({ id: "s-2" } as never);
    vi.mocked(imageApi.upload).mockClear();
    expect(await run()).toMatchObject({ uploaded: 1, remaining: 0 });
    const calls = vi.mocked(imageApi.upload).mock.calls;
    expect(calls).toHaveLength(1);
    expect(await textOf(calls[0][1])).toBe("s2");
    expect(calls[0][2]).toBe("source");
  });

  it("Rezept gelöscht (404): Vormerkung entfällt", async () => {
    await queueImageUploads("user-a", "weg", { photo: jpeg("foto") });
    vi.mocked(imageApi.list).mockRejectedValue(new ApiError(404, ""));
    expect(await run()).toMatchObject({ dropped: 1 });
    expect([...idb.keys()]).toEqual([]);
  });

  it("weitere Vormerkung ergänzt: neueres Foto ersetzt, Vorlagen kommen hinzu", async () => {
    await queueImageUploads("user-a", "r1", {
      photo: jpeg("alt"),
      sources: [jpeg("s1")],
    });
    await queueImageUploads("user-a", "r1", {
      photo: jpeg("neu"),
      sources: [jpeg("s2")],
    });
    await run();
    const calls = vi.mocked(imageApi.upload).mock.calls;
    expect(await Promise.all(calls.map((c) => textOf(c[1])))).toEqual([
      "neu",
      "s1",
      "s2",
    ]);
  });

  describe("Änderungen während eines Laufs (W.86)", () => {
    const key = "imageUploads:user-a:r1";
    type StoredBlob = { data: ArrayBuffer; id?: string };
    type Stored = { photo?: StoredBlob | null; sources?: StoredBlob[] };
    const stored = () => idb.get(key) as Stored | undefined;
    const decode = (b: StoredBlob) => new TextDecoder().decode(b.data);
    const uploaded = () =>
      Promise.all(
        vi.mocked(imageApi.upload).mock.calls.map((c) => textOf(c[1])),
      );
    /** Beim nächsten Upload zuerst `action` (Nutzer im Editor), dann `result` */
    const during = (
      action: () => Promise<unknown>,
      result: () => Promise<unknown> = async () => ({ id: "img-alt" }),
    ) =>
      vi.mocked(imageApi.upload).mockImplementationOnce(async () => {
        await action();
        return (await result()) as never;
      });

    it("neues Foto während des Uploads des alten: bleibt vorgemerkt, der nächste Lauf lädt es hoch", async () => {
      await queueImageUploads("user-a", "r1", { photo: jpeg("alt") });
      let next: Promise<unknown> | undefined;
      // Editor speichert ein neues Foto und stößt den Upload an (`commit`)
      during(async () => {
        await queueImageUploads("user-a", "r1", { photo: jpeg("neu") });
        next = run();
      });

      expect(await run()).toMatchObject({ uploaded: 1 });
      expect(decode(stored()!.photo!)).toBe("neu");

      expect(await next).toMatchObject({ uploaded: 1 });
      expect(await uploaded()).toEqual(["alt", "neu"]);
      expect(onPhoto).toHaveBeenLastCalledWith("r1", "img-new");
      expect(idb.has(key)).toBe(false);
    });

    it("„Foto entfernt“ während des Uploads: bleibt vorgemerkt", async () => {
      await queueImageUploads("user-a", "r1", { photo: jpeg("alt") });
      during(() => queueImageUploads("user-a", "r1", { photo: null }));

      await run();
      expect(stored()!.photo).toBeNull();

      vi.mocked(imageApi.list).mockResolvedValue([{ id: "img-alt" }] as never);
      expect(await run()).toMatchObject({ uploaded: 1 });
      expect(imageApi.delete).toHaveBeenCalledWith("r1", "img-alt");
      expect(onPhoto).toHaveBeenLastCalledWith("r1", undefined);
      expect(idb.has(key)).toBe(false);
    });

    it("Vorlagenseite während des Laufs angehängt: bleibt, nur die hochgeladenen entfallen", async () => {
      await queueImageUploads("user-a", "r1", {
        photo: jpeg("foto"),
        sources: [jpeg("s1")],
      });
      during(() =>
        queueImageUploads("user-a", "r1", { sources: [jpeg("s2")] }),
      );

      expect(await run()).toMatchObject({ uploaded: 1 });
      expect(stored()!.photo).toBeUndefined();
      expect(stored()!.sources!.map(decode)).toEqual(["s2"]);

      vi.mocked(imageApi.upload).mockClear();
      await run();
      expect(await uploaded()).toEqual(["s2"]);
      expect(idb.has(key)).toBe(false);
    });

    it("Vorlagenseiten ohne Kennung (vor W.86): per Position, neue bleiben", async () => {
      await queueImageUploads("user-a", "r1", {
        sources: [jpeg("s1"), jpeg("s2")],
      });
      const legacy = stored()!;
      idb.set(key, {
        ...legacy,
        sources: legacy.sources!.map(({ id: _, ...s }) => s),
      });
      during(() =>
        queueImageUploads("user-a", "r1", { sources: [jpeg("s3")] }),
      );

      await run();

      expect(await uploaded()).toEqual(["s1", "s2"]);
      expect(stored()!.sources!.map(decode)).toEqual(["s3"]);
    });

    it("Client-Fehler beim alten Foto, neues währenddessen vorgemerkt: neues bleibt, Rest des Laufs entfällt", async () => {
      await queueImageUploads("user-a", "r1", {
        photo: jpeg("alt"),
        sources: [jpeg("s1")],
      });
      during(
        () => queueImageUploads("user-a", "r1", { photo: jpeg("neu") }),
        async () => {
          throw new ApiError(413, "");
        },
      );

      expect(await run()).toMatchObject({ dropped: 1, uploaded: 0 });
      expect(decode(stored()!.photo!)).toBe("neu");
      expect(stored()!.sources).toBeUndefined();
    });

    it("während des Fotos verworfen (`discardMine`, Löschen, Umzug): keine weitere Seite, Eintrag entsteht nicht neu (W.90)", async () => {
      await queueImageUploads("user-a", "r1", {
        photo: jpeg("alt"),
        sources: [jpeg("s1"), jpeg("s2")],
      });
      await queueImageUploads("user-a", "r2", { sources: [jpeg("r2-s1")] });
      during(async () => idb.delete(key));

      // r1 beendet, zählt weder als übertragen noch als abgelehnt; r2 läuft
      expect(await run()).toEqual({ uploaded: 1, dropped: 0, remaining: 0 });

      expect(await uploaded()).toEqual(["alt", "r2-s1"]);
      expect(idb.has(key)).toBe(false);
    });

    it("einzelne Seite während des Laufs entfernt: nur diese übersprungen (W.90)", async () => {
      await queueImageUploads("user-a", "r1", {
        photo: jpeg("foto"),
        sources: [jpeg("s1"), jpeg("s2"), jpeg("s3")],
      });
      during(async () => {
        const entry = stored()!;
        idb.set(key, {
          ...entry,
          sources: entry.sources!.filter((s) => decode(s) !== "s2"),
        });
      });

      expect(await run()).toMatchObject({ uploaded: 1 });

      expect(await uploaded()).toEqual(["foto", "s1", "s3"]);
      expect(idb.has(key)).toBe(false);
    });

    it("Foto eines späteren Rezepts im Lauf ersetzt bzw. entfernt: das gelesene wird übersprungen, nicht hochgeladen (W.90)", async () => {
      await queueImageUploads("user-a", "r0", { photo: jpeg("r0") });
      await queueImageUploads("user-a", "r1", {
        photo: jpeg("alt"),
        sources: [jpeg("s1")],
      });
      during(() => queueImageUploads("user-a", "r1", { photo: null }));

      await run();

      // altes Foto weder hochgeladen noch das Serverfoto ersetzt
      expect(await uploaded()).toEqual(["r0", "s1"]);
      expect(vi.mocked(imageApi.list).mock.calls).toEqual([["r0", "photo"]]);
      expect(stored()).toMatchObject({ photo: null });
      expect(stored()!.sources).toBeUndefined();
    });

    it("Prüfung liest den Eintrag einmal je Rezept, danach den Rest aus `removeQueuedUpload` (Nacharbeit 1)", async () => {
      await queueImageUploads("user-a", "r1", {
        photo: jpeg("foto"),
        sources: [jpeg("s1"), jpeg("s2"), jpeg("s3")],
      });
      const { get } = await import("idb-keyval");
      vi.mocked(get).mockClear();

      expect(await run()).toMatchObject({ uploaded: 1 });

      // Lesung des Laufs (`listQueuedUploads`) plus eine Prüfung vor dem Foto
      expect(vi.mocked(get).mock.calls).toEqual([[key], [key]]);
      expect(await uploaded()).toEqual(["foto", "s1", "s2", "s3"]);
      expect(idb.has(key)).toBe(false);
    });

    it("Gegenprobe: Rest unbekannt (Schreibfehler) → vor jedem Schritt eigene Lesung", async () => {
      await queueImageUploads("user-a", "r1", {
        photo: jpeg("foto"),
        sources: [jpeg("s1"), jpeg("s2"), jpeg("s3")],
      });
      const { get } = await import("idb-keyval");
      const { updateOrDelete } = await import("@/js/idbUpdate");
      vi.mocked(updateOrDelete).mockRejectedValue(new Error("Speicher voll"));
      vi.mocked(get).mockClear();

      await run();

      expect(vi.mocked(get)).toHaveBeenCalledTimes(1 + 4);
      // Schlimmstenfalls erneut hochgeladen: Eintrag bleibt
      expect(await uploaded()).toEqual(["foto", "s1", "s2", "s3"]);
      expect(idb.has(key)).toBe(true);
    });

    it("Vormerkung beim Prüfen nicht lesbar: Ausfall, Rest bleibt (W.90)", async () => {
      await queueImageUploads("user-a", "r1", {
        photo: jpeg("foto"),
        sources: [jpeg("s1")],
      });
      const { get } = await import("idb-keyval");
      // Lesung des Laufs gelingt, die Prüfung vor dem ersten Schritt nicht
      const read = vi.mocked(get).getMockImplementation()!;
      vi.mocked(get)
        .mockImplementationOnce(read)
        .mockRejectedValueOnce(new Error("IDB weg"));

      expect(await run()).toMatchObject({ uploaded: 0, remaining: 1 });

      expect(imageApi.upload).not.toHaveBeenCalled();
      expect(decode(stored()!.photo!)).toBe("foto");
      expect(stored()!.sources!.map(decode)).toEqual(["s1"]);
    });
  });
});
