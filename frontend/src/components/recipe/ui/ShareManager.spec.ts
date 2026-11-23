import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOMWrapper, flushPromises, mount } from "@vue/test-utils";
import type { Share } from "@/api/shares";

const api = vi.hoisted(() => ({
  getConfig: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
}));
vi.mock("@/api/shares", () => ({
  sharesApi: api,
  shareUrl: (t: string) => `https://kochbuch.test/s/${t}`,
}));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ confirm }),
}));
const copy = vi.hoisted(() => vi.fn());
vi.mock("@vueuse/core", async (orig) => ({
  ...(await orig<typeof import("@vueuse/core")>()),
  useClipboard: () => ({ copy }),
}));

import ShareManager from "./ShareManager.vue";

const share = (id: string): Share => ({
  id,
  recipe_id: "r1",
  token: `tok-${id}`,
  created_by: "u",
  created_at: "2026-11-23T10:00:00Z",
  expires_at: null,
  is_active: true,
});

let wrapper: ReturnType<typeof mount> | null = null;
const body = () => new DOMWrapper(document.body);
const button = (text: string) =>
  body()
    .findAll("button")
    .find((b) => b.text() === text);

async function render() {
  wrapper = mount(ShareManager, {
    attachTo: document.body,
    props: { show: false, recipeId: "r1", recipeName: "Lasagne" },
  });
  await wrapper.setProps({ show: true });
  await flushPromises();
  return wrapper;
}

function stubShare(impl?: () => Promise<void>) {
  const share = vi.fn(impl ?? (() => Promise.resolve()));
  Object.defineProperty(navigator, "share", {
    value: share,
    configurable: true,
    writable: true,
  });
  return share;
}

describe("ShareManager", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.getConfig.mockResolvedValue({ max_share_days: 30 });
    api.list.mockResolvedValue([share("s1")]);
    api.create.mockResolvedValue(share("s2"));
    api.revoke.mockResolvedValue(undefined);
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    delete (navigator as { share?: unknown }).share;
    document.body.innerHTML = "";
  });

  it("Titel „Teilen“, Laufzeit mit Beschriftung", async () => {
    await render();
    const dialog = body().find("[role='dialog']");
    expect(dialog.find("h2").text()).toBe("Teilen");
    const select = dialog.find("select");
    expect(
      dialog.find(`label[for='${select.attributes("id")}']`).exists(),
    ).toBe(true);
  });

  const fresh = () => body().find("[data-fresh-action]");

  it("mit navigator.share: Erstellen teilt nicht selbst, „Teilen“ am neuen Link hervorgehoben und fokussiert", async () => {
    const shareFn = stubShare();
    await render();
    await button("Erstellen")!.trigger("click");
    await flushPromises();

    expect(api.create).toHaveBeenCalledWith("r1", 7);
    // Nach dem await wäre die Geste in iOS-Safari verbraucht
    expect(shareFn).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
    expect(fresh().text()).toBe("Teilen");
    expect(fresh().classes()).toContain("btn-primary");
    expect(document.activeElement).toBe(fresh().element);
    expect(body().find(".share-fresh[role='status']").text()).toContain(
      "„Teilen“ tippen",
    );
    expect(toast).not.toHaveBeenCalled();
    expect(body().findAll("[data-fresh-action]")).toHaveLength(1);

    // Eigener Tipp: System-Teilen mit dem neuen Link
    await fresh().trigger("click");
    expect(shareFn).toHaveBeenCalledWith({
      url: "https://kochbuch.test/s/tok-s2",
      title: "Lasagne",
    });
  });

  it("Teilen abgebrochen: keine Meldung", async () => {
    stubShare(() => Promise.reject(new DOMException("x", "AbortError")));
    await render();
    await button("Teilen")!.trigger("click");
    await flushPromises();
    expect(toast).not.toHaveBeenCalled();
  });

  it("Teilen abgelehnt: Hinweis auf Kopieren", async () => {
    stubShare(() => Promise.reject(new DOMException("x", "NotAllowedError")));
    await render();
    await button("Teilen")!.trigger("click");
    await flushPromises();
    expect(toast).toHaveBeenCalledWith(
      expect.stringContaining("kopieren"),
      "warning",
    );
  });

  it("ohne navigator.share: „Kopieren“ am neuen Link hervorgehoben, kopiert erst auf Tipp", async () => {
    await render();
    await button("Erstellen")!.trigger("click");
    await flushPromises();
    expect(copy).not.toHaveBeenCalled();
    expect(button("Teilen")).toBeUndefined();
    expect(fresh().text()).toBe("Kopieren");

    await fresh().trigger("click");
    expect(copy).toHaveBeenCalledWith("https://kochbuch.test/s/tok-s2");
  });

  it("Doppeltipp auf Erstellen legt nur einen Link an", async () => {
    let resolve!: (s: Share) => void;
    api.create.mockReturnValueOnce(new Promise<Share>((r) => (resolve = r)));
    await render();
    const create = button("Erstellen")!;
    await create.trigger("click");
    await create.trigger("click");
    expect(create.attributes("disabled")).toBeDefined();
    resolve(share("s2"));
    await flushPromises();
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(create.attributes("disabled")).toBeUndefined();
  });

  it("Widerrufen fragt nach: Behalten widerruft nicht, Bestätigen schon", async () => {
    confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await render();

    await button("Widerrufen")!.trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Link für „Lasagne“ widerrufen?",
        danger: true,
      }),
    );
    expect(api.revoke).not.toHaveBeenCalled();

    await button("Widerrufen")!.trigger("click");
    await flushPromises();
    expect(api.revoke).toHaveBeenCalledWith("s1");
    expect(body().text()).toContain("Noch keine Links");
  });
});
