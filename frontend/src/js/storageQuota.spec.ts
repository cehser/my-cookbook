import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOW_STORAGE_BYTES,
  requestPersistentStorage,
  resetStorageQuota,
  storageLow,
} from "@/js/storageQuota";

const MB = 1024 * 1024;

function stubStorage(storage: Partial<StorageManager> | undefined) {
  vi.stubGlobal("navigator", { ...navigator, storage });
}

beforeEach(() => {
  resetStorageQuota();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("requestPersistentStorage", () => {
  it("fragt einmal je Start, nur ohne `persisted`", async () => {
    const persist = vi.fn(async () => true);
    const persisted = vi.fn(async () => false);
    stubStorage({ persist, persisted });

    expect(await requestPersistentStorage()).toBe(true);
    expect(await requestPersistentStorage()).toBeNull();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(persisted).toHaveBeenCalledTimes(1);
  });

  it("schon dauerhaft: kein `persist()`", async () => {
    const persist = vi.fn(async () => true);
    stubStorage({ persist, persisted: vi.fn(async () => true) });

    expect(await requestPersistentStorage()).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it("abgelehnt: nur protokolliert", async () => {
    stubStorage({
      persist: vi.fn(async () => false),
      persisted: vi.fn(async () => false),
    });
    expect(await requestPersistentStorage()).toBe(false);
    // eslint-disable-next-line no-console
    expect(console.info).toHaveBeenCalledWith(
      expect.stringContaining("abgelehnt"),
    );
  });

  it("ohne API bzw. bei Fehler: kein Fehler, `null`", async () => {
    stubStorage(undefined);
    expect(await requestPersistentStorage()).toBeNull();

    resetStorageQuota();
    stubStorage({
      persist: vi.fn(async () => {
        throw new Error("nope");
      }),
      persisted: vi.fn(async () => false),
    });
    expect(await requestPersistentStorage()).toBeNull();
  });
});

describe("storageLow", () => {
  const estimate = (freeBytes: number) =>
    vi.fn(async () => ({ quota: 1000 * MB, usage: 1000 * MB - freeBytes }));

  it("viel frei: kein Hinweis", async () => {
    const est = estimate(LOW_STORAGE_BYTES);
    stubStorage({ estimate: est });
    expect(await storageLow()).toBe(false);
    expect(await storageLow()).toBe(false);
    expect(est).toHaveBeenCalledTimes(2);
  });

  it("wenig frei: Hinweis genau einmal je Sitzung, auch bei gleichzeitigen Aufrufen", async () => {
    stubStorage({ estimate: estimate(LOW_STORAGE_BYTES - 1) });
    const results = await Promise.all([storageLow(), storageLow()]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await storageLow()).toBe(false);
  });

  it("ohne API, ohne Werte oder bei Fehler: kein Hinweis, kein Fehler", async () => {
    stubStorage(undefined);
    expect(await storageLow()).toBe(false);
    stubStorage({ estimate: vi.fn(async () => ({})) });
    expect(await storageLow()).toBe(false);
    stubStorage({
      estimate: vi.fn(async () => {
        throw new Error("nope");
      }),
    });
    expect(await storageLow()).toBe(false);
  });
});
