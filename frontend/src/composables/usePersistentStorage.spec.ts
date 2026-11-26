import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, reactive, ref } from "vue";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import { flushPromises } from "@vue/test-utils";
import { resetStorageQuota } from "@/js/storageQuota";
import { usePersistentStorage } from "@/composables/usePersistentStorage";

const persist = vi.fn(async () => true);
const persisted = vi.fn(async () => false);

function route(matched: boolean, isPublic = false) {
  return reactive({
    matched: matched ? [{}] : [],
    meta: isPublic ? { public: true } : {},
  }) as unknown as RouteLocationNormalizedLoaded;
}

function setup(sub: string | null, r: RouteLocationNormalizedLoaded) {
  const subRef = ref(sub);
  const scope = effectScope();
  scope.run(() => usePersistentStorage(subRef, r));
  scopes.push(scope);
  return subRef;
}

const scopes: ReturnType<typeof effectScope>[] = [];
/** `persist()`/`persisted()` laufen asynchron hinter dem Watcher */
const settle = flushPromises;

beforeEach(() => {
  resetStorageQuota();
  persist.mockClear();
  persisted.mockClear();
  vi.stubGlobal("navigator", {
    ...navigator,
    storage: { persist, persisted },
  });
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  scopes.splice(0).forEach((s) => s.stop());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("usePersistentStorage (12.8, Nacharbeit 1)", () => {
  it("vor der Anmeldung nichts, danach genau einmal", async () => {
    const sub = setup(null, route(true));
    await settle();
    expect(persisted).not.toHaveBeenCalled();

    sub.value = "user-a";
    await nextTick();
    await settle();
    expect(persisted).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledTimes(1);

    sub.value = null;
    await nextTick();
    sub.value = "user-b";
    await nextTick();
    await settle();
    expect(persisted).toHaveBeenCalledTimes(1);
  });

  it("öffentliche Route (geteiltes Rezept): auch angemeldet nie", async () => {
    setup("user-a", route(true, true));
    await settle();
    expect(persisted).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
  });

  it("Route noch nicht aufgelöst: wartet, dann nach Wechsel auf eine geschützte Route", async () => {
    const r = route(false);
    setup("user-a", r);
    await settle();
    expect(persisted).not.toHaveBeenCalled();

    (r as unknown as { matched: unknown[] }).matched = [{}];
    await nextTick();
    await settle();
    expect(persisted).toHaveBeenCalledTimes(1);
  });

  it("schon dauerhaft: kein `persist()`", async () => {
    persisted.mockResolvedValueOnce(true);
    setup("user-a", route(true));
    await settle();
    expect(persisted).toHaveBeenCalledTimes(1);
    expect(persist).not.toHaveBeenCalled();
  });
});
